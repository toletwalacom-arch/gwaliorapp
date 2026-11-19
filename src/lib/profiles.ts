import { File as ExpoFile } from 'expo-file-system';
import { Platform } from 'react-native';
import { supabase } from '@/lib/supabase';

export type ProfileRecord = {
  id: string;
  full_name: string;
  username: string;
  bio: string;
  avatar_url: string | null;
};

export type SocialProfile = {
  id: string;
  name: string;
  username: string;
  bio: string;
  avatar: string;
};

export type ProfilePhoto = {
  uri: string;
  name: string;
  mimeType: string;
  file?: ExpoFile;
};

const defaultAvatar = 'https://images.unsplash.com/photo-1524504388940-b1c1722653e1?w=320&h=320&fit=crop&crop=faces';

function formatSupabaseError(error: unknown) {
  if (error && typeof error === 'object' && 'message' in error && typeof error.message === 'string') {
    return error.message;
  }
  if (error instanceof Error) return error.message;
  return 'Unexpected Supabase error.';
}

async function getSignedInUser() {
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error) throw new Error(`Could not verify your account: ${formatSupabaseError(error)}`);
  if (!user) throw new Error('Sign in to continue.');
  return user;
}

async function readPhoto(photo: ProfilePhoto) {
  if (photo.file) return photo.file.arrayBuffer();
  if (Platform.OS === 'web') {
    const response = await fetch(photo.uri);
    if (!response.ok) throw new Error('Could not read the selected profile photo.');
    return response.arrayBuffer();
  }
  throw new Error('The selected photo is not available for reading. Please choose it again.');
}

function mapProfile(row: ProfileRecord): SocialProfile {
  return {
    id: row.id,
    name: row.full_name,
    username: row.username,
    bio: row.bio ?? '',
    avatar: row.avatar_url || defaultAvatar,
  };
}

export async function fetchProfileById(id: string): Promise<SocialProfile | null> {
  const { data, error } = await supabase
    .from('profiles')
    .select('id, full_name, username, bio, avatar_url')
    .eq('id', id)
    .maybeSingle();
  if (error) throw new Error(`Could not load profile: ${formatSupabaseError(error)}`);
  return data ? mapProfile(data as ProfileRecord) : null;
}

export async function fetchProfileByUsername(username: string): Promise<SocialProfile | null> {
  const { data, error } = await supabase
    .from('profiles')
    .select('id, full_name, username, bio, avatar_url')
    .eq('username', username.toLowerCase())
    .maybeSingle();
  if (error) throw new Error(`Could not load profile: ${formatSupabaseError(error)}`);
  return data ? mapProfile(data as ProfileRecord) : null;
}

export async function searchProfiles(query: string, limit = 100): Promise<SocialProfile[]> {
  let request = supabase
    .from('profiles')
    .select('id, full_name, username, bio, avatar_url')
    .order('username')
    .limit(limit);
  if (query.trim()) {
    const search = query.trim().replace(/[%_,]/g, '');
    request = request.or(`username.ilike.%${search}%,full_name.ilike.%${search}%,bio.ilike.%${search}%`);
  }
  const { data, error } = await request;
  if (error) throw new Error(`Could not find accounts: ${formatSupabaseError(error)}`);
  return (data ?? []).map((row) => mapProfile(row as ProfileRecord));
}

export async function saveOwnProfile(input: {
  fullName: string;
  bio: string;
  photo?: ProfilePhoto;
}): Promise<SocialProfile> {
  const user = await getSignedInUser();
  let avatarUrl: string | undefined;

  if (input.photo) {
    const extension = input.photo.name.split('.').pop()?.toLowerCase().replace(/[^a-z0-9]/g, '') || 'jpg';
    const path = `${user.id}/profile-${Date.now()}.${extension}`;
    const body = await readPhoto(input.photo);
    const { error: uploadError } = await supabase.storage
      .from('profile-photos')
      .upload(path, body, {
        contentType: input.photo.mimeType,
        cacheControl: '3600',
        upsert: false,
      });
    if (uploadError) throw new Error(`Could not upload profile photo: ${formatSupabaseError(uploadError)}`);
    avatarUrl = supabase.storage.from('profile-photos').getPublicUrl(path).data.publicUrl;
  }

  const updates: { full_name: string; bio: string; avatar_url?: string } = {
    full_name: input.fullName,
    bio: input.bio,
  };
  if (avatarUrl) updates.avatar_url = avatarUrl;
  const { data, error } = await supabase
    .from('profiles')
    .update(updates)
    .eq('id', user.id)
    .select('id, full_name, username, bio, avatar_url')
    .single();
  if (error) throw new Error(`Could not save your profile: ${formatSupabaseError(error)}`);
  return mapProfile(data as ProfileRecord);
}

export async function fetchFollowState(profileId: string) {
  const user = await getSignedInUser();
  const [followerRows, followingRows, followingState] = await Promise.all([
    supabase.from('follows').select('follower_id', { count: 'exact', head: true }).eq('following_id', profileId),
    supabase.from('follows').select('following_id', { count: 'exact', head: true }).eq('follower_id', profileId),
    supabase
      .from('follows')
      .select('follower_id')
      .eq('follower_id', user.id)
      .eq('following_id', profileId)
      .maybeSingle(),
  ]);
  if (followerRows.error) throw new Error(`Could not load followers: ${formatSupabaseError(followerRows.error)}`);
  if (followingRows.error) throw new Error(`Could not load following: ${formatSupabaseError(followingRows.error)}`);
  if (followingState.error) throw new Error(`Could not load follow status: ${formatSupabaseError(followingState.error)}`);
  return {
    followers: followerRows.count ?? 0,
    following: followingRows.count ?? 0,
    isFollowing: Boolean(followingState.data),
  };
}

export async function fetchFollowingIds(): Promise<string[]> {
  const user = await getSignedInUser();
  const { data, error } = await supabase
    .from('follows')
    .select('following_id')
    .eq('follower_id', user.id);
  if (error) throw new Error(`Could not load following: ${formatSupabaseError(error)}`);
  return (data ?? []).map((row) => row.following_id);
}

export async function fetchConnections(profileId: string, type: 'followers' | 'following'): Promise<SocialProfile[]> {
  await getSignedInUser();
  const query = type === 'followers'
    ? supabase
        .from('follows')
        .select('profile:profiles!follows_follower_id_fkey(id, full_name, username, bio, avatar_url)')
        .eq('following_id', profileId)
    : supabase
        .from('follows')
        .select('profile:profiles!follows_following_id_fkey(id, full_name, username, bio, avatar_url)')
        .eq('follower_id', profileId);
  const { data, error } = await query.order('created_at', { ascending: false });
  if (error) throw new Error(`Could not load ${type}: ${formatSupabaseError(error)}`);
  return (data ?? [])
    .map((row) => row.profile as unknown as ProfileRecord | null)
    .filter((profile): profile is ProfileRecord => profile !== null)
    .map(mapProfile);
}

export async function toggleFollow(profileId: string, isFollowing: boolean) {
  const user = await getSignedInUser();
  if (user.id === profileId) throw new Error('You cannot follow your own account.');
  const result = isFollowing
    ? await supabase.from('follows').delete().eq('follower_id', user.id).eq('following_id', profileId)
    : await supabase.from('follows').insert({ follower_id: user.id, following_id: profileId });
  if (result.error) throw new Error(`Could not ${isFollowing ? 'unfollow' : 'follow'} this account: ${formatSupabaseError(result.error)}`);
}
