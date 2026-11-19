import { supabase } from '@/lib/supabase';

export type PostEngagementSummary = {
  likeCount: number;
  commentCount: number;
  likedByMe: boolean;
};

export type PostComment = {
  id: string;
  userId: string;
  author: string;
  handle: string;
  body: string;
  createdAt: string;
};

export type PostLiker = {
  userId: string;
  name: string;
  handle: string;
};

const emptySummary = (): PostEngagementSummary => ({
  likeCount: 0,
  commentCount: 0,
  likedByMe: false,
});

function errorMessage(error: unknown) {
  if (error && typeof error === 'object' && 'message' in error && typeof error.message === 'string') {
    return error.message;
  }
  if (error instanceof Error) return error.message;
  return 'An unexpected error occurred.';
}

export async function requireSignedInUserId() {
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error) throw new Error(`Could not verify your account: ${errorMessage(error)}`);
  if (!user) throw new Error('Sign in to interact with posts.');
  return user.id;
}

export async function fetchPostEngagement(postIds: string[]) {
  const currentUserId = await requireSignedInUserId();
  const summaries: Record<string, PostEngagementSummary> = {};
  const uniquePostIds = [...new Set(postIds)];
  uniquePostIds.forEach((postId) => {
    summaries[postId] = emptySummary();
  });
  if (!uniquePostIds.length) return summaries;

  const [likesResult, commentsResult] = await Promise.all([
    supabase.from('post_likes').select('post_id, user_id').in('post_id', uniquePostIds),
    supabase.from('post_comments').select('post_id').in('post_id', uniquePostIds),
  ]);
  if (likesResult.error) throw new Error(`Could not load post likes: ${errorMessage(likesResult.error)}`);
  if (commentsResult.error) throw new Error(`Could not load post comments: ${errorMessage(commentsResult.error)}`);

  for (const like of likesResult.data ?? []) {
    const summary = summaries[like.post_id];
    if (!summary) continue;
    summary.likeCount += 1;
    if (like.user_id === currentUserId) summary.likedByMe = true;
  }
  for (const comment of commentsResult.data ?? []) {
    const summary = summaries[comment.post_id];
    if (summary) summary.commentCount += 1;
  }
  return summaries;
}

export async function setPostLiked(postId: string, liked: boolean) {
  const userId = await requireSignedInUserId();
  if (liked) {
    const { error } = await supabase
      .from('post_likes')
      .upsert({ post_id: postId, user_id: userId }, { onConflict: 'post_id,user_id', ignoreDuplicates: true });
    if (error) throw new Error(`Could not like this post: ${errorMessage(error)}`);
    return;
  }

  const { error } = await supabase
    .from('post_likes')
    .delete()
    .eq('post_id', postId)
    .eq('user_id', userId);
  if (error) throw new Error(`Could not remove your like: ${errorMessage(error)}`);
}

export async function fetchSavedPostIds() {
  const userId = await requireSignedInUserId();
  const { data, error } = await supabase
    .from('post_bookmarks')
    .select('post_id')
    .eq('user_id', userId)
    .order('created_at', { ascending: false });
  if (error) throw new Error(`Could not load saved posts: ${errorMessage(error)}`);
  return (data ?? []).map((bookmark) => bookmark.post_id);
}

export async function setPostSaved(postId: string, saved: boolean) {
  const userId = await requireSignedInUserId();
  if (saved) {
    const { error } = await supabase
      .from('post_bookmarks')
      .upsert({ user_id: userId, post_id: postId }, {
        onConflict: 'user_id,post_id',
        ignoreDuplicates: true,
      });
    if (error) throw new Error(`Could not save this post: ${errorMessage(error)}`);
    return;
  }

  const { error } = await supabase
    .from('post_bookmarks')
    .delete()
    .eq('user_id', userId)
    .eq('post_id', postId);
  if (error) throw new Error(`Could not remove this saved post: ${errorMessage(error)}`);
}

export async function fetchPostComments(postId: string): Promise<PostComment[]> {
  await requireSignedInUserId();
  const { data, error } = await supabase
    .from('post_comments')
    .select('id, user_id, body, created_at, profiles!post_comments_user_id_fkey(full_name, username)')
    .eq('post_id', postId)
    .order('created_at', { ascending: false })
    .limit(100);
  if (error) throw new Error(`Could not load comments: ${errorMessage(error)}`);

  return (data ?? []).map((comment) => {
    const profile = Array.isArray(comment.profiles) ? comment.profiles[0] : comment.profiles;
    return {
      id: comment.id,
      userId: comment.user_id,
      author: profile?.full_name || profile?.username || 'Gwalior user',
      handle: profile?.username ? `@${profile.username}` : '@user',
      body: comment.body,
      createdAt: comment.created_at,
    };
  });
}

export async function fetchPostLikers(postId: string): Promise<PostLiker[]> {
  await requireSignedInUserId();
  const { data, error } = await supabase
    .from('post_likes')
    .select('user_id, profiles!post_likes_user_id_fkey(full_name, username)')
    .eq('post_id', postId)
    .order('created_at', { ascending: false })
    .limit(100);
  if (error) throw new Error(`Could not load likes: ${errorMessage(error)}`);

  return (data ?? []).map((like) => {
    const profile = Array.isArray(like.profiles) ? like.profiles[0] : like.profiles;
    return {
      userId: like.user_id,
      name: profile?.full_name || profile?.username || 'Gwalior user',
      handle: profile?.username ? `@${profile.username}` : '@user',
    };
  });
}

export async function addPostComment(postId: string, body: string) {
  const userId = await requireSignedInUserId();
  const trimmedBody = body.trim();
  if (!trimmedBody) throw new Error('Write a comment before sending it.');
  if (trimmedBody.length > 2000) throw new Error('Comments must be 2000 characters or fewer.');

  const { error } = await supabase
    .from('post_comments')
    .insert({ post_id: postId, user_id: userId, body: trimmedBody });
  if (error) throw new Error(`Could not add your comment: ${errorMessage(error)}`);
}
