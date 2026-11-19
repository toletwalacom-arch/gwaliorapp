import { supabase } from '@/lib/supabase';

export type NotificationKind = 'like' | 'comment' | 'follow' | 'mention';

export type AppNotification = {
  id: string;
  actorId: string;
  name: string;
  handle: string;
  avatar: string;
  kind: NotificationKind;
  message: string;
  time: string;
  section: 'Today' | 'Earlier';
  unread: boolean;
  postId?: string;
  thumbnail?: string;
  quote?: string;
};

type StoredMedia = {
  mimeType: string;
  path: string;
};

function isStoredMedia(value: unknown): value is StoredMedia {
  return (
    typeof value === 'object' &&
    value !== null &&
    'mimeType' in value &&
    typeof value.mimeType === 'string' &&
    'path' in value &&
    typeof value.path === 'string' &&
    value.path.length > 0
  );
}

function relation<T>(value: T | T[] | null) {
  return Array.isArray(value) ? value[0] ?? null : value;
}

function relativeTime(createdAt: string) {
  const ageInMinutes = Math.max(0, Math.floor((Date.now() - new Date(createdAt).getTime()) / 60_000));
  if (!Number.isFinite(ageInMinutes)) return '';
  if (ageInMinutes < 1) return 'Just now';
  if (ageInMinutes < 60) return `${ageInMinutes} min`;
  const ageInHours = Math.floor(ageInMinutes / 60);
  if (ageInHours < 24) return `${ageInHours} hr`;
  const ageInDays = Math.floor(ageInHours / 24);
  if (ageInDays === 1) return 'Yesterday';
  return `${ageInDays} days`;
}

function formatError(error: unknown) {
  return error instanceof Error ? error.message : 'An unexpected error occurred.';
}

export async function fetchNotifications(limit = 100): Promise<AppNotification[]> {
  const { data: { user }, error: userError } = await supabase.auth.getUser();
  if (userError) throw new Error(`Could not verify your account: ${formatError(userError)}`);
  if (!user) throw new Error('Sign in to view notifications.');

  const { data, error } = await supabase
    .from('notifications')
    .select(`
      id,
      kind,
      post_id,
      created_at,
      read_at,
      actor:profiles!notifications_actor_id_fkey(id, full_name, username, avatar_url),
      post:posts!notifications_post_id_fkey(media),
      comment:post_comments!notifications_comment_id_fkey(body)
    `)
    .eq('recipient_id', user.id)
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) throw new Error(`Could not load notifications: ${formatError(error)}`);

  const rows = (data ?? []).map((row) => {
    const actor = relation(row.actor);
    const post = relation(row.post);
    const comment = relation(row.comment);
    const media = Array.isArray(post?.media) ? post.media.filter(isStoredMedia) : [];
    return { row, actor, comment, media };
  });
  const mediaPaths = [...new Set(rows.flatMap(({ media }) => media.map((item) => item.path)))];
  const signedUrls = new Map<string, string>();

  if (mediaPaths.length) {
    const { data: signedUrlRows, error: signedUrlError } = await supabase.storage
      .from('post-media')
      .createSignedUrls(mediaPaths, 60 * 60);
    if (signedUrlError) throw new Error(`Could not load notification post thumbnails: ${formatError(signedUrlError)}`);
    for (const signedUrl of signedUrlRows ?? []) {
      if (signedUrl.path && signedUrl.signedUrl) {
        signedUrls.set(signedUrl.path, signedUrl.signedUrl);
      }
    }
  }

  const today = new Date();
  return rows.map(({ row, actor, comment, media }) => {
    const kind = row.kind as NotificationKind;
    const createdAt = new Date(row.created_at);
    const isToday = createdAt.getFullYear() === today.getFullYear()
      && createdAt.getMonth() === today.getMonth()
      && createdAt.getDate() === today.getDate();
    const thumbnailMedia = media.find((item) => item.mimeType.startsWith('image/'))
      ?? media.find((item) => item.mimeType.startsWith('video/'));
    const actorName = actor?.full_name || actor?.username || 'Gwalior user';
    const message = {
      like: 'liked your post.',
      comment: 'commented on your post.',
      follow: 'started following you.',
      mention: 'mentioned you in a comment.',
    }[kind];

    return {
      id: row.id,
      actorId: actor?.id ?? '',
      name: actorName,
      handle: actor?.username ? `@${actor.username}` : '@user',
      avatar: actor?.avatar_url || 'https://images.unsplash.com/photo-1500648767791-00dcc994a43e?w=120&h=120&fit=crop&crop=faces',
      kind,
      message,
      time: relativeTime(row.created_at),
      section: isToday ? 'Today' : 'Earlier',
      unread: !row.read_at,
      postId: row.post_id ?? undefined,
      thumbnail: thumbnailMedia ? signedUrls.get(thumbnailMedia.path) : undefined,
      quote: comment?.body ?? undefined,
    };
  });
}

export async function markNotificationRead(notificationId: string) {
  const { data: { user }, error: userError } = await supabase.auth.getUser();
  if (userError) throw new Error(`Could not verify your account: ${formatError(userError)}`);
  if (!user) throw new Error('Sign in to update notifications.');

  const { error } = await supabase
    .from('notifications')
    .update({ read_at: new Date().toISOString() })
    .eq('id', notificationId)
    .eq('recipient_id', user.id)
    .is('read_at', null);
  if (error) throw new Error(`Could not mark notification as read: ${formatError(error)}`);
}

export async function markAllNotificationsRead() {
  const { data: { user }, error: userError } = await supabase.auth.getUser();
  if (userError) throw new Error(`Could not verify your account: ${formatError(userError)}`);
  if (!user) throw new Error('Sign in to update notifications.');

  const { error } = await supabase
    .from('notifications')
    .update({ read_at: new Date().toISOString() })
    .eq('recipient_id', user.id)
    .is('read_at', null);
  if (error) throw new Error(`Could not mark notifications as read: ${formatError(error)}`);
}
