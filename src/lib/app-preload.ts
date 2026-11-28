import { getCachedData, setCachedData } from '@/lib/data-cache';
import {
  fetchDirectConversations,
  fetchConversationMessages,
  type DirectConversation,
} from '@/lib/messages';
import { fetchPostEngagement, type PostEngagementSummary } from '@/lib/post-engagement';
import {
  fetchPublishedPostCount,
  fetchPublishedPosts,
  formatRelativePostTime,
  type PublishedPost,
} from '@/lib/posts';
import {
  fetchFollowState,
  fetchFollowingIds,
  fetchConnections,
  fetchProfileById,
  searchProfiles,
  type SocialProfile,
} from '@/lib/profiles';
import { writePersistedProfileSnapshot } from '@/lib/persisted-profile-cache';
import { supabase } from '@/lib/supabase';
import {
  fetchMarketplaceListings,
  fetchSavedMarketplaceListingIds,
  type MarketplaceKind,
} from '@/lib/marketplace';
import {
  readPersistedMarketplaceListings,
  writePersistedMarketplaceListings,
} from '@/lib/persisted-marketplace-cache';

const pageSize = 8;
const discoverPageSize = 12;
const profileAvatar = 'https://images.unsplash.com/photo-1524504388940-b1c1722653e1?w=320&h=320&fit=crop&crop=faces';

type ProfileMedia = {
  id: string;
  image: string;
  height: number;
  video: boolean;
  videoUrl?: string;
  persisted: boolean;
  saved: boolean;
  author: string;
  handle: string;
  avatar: string;
  time: string;
  caption: string;
  likes: string;
  comments: string;
  shares: string;
  createdAt?: string;
};

type CachedProfileScreen = {
  ownProfile: {
    name: string;
    email: string;
    username: string;
    bio: string;
    avatar: string;
  };
  viewedProfile: SocialProfile | null;
  profileOwnerId: string;
  followCounts: { followers: number; following: number };
  isFollowingProfile: boolean;
  profilePosts: ProfileMedia[];
  postsCount: number;
  hasMorePosts: boolean;
  followers?: SocialProfile[];
  following?: SocialProfile[];
};

type CachedInbox = {
  userId: string;
  conversations: DirectConversation[];
  nextCursor: string | null;
  latestCursor: string | null;
};

type CachedDiscoverPost = {
  id: string;
  image: string;
  videoUrl?: string;
  persisted?: boolean;
  liked?: boolean;
  allowBookmarks?: boolean;
  author: string;
  handle: string;
  avatar: string;
  time: string;
  caption: string;
  likes: string;
  comments: string;
  shares: string;
  type: 'Photo' | 'Reel' | 'Post';
  createdAt: string;
  rank: number;
  hasLocation: boolean;
  tags: string[];
};

let preloadGeneration = 0;
let activePreload: { userId: string; promise: Promise<void> } | undefined;

function mapProfilePost(post: PublishedPost): ProfileMedia {
  const image = post.media.find((media) => media.mimeType.startsWith('image/'));
  const video = post.media.find((media) => media.mimeType.startsWith('video/'));
  return {
    id: post.id,
    image: image?.url ?? '',
    height: 180,
    video: Boolean(video),
    videoUrl: video?.url,
    persisted: true,
    saved: false,
    author: post.authorName,
    handle: `@${post.authorUsername}`,
    avatar: post.authorAvatar,
    time: formatRelativePostTime(post.createdAt),
    caption: post.body,
    likes: '0',
    comments: '0',
    shares: '0',
    createdAt: post.createdAt,
  };
}

function mapDiscoverPost(post: PublishedPost, engagement?: PostEngagementSummary): CachedDiscoverPost {
  const image = post.media.find((media) => media.mimeType.startsWith('image/'));
  const video = post.media.find((media) => media.mimeType.startsWith('video/'));
  const tags = [...new Set(
    [...post.body.matchAll(/#([\p{L}\p{N}_]+)/gu)].map((match) => match[1].toLowerCase()),
  )];
  return {
    id: post.id,
    image: image?.url ?? '',
    videoUrl: video?.url,
    persisted: true,
    liked: engagement?.likedByMe ?? false,
    allowBookmarks: post.allowBookmarks,
    author: post.authorName,
    handle: `@${post.authorUsername}`,
    avatar: post.authorAvatar,
    time: formatRelativePostTime(post.createdAt),
    caption: post.body,
    likes: String(engagement?.likeCount ?? 0),
    comments: String(engagement?.commentCount ?? 0),
    shares: '0',
    type: video ? 'Reel' : image ? 'Photo' : 'Post',
    createdAt: post.createdAt,
    rank: engagement?.likeCount ?? 0,
    hasLocation: post.latitude !== null && post.longitude !== null,
    tags,
  };
}

async function preloadProfile(userId: string, generation: number) {
  const profile = await fetchProfileById(userId);
  if (!profile || generation !== preloadGeneration) return;

  const { data: { user }, error: userError } = await supabase.auth.getUser();
  if (userError) throw userError;
  if (!user || user.id !== userId || generation !== preloadGeneration) return;

  const ownProfile = {
    name: profile.name || user.user_metadata.full_name || '',
    email: user.email ?? '',
    username: profile.username || user.user_metadata.username || '',
    bio: profile.bio,
    avatar: profile.avatar || profileAvatar,
  };
  const [firstPage, followState, postsCount] = await Promise.all([
    fetchPublishedPosts(userId, { limit: pageSize }),
    fetchFollowState(userId),
    fetchPublishedPostCount(userId),
  ]);
  if (generation !== preloadGeneration) return;

  const posts = firstPage.map(mapProfilePost);
  const hasMore = firstPage.length === pageSize;
  const saveSnapshot = () => {
    setCachedData<ProfileMedia[]>(`profile:posts:${userId}`, posts);
    setCachedData(`profile:has-more:${userId}`, hasMore);
    setCachedData(`profile:history-exhausted:${userId}`, !hasMore);
    setCachedData<CachedProfileScreen>('profile:self', {
      ownProfile,
      viewedProfile: null,
      profileOwnerId: userId,
      followCounts: {
        followers: followState.followers,
        following: followState.following,
      },
      isFollowingProfile: followState.isFollowing,
      profilePosts: posts,
      postsCount,
      hasMorePosts: hasMore,
    });
  };
  saveSnapshot();
  void Promise.all(
    (['followers', 'following'] as const).map(async (type) => {
      try {
        const connections = await fetchConnections(userId, type);
        if (generation !== preloadGeneration) return;
        setCachedData(`profile:connections:${userId}:${type}`, connections);
        const snapshot = getCachedData<CachedProfileScreen>('profile:self');
        if (!snapshot || snapshot.profileOwnerId !== userId) return;
        const updatedSnapshot = { ...snapshot, [type]: connections };
        setCachedData('profile:self', updatedSnapshot);
        await writePersistedProfileSnapshot('profile:self', updatedSnapshot);
      } catch (error) {
        console.warn(`Could not preload profile ${type}.`, error);
      }
    }),
  );
}

async function preloadInbox(userId: string, generation: number) {
  const inbox = await fetchDirectConversations();
  if (inbox.userId !== userId || generation !== preloadGeneration) return;

  const cache: CachedInbox = {
    userId,
    conversations: inbox.conversations,
    nextCursor: inbox.nextCursor,
    latestCursor: inbox.latestCursor,
  };
  setCachedData('inbox', cache);

  const warmedThreads = await Promise.all(
    inbox.conversations.slice(0, 1).map(async (conversation) => ({
      conversationId: conversation.id,
      messages: await fetchConversationMessages(conversation.id, { limit: 15 }),
    })),
  );
  if (generation !== preloadGeneration) return;
  const currentInbox = getCachedData<CachedInbox>('inbox');
  if (!currentInbox || currentInbox.userId !== userId) return;
  const messagesByConversation = new Map(
    warmedThreads.map(({ conversationId, messages }) => [conversationId, messages]),
  );
  const conversations = currentInbox.conversations.map((conversation) => {
    const messages = messagesByConversation.get(conversation.id);
    if (!messages) return conversation;
    setCachedData(`inbox:thread:${conversation.id}`, true);
    return { ...conversation, messages };
  });
  setCachedData('inbox', { ...currentInbox, conversations });
}

async function preloadDiscover(generation: number) {
  const [profiles, followingIds, posts] = await Promise.all([
    searchProfiles('', discoverPageSize),
    fetchFollowingIds(),
    fetchPublishedPosts(undefined, { limit: discoverPageSize }),
  ]);
  if (generation !== preloadGeneration) return;

  const { data: { user }, error: userError } = await supabase.auth.getUser();
  if (userError) throw userError;
  if (generation !== preloadGeneration) return;

  const people = profiles
    .filter((person) => person.id !== user?.id)
    .map((person) => ({
      ...person,
      handle: `@${person.username}`,
      nearby: false,
      creator: false,
    }));
  setCachedData('discover:people', { people, followingIds });

  const engagement = await fetchPostEngagement(posts.map((post) => post.id));
  if (generation !== preloadGeneration) return;
  setCachedData(
    'discover:posts',
    posts.map((post) => mapDiscoverPost(post, engagement[post.id])),
  );
}

function marketplaceCacheKey(kind?: MarketplaceKind) {
  return `marketplace:listings:${kind ?? 'recommended'}`;
}

async function preloadMarketplace(generation: number) {
  const tabs: (MarketplaceKind | undefined)[] = [undefined, 'product', 'job', 'service'];
  const cachedListings = await Promise.all(
    tabs.map(async (kind) => ({
      kind,
      listings: await readPersistedMarketplaceListings(kind),
    })),
  );
  if (generation !== preloadGeneration) return;
  for (const { kind, listings } of cachedListings) {
    if (listings.length) setCachedData(marketplaceCacheKey(kind), listings);
  }

  await Promise.all([
    fetchSavedMarketplaceListingIds().then((savedIds) => {
      if (generation === preloadGeneration) {
        setCachedData('marketplace:saved-listing-ids', savedIds);
      }
    }).catch((error: unknown) => {
      console.warn('Could not preload marketplace saved listings.', error);
    }),
    ...tabs.map(async (kind) => {
      try {
        const listings = await fetchMarketplaceListings({ kind, limit: 60 });
        if (generation !== preloadGeneration) return;
        setCachedData(marketplaceCacheKey(kind), listings);
        void writePersistedMarketplaceListings(listings, kind);
      } catch (error) {
        console.warn(`Could not preload marketplace ${kind ?? 'recommended'} listings.`, error);
      }
    }),
  ]);
}

export function resetAppPreload() {
  preloadGeneration += 1;
  activePreload = undefined;
}

export function preloadAppScreens() {
  return supabase.auth.getSession().then(({ data, error }) => {
    if (error) throw error;
    const userId = data.session?.user.id;
    if (!userId) return;
    if (activePreload?.userId === userId) return activePreload.promise;

    const generation = preloadGeneration;
    const preload = Promise.all([
      preloadProfile(userId, generation).catch((error: unknown) =>
        console.warn('Could not preload the profile screen.', error),
      ),
      preloadInbox(userId, generation).catch((error: unknown) =>
        console.warn('Could not preload the inbox screen.', error),
      ),
      preloadDiscover(generation).catch((error: unknown) =>
        console.warn('Could not preload the discover screen.', error),
      ),
      preloadMarketplace(generation).catch((error: unknown) =>
        console.warn('Could not preload the marketplace screen.', error),
      ),
    ]).then(() => undefined);
    activePreload = { userId, promise: preload };
    return preload;
  });
}
