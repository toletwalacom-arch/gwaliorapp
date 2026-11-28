import { File } from 'expo-file-system';
import { Platform } from 'react-native';
import { supabase } from '@/lib/supabase';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';

export type PostVisibility = 'all' | 'friends' | 'private' | 'selected';

export type PostMediaFile = {
  uri: string;
  name: string;
  mimeType: string;
  size?: number;
};

export type NewPostInput = {
  body: string;
  media: PostMediaFile[];
  visibility: PostVisibility;
  audienceUserIds: string[];
  latitude: number | null;
  longitude: number | null;
  allowBookmarks: boolean;
};

export type PublishedPostMedia = {
  name: string;
  mimeType: string;
  url: string;
};

export type PublishedPost = {
  id: string;
  authorId: string;
  authorName: string;
  authorUsername: string;
  authorAvatar: string;
  body: string;
  createdAt: string;
  latitude: number | null;
  longitude: number | null;
  allowBookmarks: boolean;
  media: PublishedPostMedia[];
};

export type PublishedPostQuery = {
  limit?: number;
  after?: string;
  before?: string;
  postIds?: string[];
};

export type PublishedPostRange = {
  after: string;
  before: string;
};

type StoredPostMedia = {
  name: string;
  mimeType: string;
  path: string;
};

const maxMediaSize = 50 * 1024 * 1024;
const defaultAuthorName = 'Gwalior user';
const defaultAuthorUsername = 'user';
const defaultAvatar = 'https://images.unsplash.com/photo-1500648767791-00dcc994a43e?w=120&h=120&fit=crop&crop=faces';

function isStoredPostMedia(value: unknown): value is StoredPostMedia {
  return (
    typeof value === 'object' &&
    value !== null &&
    'name' in value &&
    typeof value.name === 'string' &&
    'mimeType' in value &&
    typeof value.mimeType === 'string' &&
    'path' in value &&
    typeof value.path === 'string'
  );
}

export function formatRelativePostTime(createdAt: string) {
  const ageInMinutes = Math.max(0, Math.floor((Date.now() - new Date(createdAt).getTime()) / 60_000));
  if (!Number.isFinite(ageInMinutes)) return '';
  if (ageInMinutes < 60) return `${ageInMinutes}m ago`;
  const ageInHours = Math.floor(ageInMinutes / 60);
  if (ageInHours < 24) return `${ageInHours}h ago`;
  return `${Math.floor(ageInHours / 24)}d ago`;
}

function formatSupabaseError(error: unknown) {
  if (error && typeof error === 'object' && 'message' in error && typeof error.message === 'string') {
    const parts = [error.message];
    if ('details' in error && typeof error.details === 'string' && error.details) {
      parts.push(error.details);
    }
    if ('hint' in error && typeof error.hint === 'string' && error.hint) {
      parts.push(`Hint: ${error.hint}`);
    }
    if ('code' in error && typeof error.code === 'string' && error.code) {
      parts.push(`Code: ${error.code}`);
    }
    return parts.join(' ');
  }
  if (error instanceof Error) return error.message;
  return 'Unexpected Supabase error.';
}

async function readMedia(uri: string) {
  if (Platform.OS === 'web') {
    const response = await fetch(uri);
    if (!response.ok) throw new Error('Unable to read the selected media file.');
    return response.arrayBuffer();
  }
  return new File(uri).arrayBuffer();
}

async function prepareImageForUpload(media: PostMediaFile) {
  if (!media.mimeType.startsWith('image/') || Platform.OS === 'web') {
    return media.uri;
  }
  try {
    const context = ImageManipulator.manipulate(media.uri, {
      maxWidth: 1920,
      maxHeight: 1920,
    });
    const rendered = await context.renderAsync();
    const result = await rendered.saveAsync({
      compress: 0.82,
      format: SaveFormat.JPEG,
    });
    return result.uri;
  } catch {
    return media.uri;
  }
}

export async function fetchPublishedPosts(
  authorId?: string,
  options: PublishedPostQuery = {},
): Promise<PublishedPost[]> {
  let postsQuery = supabase
    .from('posts')
    .select('id, author_id, body, media, created_at, latitude, longitude, allow_bookmarks')
    .eq('published', true)
    .order('created_at', { ascending: false })
    .limit(options.limit ?? 100);

  if (options.postIds) {
    if (!options.postIds.length) return [];
    postsQuery = postsQuery.in('id', options.postIds);
  }
  if (authorId) postsQuery = postsQuery.eq('author_id', authorId);
  if (options.after) postsQuery = postsQuery.gt('created_at', options.after);
  if (options.before) postsQuery = postsQuery.lt('created_at', options.before);

  const { data: postRows, error: postsError } = await postsQuery;
  if (postsError) throw new Error(`Could not load posts: ${formatSupabaseError(postsError)}`);
  if (!postRows?.length) return [];

  const authorIds = [...new Set(postRows.map((post) => post.author_id))];
  const mediaByPostId = new Map(
    postRows.map((post) => [
      post.id,
      Array.isArray(post.media) ? post.media.filter(isStoredPostMedia).filter((item) => item.path) : [],
    ]),
  );
  const mediaPaths = [...new Set([...mediaByPostId.values()].flat().map((item) => item.path))];
  const signedUrlsByPath = new Map<string, string>();
  const [profilesResult, signedUrlsResult] = await Promise.all([
    supabase
      .from('profiles')
      .select('id, full_name, username, avatar_url')
      .in('id', authorIds),
    mediaPaths.length
      ? supabase.storage
          .from('post-media')
          .createSignedUrls(mediaPaths, 24 * 60 * 60)
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (profilesResult.error) {
    throw new Error(`Could not load post authors: ${formatSupabaseError(profilesResult.error)}`);
  }
  const profiles = profilesResult.data;

  if (mediaPaths.length) {
    if (signedUrlsResult.error) {
      throw new Error(`Could not load post media: ${formatSupabaseError(signedUrlsResult.error)}`);
    }
    for (const item of signedUrlsResult.data ?? []) {
      if (item.error || !item.path || !item.signedUrl) {
        throw new Error(`Could not create a download link for post media ${item.path ?? ''}.`);
      }
      signedUrlsByPath.set(item.path, item.signedUrl);
    }
  }

  const profilesById = new Map((profiles ?? []).map((profile) => [profile.id, profile]));
  return postRows.map((post) => {
    const profile = profilesById.get(post.author_id);
    const media = (mediaByPostId.get(post.id) ?? []).flatMap((item) => {
      const url = signedUrlsByPath.get(item.path);
      if (!url) throw new Error(`Could not create a download link for post media ${item.path}.`);
      return [{ name: item.name, mimeType: item.mimeType, url }];
    });

    return {
      id: post.id,
      authorId: post.author_id,
      authorName: profile?.full_name || defaultAuthorName,
      authorUsername: profile?.username || defaultAuthorUsername,
      authorAvatar: profile?.avatar_url || defaultAvatar,
      body: post.body,
      createdAt: post.created_at,
      latitude: post.latitude,
      longitude: post.longitude,
      allowBookmarks: post.allow_bookmarks,
      media,
    };
  });
}

export async function fetchPublishedPostCount(authorId: string): Promise<number> {
  const { count, error } = await supabase
    .from('posts')
    .select('id', { count: 'exact', head: true })
    .eq('author_id', authorId)
    .eq('published', true);
  if (error) throw new Error(`Could not load post count: ${formatSupabaseError(error)}`);
  return count ?? 0;
}

export async function publishPost(input: NewPostInput) {
  const { data: { user }, error: userError } = await supabase.auth.getUser();
  if (userError) {
    throw new Error(`Could not verify your Supabase session: ${formatSupabaseError(userError)}`);
  }
  if (!user) throw new Error('Sign in before publishing a post.');

  for (const media of input.media) {
    if (media.size !== undefined && media.size > maxMediaSize) {
      throw new Error(`${media.name} exceeds the 50 MB upload limit.`);
    }
    if (!media.mimeType || !/^(image|video|audio)\//.test(media.mimeType)) {
      throw new Error(`${media.name} is not a supported media file.`);
    }
  }

  const { data: post, error: insertError } = await supabase
    .from('posts')
    .insert({
      body: input.body.trim(),
      media: input.media.map(({ name, mimeType }) => ({ name, mimeType, path: '' })),
      visibility: input.visibility,
      audience_user_ids: input.visibility === 'selected' ? input.audienceUserIds : [],
      latitude: input.latitude,
      longitude: input.longitude,
      allow_bookmarks: input.allowBookmarks,
      published: input.media.length === 0,
    })
    .select('id, author_id')
    .single();

  if (insertError) {
    throw new Error(`Could not create the post: ${formatSupabaseError(insertError)}`);
  }

  if (input.media.length === 0) {
    return post.id;
  }

  const uploadedPaths: string[] = [];
  try {
    const uploadBatch = await Promise.all(input.media.map(async (media, index) => {
      const safeName = media.name.replace(/[^a-zA-Z0-9._-]/g, '_');
      const path = `${post.author_id}/${post.id}/${Date.now()}-${index}-${safeName}`;
      uploadedPaths.push(path);

      const uploadUri = await prepareImageForUpload(media);
      const fileBody = await readMedia(uploadUri);
      const { error: uploadError } = await supabase.storage
        .from('post-media')
        .upload(path, fileBody, {
          cacheControl: '3600',
          contentType: media.mimeType.startsWith('image/') ? 'image/jpeg' : media.mimeType,
          upsert: false,
        });
      if (uploadError) {
        throw new Error(`Could not upload ${media.name}: ${formatSupabaseError(uploadError)}`);
      }

      return {
        name: media.name,
        mimeType: media.mimeType.startsWith('image/') ? 'image/jpeg' : media.mimeType,
        path,
      };
    }));

    const { error: updateError } = await supabase
      .from('posts')
      .update({ media: uploadBatch, published: true })
      .eq('id', post.id);
    if (updateError) {
      throw new Error(`Could not finish publishing the post: ${formatSupabaseError(updateError)}`);
    }

    return post.id;
  } catch (error) {
    const cleanupErrors: string[] = [];
    if (uploadedPaths.length) {
      try {
        const { error: storageError } = await supabase.storage.from('post-media').remove(uploadedPaths);
        if (storageError) cleanupErrors.push(storageError.message);
      } catch (cleanupError) {
        cleanupErrors.push(cleanupError instanceof Error ? cleanupError.message : 'Media cleanup failed.');
      }
    }

    try {
      const { error: deleteError } = await supabase.from('posts').delete().eq('id', post.id);
      if (deleteError) cleanupErrors.push(deleteError.message);
    } catch (cleanupError) {
      cleanupErrors.push(cleanupError instanceof Error ? cleanupError.message : 'Post cleanup failed.');
    }

    const message = formatSupabaseError(error);
    if (cleanupErrors.length) {
      throw new Error(`${message} Cleanup also failed: ${cleanupErrors.join('; ')}`);
    }
    if (error instanceof Error) throw error;
    throw new Error(message);
  }
}
