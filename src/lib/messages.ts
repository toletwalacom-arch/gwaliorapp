import { File } from 'expo-file-system';
import { Platform } from 'react-native';
import { supabase } from '@/lib/supabase';

export type LocalMessageAttachment = {
  id: string;
  name: string;
  uri: string;
  mimeType?: string;
  size?: number;
};

export type DirectMessage = {
  id: string;
  text: string;
  time: string;
  createdAt: string;
  fromMe: boolean;
  attachments: LocalMessageAttachment[];
};

export type DirectConversation = {
  id: string;
  name: string;
  handle: string;
  avatar: string;
  preview: string;
  time: string;
  unread: number;
  online: boolean;
  request?: boolean;
  messages: DirectMessage[];
};

type StoredAttachment = {
  id: string;
  name: string;
  mimeType?: string;
  size?: number;
  path: string;
};

type MessageRow = {
  id: string;
  sender_id: string;
  recipient_id: string;
  body: string;
  attachments: StoredAttachment[];
  created_at: string;
  read_at: string | null;
};

type ProfileRow = {
  id: string;
  full_name: string;
  username: string;
  avatar_url: string | null;
};

const maxAttachmentSize = 25 * 1024 * 1024;
const defaultAvatar = 'https://images.unsplash.com/photo-1524504388940-b1c1722653e1?w=160&h=160&fit=crop&crop=faces';

function errorMessage(error: unknown) {
  if (error && typeof error === 'object' && 'message' in error && typeof error.message === 'string') {
    return error.message;
  }
  if (error instanceof Error) return error.message;
  return 'Unexpected Supabase error.';
}

async function getSignedInUser() {
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error) throw new Error(`Could not verify your account: ${errorMessage(error)}`);
  if (!user) throw new Error('Sign in before messaging.');
  return user;
}

async function readFile(uri: string) {
  if (Platform.OS === 'web') {
    const response = await fetch(uri);
    if (!response.ok) throw new Error('Could not read the selected attachment.');
    return response.arrayBuffer();
  }
  return new File(uri).arrayBuffer();
}

function formatTime(createdAt: string) {
  const date = new Date(createdAt);
  const age = Math.max(0, Date.now() - date.getTime());
  if (!Number.isFinite(age)) return '';
  if (age < 60_000) return 'Now';
  if (age < 60 * 60_000) return `${Math.floor(age / 60_000)}m`;
  if (age < 24 * 60 * 60_000) return `${Math.floor(age / (60 * 60_000))}h`;
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

async function withSignedAttachmentUrls(rows: MessageRow[]) {
  const paths = [...new Set(rows.flatMap((row) =>
    Array.isArray(row.attachments) ? row.attachments.map((attachment) => attachment.path) : [],
  ))];
  if (!paths.length) return new Map<string, string>();
  const { data, error } = await supabase.storage.from('message-media').createSignedUrls(paths, 60 * 60);
  if (error) throw new Error(`Could not load message attachments: ${errorMessage(error)}`);
  const failedUrl = data?.find((item) => !item.path || !item.signedUrl);
  if (failedUrl) throw new Error(`Could not create a download link for message attachment ${failedUrl.path ?? ''}.`);
  return new Map((data ?? []).flatMap((item) =>
    item.path && item.signedUrl ? [[item.path, item.signedUrl] as const] : [],
  ));
}

function mapMessage(row: MessageRow, userId: string, signedUrls: Map<string, string>): DirectMessage {
  const attachments = Array.isArray(row.attachments)
    ? row.attachments.flatMap((attachment) => {
        const uri = signedUrls.get(attachment.path);
        return uri ? [{
          id: attachment.id,
          name: attachment.name,
          uri,
          mimeType: attachment.mimeType,
          size: attachment.size,
        }] : [];
      })
    : [];
  return {
    id: row.id,
    text: row.body,
    time: new Date(row.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    createdAt: row.created_at,
    fromMe: row.sender_id === userId,
    attachments,
  };
}

export async function fetchDirectConversations(options: {
  after?: string;
  before?: string;
  limit?: number;
} = {}): Promise<{
  userId: string;
  conversations: DirectConversation[];
  nextCursor: string | null;
  latestCursor: string | null;
}> {
  const user = await getSignedInUser();
  let messagesQuery = supabase
    .from('direct_messages')
    .select('id, sender_id, recipient_id, body, attachments, created_at, read_at')
    .or(`sender_id.eq.${user.id},recipient_id.eq.${user.id}`)
    .order('created_at', { ascending: Boolean(options.after) })
    .limit(options.limit ?? 20);
  if (options.after) messagesQuery = messagesQuery.gt('created_at', options.after);
  if (options.before) messagesQuery = messagesQuery.lt('created_at', options.before);
  const { data, error } = await messagesQuery;
  if (error) throw new Error(`Could not load messages: ${errorMessage(error)}`);
  const rows = (data ?? []) as MessageRow[];
  const groupedRows = rows.slice().sort((a, b) => b.created_at.localeCompare(a.created_at));
  const partnerIds = [...new Set(groupedRows.map((row) => row.sender_id === user.id ? row.recipient_id : row.sender_id))];
  const [profilesResult, signedUrls] = await Promise.all([
    partnerIds.length
      ? supabase.from('profiles').select('id, full_name, username, avatar_url').in('id', partnerIds)
      : Promise.resolve({ data: [], error: null }),
    withSignedAttachmentUrls(groupedRows),
  ]);
  if (profilesResult.error) throw new Error(`Could not load message participants: ${errorMessage(profilesResult.error)}`);

  const profilesById = new Map(
    ((profilesResult.data ?? []) as ProfileRow[]).map((profile) => [profile.id, profile]),
  );
  const grouped = new Map<string, MessageRow[]>();
  for (const row of groupedRows) {
    const partnerId = row.sender_id === user.id ? row.recipient_id : row.sender_id;
    const conversationRows = grouped.get(partnerId) ?? [];
    conversationRows.push(row);
    grouped.set(partnerId, conversationRows);
  }

  const conversations = [...grouped.entries()].flatMap(([partnerId, conversationRows]) => {
    const profile = profilesById.get(partnerId);
    if (!profile) return [];
    const newest = conversationRows[0];
    return [{
      id: partnerId,
      name: profile.full_name,
      handle: `@${profile.username}`,
      avatar: profile.avatar_url || defaultAvatar,
      preview: `${newest.sender_id === user.id ? 'You: ' : ''}${newest.body || `${newest.attachments?.length ?? 0} attachment(s)`}`,
      time: formatTime(newest.created_at),
      unread: conversationRows.filter((row) => row.recipient_id === user.id && !row.read_at).length,
      online: false,
      messages: conversationRows
        .slice()
        .reverse()
        .map((row) => mapMessage(row, user.id, signedUrls)),
    }];
  });
  return {
    userId: user.id,
    conversations,
    nextCursor: rows.length === (options.limit ?? 20) && !options.after
      ? rows[rows.length - 1]?.created_at ?? null
      : null,
    latestCursor: options.after
      ? rows[rows.length - 1]?.created_at ?? null
      : rows[0]?.created_at ?? null,
  };
}

export async function fetchConversationMessages(
  partnerId: string,
  options: { before?: string; limit?: number } = {},
): Promise<DirectMessage[]> {
  const user = await getSignedInUser();
  if (user.id === partnerId) return [];
  let query = supabase
    .from('direct_messages')
    .select('id, sender_id, recipient_id, body, attachments, created_at, read_at')
    .or(`and(sender_id.eq.${user.id},recipient_id.eq.${partnerId}),and(sender_id.eq.${partnerId},recipient_id.eq.${user.id})`)
    .order('created_at', { ascending: false })
    .limit(options.limit ?? 15);
  if (options.before) query = query.lt('created_at', options.before);
  const { data, error } = await query;
  if (error) throw new Error(`Could not load conversation history: ${errorMessage(error)}`);
  const rows = (data ?? []) as MessageRow[];
  const signedUrls = await withSignedAttachmentUrls(rows);
  return rows
    .slice()
    .reverse()
    .map((row) => mapMessage(row, user.id, signedUrls));
}

export async function sendDirectMessage(
  recipientId: string,
  text: string,
  attachments: LocalMessageAttachment[],
) {
  const user = await getSignedInUser();
  if (user.id === recipientId) throw new Error('You cannot message yourself.');
  const body = text.trim();
  if (!body && attachments.length === 0) throw new Error('Write a message or attach a file.');
  for (const attachment of attachments) {
    if (attachment.size !== undefined && attachment.size > maxAttachmentSize) {
      throw new Error(`${attachment.name} exceeds the 25 MB attachment limit.`);
    }
  }

  const uploadedPaths: string[] = [];
  try {
    const storedAttachments: StoredAttachment[] = [];
    for (const [index, attachment] of attachments.entries()) {
      const safeName = attachment.name.replace(/[^a-zA-Z0-9._-]/g, '_');
      const uniqueName = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}-${index}-${safeName}`;
      const path = `${user.id}/${recipientId}/${uniqueName}`;
      const fileBody = await readFile(attachment.uri);
      const { error: uploadError } = await supabase.storage.from('message-media').upload(path, fileBody, {
        contentType: attachment.mimeType || 'application/octet-stream',
        cacheControl: '3600',
        upsert: false,
      });
      if (uploadError) throw new Error(`Could not upload ${attachment.name}: ${errorMessage(uploadError)}`);
      uploadedPaths.push(path);
      storedAttachments.push({
        id: attachment.id,
        name: attachment.name,
        mimeType: attachment.mimeType,
        size: attachment.size,
        path,
      });
    }
    const { error: insertError } = await supabase
      .from('direct_messages')
      .insert({
        sender_id: user.id,
        recipient_id: recipientId,
        body,
        attachments: storedAttachments,
      });
    if (insertError) throw new Error(`Could not send message: ${errorMessage(insertError)}`);
  } catch (error) {
    const cleanupErrors: string[] = [];
    if (uploadedPaths.length) {
      const { error: cleanupError } = await supabase.storage.from('message-media').remove(uploadedPaths);
      if (cleanupError) cleanupErrors.push(cleanupError.message);
    }
    const messageError = errorMessage(error);
    if (cleanupErrors.length) throw new Error(`${messageError} Cleanup also failed: ${cleanupErrors.join('; ')}`);
    throw new Error(messageError);
  }
}

export async function markDirectConversationRead(senderId: string) {
  const { error } = await supabase.rpc('mark_direct_messages_read', { other_user_id: senderId });
  if (error) throw new Error(`Could not mark messages as read: ${errorMessage(error)}`);
}
