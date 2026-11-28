import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  ActivityIndicator,
  AppState,
  Animated as NativeAnimated,
  FlatList,
  PanResponder,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  View,
  type FlatListProps,
  useWindowDimensions,
} from 'react-native';
import { FlashList } from '@shopify/flash-list';
import { Image as ExpoImage } from 'expo-image';
import { SymbolView } from 'expo-symbols';
import { Bell, Bookmark, Heart, MoreVertical, Search, Send } from 'lucide-react-native';
import { FeedBottomNav } from '@/components/feed-bottom-nav';
import { preloadAppScreens } from '@/lib/app-preload';
import { PostViewer } from '@/components/post-viewer';
import { PostComposer } from '@/components/post-composer';
import { PostVideo } from '@/components/post-video';
import { PostEngagementSheet } from '@/components/post-engagement-sheet';
import { FeedbackState } from '@/components/ui/feedback-state';
import Animated from 'react-native-reanimated';
import Svg, { Circle, Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { createThemeAwareStyles, useAppColorScheme } from '@/hooks/app-theme';
import { useUnreadNotificationCount } from '@/hooks/notification-provider';
import {
  fetchPublishedPosts,
  formatRelativePostTime,
  type PublishedPost,
  type PublishedPostRange,
} from '@/lib/posts';
import { deleteCachedData, getCachedData, setCachedData } from '@/lib/data-cache';
import {
  clearPersistedFeedSnapshot,
  readPersistedFeedSnapshot,
  writePersistedFeedSnapshot,
} from '@/lib/persisted-feed-cache';
import {
  fetchSavedPostIds,
  fetchPostEngagement,
  setPostSaved,
  setPostLiked,
  type PostEngagementSummary,
} from '@/lib/post-engagement';
import { supabase } from '@/lib/supabase';

const colors = {
  background: '#F6F8FC',
  panel: '#FFFFFF',
  white: '#FFFFFF',
  ink: '#17243A',
  muted: '#77849A',
  blue: '#246BDE',
  paleBlue: '#F2F7FF',
  border: '#E5ECF5',
};
const feedPageSize = 8;
const persistedFeedPageLimit = feedPageSize * 3;
const cachedMediaMaxAgeMs = 20 * 60 * 60 * 1000;
let liveFeedChannelInstance = 0;

const stories = [
  {
    name: 'You',
    image: '',
    own: true,
  },
  {
    name: 'Aarav',
    image: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=180&h=180&fit=crop&crop=faces',
  },
  {
    name: 'Meera',
    image: 'https://images.unsplash.com/photo-1524504388940-b1c1722653e1?w=180&h=180&fit=crop&crop=faces',
  },
  {
    name: 'Kabir',
    image: 'https://images.unsplash.com/photo-1500648767791-00dcc994a43e?w=180&h=180&fit=crop&crop=faces',
  },
  {
    name: 'Anaya',
    image: 'https://images.unsplash.com/photo-1531123897727-8f129e1688ce?w=180&h=180&fit=crop&crop=faces',
  },
  {
    name: 'Rohan',
    image: 'https://images.unsplash.com/photo-1506794778202-cad84cf45f1d?w=180&h=180&fit=crop&crop=faces',
  },
];

const postAuthors = [
  {
    name: 'Riya Sharma',
    handle: '@riyasharma',
    avatar: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=120&h=120&fit=crop&crop=faces',
  },
  {
    name: 'Ishaan Verma',
    handle: '@ishaanv',
    avatar: 'https://images.unsplash.com/photo-1500648767791-00dcc994a43e?w=120&h=120&fit=crop&crop=faces',
  },
  {
    name: 'Meera Patel',
    handle: '@meerainmotion',
    avatar: 'https://images.unsplash.com/photo-1524504388940-b1c1722653e1?w=120&h=120&fit=crop&crop=faces',
  },
  {
    name: 'Kabir Khan',
    handle: '@kabir.k',
    avatar: 'https://images.unsplash.com/photo-1506794778202-cad84cf45f1d?w=120&h=120&fit=crop&crop=faces',
  },
  {
    name: 'Anaya Singh',
    handle: '@anaya.singh',
    avatar: 'https://images.unsplash.com/photo-1531123897727-8f129e1688ce?w=120&h=120&fit=crop&crop=faces',
  },
];

const postSeeds = [
  {
    image: 'https://images.unsplash.com/photo-1529139574466-a303027c1d8b?w=1000&h=1300&fit=crop',
    caption: 'Little moments, big smiles ✨ #GwaliorDiaries',
    likes: '1.2k',
    comments: '128',
    shares: '46',
  },
  {
    image: 'https://images.unsplash.com/photo-1539109136881-3be0616acf4b?w=1000&h=1300&fit=crop',
    caption: 'A good day out in our city 🌇 #Gwalior',
    likes: '846',
    comments: '73',
    shares: '21',
  },
  {
    image: 'https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=1000&h=1300&fit=crop',
    caption: 'Finding my kind of sunshine ☀️ #CityLife',
    likes: '972',
    comments: '84',
    shares: '32',
  },
  {
    image: 'https://images.unsplash.com/photo-1517841905240-472988babdf9?w=1000&h=1300&fit=crop',
    caption: 'A little snapshot from today 📸 #MyGwalior',
    likes: '1.1k',
    comments: '96',
    shares: '37',
  },
  {
    image: 'https://images.unsplash.com/photo-1524250502761-1ac6f2e30d43?w=1000&h=1300&fit=crop',
    caption: 'Collecting moments, not things 💙',
    likes: '734',
    comments: '58',
    shares: '19',
  },
  {
    image: 'https://images.unsplash.com/photo-1526510747491-58f928ec870f?w=1000&h=1300&fit=crop',
    caption: 'Weekend mood: absolutely nowhere to be 🌿',
    likes: '1.4k',
    comments: '112',
    shares: '54',
  },
  {
    image: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=1000&h=1300&fit=crop',
    caption: 'Good energy looks good on everyone ✨',
    likes: '689',
    comments: '41',
    shares: '17',
  },
  {
    image: 'https://images.unsplash.com/photo-1515886657613-9f3515b0c78f?w=1000&h=1300&fit=crop',
    caption: 'Just me, my city, and a free afternoon ☁️',
    likes: '923',
    comments: '76',
    shares: '28',
  },
  {
    image: 'https://images.unsplash.com/photo-1500648767791-00dcc994a43e?w=1000&h=1300&fit=crop',
    caption: 'Out here making the most of the day 🙌',
    likes: '558',
    comments: '39',
    shares: '14',
  },
  {
    image: 'https://images.unsplash.com/photo-1531123897727-8f129e1688ce?w=1000&h=1300&fit=crop',
    caption: 'The best stories start close to home 💫',
    likes: '1.6k',
    comments: '143',
    shares: '68',
  },
  {
    image: 'https://images.unsplash.com/photo-1529626455594-4ff0802cfb7e?w=1000&h=1300&fit=crop',
    caption: 'A new day, a new reason to smile 🌼',
    likes: '791',
    comments: '62',
    shares: '23',
  },
  {
    image: 'https://images.unsplash.com/photo-1512316609839-ce289d3eba0a?w=1000&h=1300&fit=crop',
    caption: 'Somewhere between plans and happy accidents ✨',
    likes: '1.3k',
    comments: '108',
    shares: '43',
  },
  {
    image: 'https://images.unsplash.com/photo-1508214751196-bcfd4ca60f91?w=1000&h=1300&fit=crop',
    caption: 'The city feels a little brighter today 💙',
    likes: '638',
    comments: '47',
    shares: '18',
  },
  {
    image: 'https://images.unsplash.com/photo-1524504388940-b1c1722653e1?w=1000&h=1300&fit=crop',
    caption: 'Making ordinary days feel a bit more special 🌿',
    likes: '1.1k',
    comments: '91',
    shares: '35',
  },
  {
    image: 'https://images.unsplash.com/photo-1506794778202-cad84cf45f1d?w=1000&h=1300&fit=crop',
    caption: 'Good company, great memories. That’s the post 🤝',
    likes: '517',
    comments: '34',
    shares: '12',
  },
  {
    image: 'https://images.unsplash.com/photo-1503342217505-b0a15ec3261c?w=1000&h=1300&fit=crop',
    caption: 'A little more joy in the everyday ☀️',
    likes: '882',
    comments: '71',
    shares: '27',
  },
  {
    image: 'https://images.unsplash.com/photo-1509631179647-0177331693ae?w=1000&h=1300&fit=crop',
    caption: 'The best plans are the ones made with friends 💫',
    likes: '1.8k',
    comments: '152',
    shares: '74',
  },
  {
    image: 'https://images.unsplash.com/photo-1488426862026-3ee34a7d66df?w=1000&h=1300&fit=crop',
    caption: 'Taking the scenic route, as always 🌱',
    likes: '694',
    comments: '55',
    shares: '20',
  },
  {
    image: 'https://images.unsplash.com/photo-1544005313-94ddf0286df2?w=1000&h=1300&fit=crop',
    caption: 'Here’s to the little things that make a day 💙',
    likes: '1k',
    comments: '86',
    shares: '31',
  },
  {
    image: 'https://images.unsplash.com/photo-1520813792240-56fc4a3765a7?w=1000&h=1300&fit=crop',
    caption: 'A little reminder to enjoy where you are 🌸',
    likes: '763',
    comments: '59',
    shares: '22',
  },
];

const posts = Array.from({ length: 20 }, (_, index) => {
  const author = postAuthors[index % postAuthors.length];
  const post = postSeeds[index];
  return {
    id: `post-${index + 1}`,
    ...author,
    time: `${index + 2}h ago`,
    ...post,
  };
});

type FeedPost = (typeof posts)[number] & {
  videoUrl?: string;
  allowBookmarks?: boolean;
  isPublished?: boolean;
  createdAt?: string;
  mediaCachedAt?: number;
};

function mapPublishedPost(post: PublishedPost): FeedPost {
  const video = post.media.find((media) => media.mimeType.startsWith('video/'));
  const image = post.media.find((media) => media.mimeType.startsWith('image/'));
  return {
    id: post.id,
    name: post.authorName,
    handle: `@${post.authorUsername}`,
    avatar: post.authorAvatar,
    time: formatRelativePostTime(post.createdAt),
    image: image?.url ?? '',
    videoUrl: video?.url,
    isPublished: true,
    createdAt: post.createdAt,
    allowBookmarks: post.allowBookmarks,
    mediaCachedAt: Date.now(),
    caption: post.body,
    likes: '0',
    comments: '0',
    shares: '0',
  };
}

function toPostViewerItem(post: FeedPost, engagement?: PostEngagementSummary) {
  return {
    id: post.id,
    image: post.image || post.videoUrl || '',
    videoUrl: post.videoUrl,
    author: post.name,
    handle: post.handle,
    avatar: post.avatar,
    time: post.time,
    caption: post.caption,
    likes: engagement ? String(engagement.likeCount) : post.likes,
    comments: engagement ? String(engagement.commentCount) : post.comments,
    shares: post.shares,
    liked: engagement?.likedByMe ?? false,
    persisted: post.isPublished ?? false,
    allowBookmarks: post.allowBookmarks,
  };
}

type ReelPageProps = {
  post: FeedPost;
  height: number;
  active: boolean;
  onOpenAuthor: (handle: string) => void;
  liked: boolean;
  likesCount: string;
  commentsCount: string;
  onLike: (postId: string) => void;
  onOpenComments: (post: FeedPost) => void;
  onOpenLikes: (post: FeedPost) => void;
  saved: boolean;
  onToggleSave: (post: FeedPost) => void;
  onNotice: (message: string) => void;
};

function CommentIcon({ color, size }: { color: string; size: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path
        d="M6 4.5h12a3 3 0 0 1 3 3v6a3 3 0 0 1-3 3h-7l-5 4v-4a3 3 0 0 1-3-3v-6a3 3 0 0 1 3-3Z"
        fill="none"
        stroke={color}
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={1.7}
      />
    </Svg>
  );
}

const ReelPage = memo(function ReelPage({
  post,
  height,
  active,
  onOpenAuthor,
  liked,
  likesCount,
  commentsCount,
  onLike,
  onOpenComments,
  onOpenLikes,
  saved,
  onToggleSave,
  onNotice,
}: ReelPageProps) {
  return (
    <View style={[styles.reelPage, { height }]}>
      {post.videoUrl ? (
        <PostVideo
          active={active}
          muted={false}
          posterUri={post.image || undefined}
          uri={post.videoUrl}
          surfaceType={Platform.OS === 'android' ? 'textureView' : undefined}
          style={StyleSheet.absoluteFill}
        />
      ) : (
        <ExpoImage
          source={{ uri: post.image }}
          style={[StyleSheet.absoluteFill, styles.reelImage]}
          contentFit="cover"
          cachePolicy="memory-disk"
        />
      )}
      <Svg
        pointerEvents="none"
        style={styles.reelShade}
        viewBox="0 0 100 100"
        preserveAspectRatio="none">
        <Defs>
          <LinearGradient
            id={`reel-top-${post.id}`}
            x1="0"
            y1="0"
            x2="0"
            y2="100"
            gradientUnits="userSpaceOnUse">
            <Stop offset="0" stopColor="#101A2B" stopOpacity="0.5" />
            <Stop offset="0.38" stopColor="#101A2B" stopOpacity="0" />
          </LinearGradient>
          <LinearGradient
            id={`reel-bottom-${post.id}`}
            x1="0"
            y1="38"
            x2="0"
            y2="100"
            gradientUnits="userSpaceOnUse">
            <Stop offset="0" stopColor="#101A2B" stopOpacity="0" />
            <Stop offset="1" stopColor="#101A2B" stopOpacity="0.72" />
          </LinearGradient>
        </Defs>
        <Rect width="100" height="100" fill={`url(#reel-top-${post.id})`} />
        <Rect width="100" height="100" fill={`url(#reel-bottom-${post.id})`} />
      </Svg>

      <View style={styles.reelActions}>
        <Pressable
          accessibilityLabel={`View ${post.name}'s profile`}
          accessibilityRole="button"
          onPress={() => onOpenAuthor(post.handle)}
          style={styles.reelAuthorAction}>
          <ExpoImage
            source={{ uri: post.avatar }}
            style={styles.reelAvatar}
            contentFit="cover"
            cachePolicy="memory-disk"
          />
        </Pressable>
        <View style={styles.reelAction}>
          <Pressable
            accessibilityLabel={liked ? 'Unlike reel' : 'Like reel'}
            accessibilityRole="button"
            onPress={() => {
              onLike(post.id);
              onOpenLikes(post);
            }}
            style={styles.reelActionButton}>
            <Heart
              color={liked ? '#FF5268' : colors.white}
              fill={liked ? '#FF5268' : 'transparent'}
              size={27}
              strokeWidth={1.8}
            />
          </Pressable>
          <Pressable
            accessibilityLabel="Show people who liked this reel"
            accessibilityRole="button"
            onPress={() => onOpenLikes(post)}>
            <Text style={styles.reelActionCount}>{likesCount}</Text>
          </Pressable>
        </View>
        <Pressable
          accessibilityLabel="Show reel comments"
          accessibilityRole="button"
          onPress={() => onOpenComments(post)}
          style={styles.reelAction}>
          <CommentIcon color={colors.white} size={26} />
          <Text style={styles.reelActionCount}>{commentsCount}</Text>
        </Pressable>
        <Pressable
          accessibilityLabel="Share reel"
          accessibilityRole="button"
          onPress={() => onNotice('Sharing is coming soon')}
          style={styles.reelAction}>
          <Send color={colors.white} size={25} strokeWidth={1.8} />
          <Text style={styles.reelActionCount}>{post.shares}</Text>
        </Pressable>
        <Pressable
          accessibilityLabel={saved ? 'Unsave reel' : 'Save reel'}
          accessibilityRole="button"
          onPress={() => onToggleSave(post)}
          style={styles.reelAction}>
          <Bookmark
            color={saved ? '#F6A44B' : colors.white}
            fill={saved ? '#F6A44B' : 'transparent'}
            size={24}
            strokeWidth={1.8}
          />
          <Text style={styles.reelActionCount}>{saved ? 'Saved' : 'Save'}</Text>
        </Pressable>
      </View>

      <View style={styles.reelDetails}>
        <Pressable
          accessibilityLabel={`View ${post.name}'s profile`}
          accessibilityRole="button"
          onPress={() => onOpenAuthor(post.handle)}
          style={styles.reelAuthorDetails}>
          <Text style={styles.reelAuthorName}>{post.name}</Text>
          <Text style={styles.reelAuthorHandle}>{post.handle}</Text>
        </Pressable>
        <Text numberOfLines={2} style={styles.reelCaption}>
          {post.caption}
        </Text>
        <View style={styles.reelAudio}>
          <SymbolView
            name={{ ios: 'music.note', android: 'music_note', web: 'music_note' }}
            size={13}
            tintColor={colors.white}
          />
          <Text numberOfLines={1} style={styles.reelAudioText}>
            Original audio · {post.name}
          </Text>
        </View>
      </View>
    </View>
  );
});

type FeedPostCardProps = {
  post: FeedPost;
  isDark: boolean;
  activeVideo: boolean;
  liked: boolean;
  likeCount: string;
  commentCount: string;
  onOpenPost: (postId: string) => void;
  onOpenAuthor: (handle: string) => void;
  onNotice: (message: string) => void;
  onLike: (postId: string) => void;
  onOpenComments: (post: FeedPost) => void;
};

const FeedPostCard = memo(function FeedPostCard({
  post,
  isDark,
  activeVideo,
  liked,
  likeCount,
  commentCount,
  onOpenPost,
  onOpenAuthor,
  onNotice,
  onLike,
  onOpenComments,
}: FeedPostCardProps) {
  const contentIconColor = isDark ? '#F0F2F5' : colors.ink;

  return (
    <View style={styles.animatedPost}>
      <View style={styles.postCard}>
        <View style={styles.postHeader}>
          <Pressable
            accessibilityLabel={`View ${post.name}'s profile`}
            accessibilityRole="button"
            onPress={() => onOpenAuthor(post.handle)}
            style={styles.authorIdentity}>
            <ExpoImage
              source={{ uri: post.avatar }}
              style={styles.authorAvatar}
              contentFit="cover"
              cachePolicy="memory-disk"
              transition={240}
            />
            <View style={styles.authorCopy}>
              <View style={styles.authorNameRow}>
                <Text style={styles.authorName}>{post.name}</Text>
                <Text style={styles.verified}>●</Text>
              </View>
              <Text style={styles.authorHandle}>
                {post.handle} · {post.time}
              </Text>
            </View>
          </Pressable>
          <Pressable
            accessibilityLabel="More post options"
            accessibilityRole="button"
            onPress={() => onNotice('More post options')}
            style={({ pressed }) => [styles.moreButton, pressed && styles.pressed]}>
            <MoreVertical color={contentIconColor} size={19} strokeWidth={1.8} />
          </Pressable>
        </View>

        <View
          style={[
            styles.postImageContainer,
            !post.image && !post.videoUrl && styles.textOnlyPostContainer,
          ]}>
          {post.image && !post.videoUrl ? (
            <ExpoImage
              source={{ uri: post.image }}
              style={StyleSheet.absoluteFill}
              contentFit="cover"
              cachePolicy="memory-disk"
              transition={180}
            />
          ) : null}
          {post.videoUrl ? (
            <PostVideo
              active={activeVideo}
              muted
              posterUri={post.image || undefined}
              uri={post.videoUrl}
              style={StyleSheet.absoluteFill}
            />
          ) : null}
          <Pressable
            accessibilityLabel={`Open post by ${post.name}`}
            accessibilityRole="button"
            onPress={() => onOpenPost(post.id)}
            style={styles.openPost}
          />
        </View>

        <View style={styles.postFooter}>
          <View style={styles.postActions}>
            <Pressable
              accessibilityLabel={liked ? 'Unlike post' : 'Like post'}
              accessibilityRole="button"
              onPress={() => onLike(post.id)}
              style={({ pressed }) => [styles.postAction, pressed && styles.pressed]}>
              <Heart
                color={liked ? '#FF5268' : contentIconColor}
                fill={liked ? '#FF5268' : 'transparent'}
                size={21}
                strokeWidth={1.8}
              />
              <Text style={styles.actionCount}>{likeCount}</Text>
            </Pressable>
            <Pressable
              accessibilityLabel="Comments"
              accessibilityRole="button"
              onPress={() => onOpenComments(post)}
              style={({ pressed }) => [styles.postAction, pressed && styles.pressed]}>
              <CommentIcon color={contentIconColor} size={20} />
              <Text style={styles.actionCount}>{commentCount}</Text>
            </Pressable>
            <Pressable
              accessibilityLabel="Share post"
              accessibilityRole="button"
              onPress={() => onNotice('Sharing is coming soon')}
              style={({ pressed }) => [styles.postAction, pressed && styles.pressed]}>
              <Send color={contentIconColor} size={19} strokeWidth={1.8} />
              <Text style={styles.actionCount}>{post.shares}</Text>
            </Pressable>
          </View>
        </View>

        <View style={styles.postCaption}>
          <Text style={styles.captionText}>
            <Text style={styles.captionAuthor}>{post.name} </Text>
            {post.caption}
          </Text>
        </View>
      </View>
    </View>
  );
});

export default function FeedScreen() {
  const colorScheme = useAppColorScheme();
  const unreadNotificationCount = useUnreadNotificationCount();
  const isDark = colorScheme === 'dark';
  const router = useRouter();
  const { createPost } = useLocalSearchParams<{ createPost?: string }>();
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const [viewportHeight, setViewportHeight] = useState(0);
  const [feedTopBarHeight, setFeedTopBarHeight] = useState(0);
  const [isRefreshingFeed, setIsRefreshingFeed] = useState(false);
  const [newPostsCount, setNewPostsCount] = useState(0);
  const [isComposerVisible, setIsComposerVisible] = useState(false);
  const [selectedFeed, setSelectedFeed] = useState('Feed');
  const [feedTabsWidth, setFeedTabsWidth] = useState(0);
  const feedTabPosition = useRef(new NativeAnimated.Value(0)).current;
  const selectedFeedIndex = selectedFeed === 'Following' ? 1 : selectedFeed === 'Reels' ? 2 : 0;
  const feedTabWidth = Math.max(0, (feedTabsWidth - 14) / 3);

  useEffect(() => {
    NativeAnimated.spring(feedTabPosition, {
      toValue: selectedFeedIndex,
      damping: 28,
      stiffness: 190,
      mass: 1,
      useNativeDriver: true,
    }).start();
  }, [feedTabPosition, selectedFeedIndex]);

  const cachedEngagement = getCachedData<Record<string, PostEngagementSummary>>('feed:engagement') ?? {};
  const [likedPosts, setLikedPosts] = useState<string[]>(
    () => getCachedData<string[]>('feed:liked-posts')
      ?? Object.keys(cachedEngagement).filter((postId) => cachedEngagement[postId].likedByMe),
  );
  const [savedPostIds, setSavedPostIds] = useState<string[]>(
    () => getCachedData<string[]>('saved-post-ids') ?? [],
  );
  const [pendingSavedPostIds, setPendingSavedPostIds] = useState<string[]>([]);
  const [notice, setNotice] = useState('');
  const [selectedPostId, setSelectedPostId] = useState<string | null>(null);
  const [publishedPosts, setPublishedPosts] = useState<FeedPost[]>(
    () => getCachedData<FeedPost[]>('feed:published-posts') ?? [],
  );
  const [feedInitialLoadComplete, setFeedInitialLoadComplete] = useState(
    () => Boolean(getCachedData<FeedPost[]>('feed:published-posts')?.length),
  );
  const [feedCacheHydrated, setFeedCacheHydrated] = useState(
    () => Boolean(getCachedData<FeedPost[]>('feed:published-posts')?.length),
  );
  const [feedLoadError, setFeedLoadError] = useState('');
  const appPreloadStartedRef = useRef(false);
  const publishedPostsRef = useRef(publishedPosts);
  publishedPostsRef.current = publishedPosts;
  const feedListRef = useRef<FlashList<FeedPost>>(null);
  const reelsListRef = useRef<FlatList<FeedPost>>(null);
  const feedScrollOffsetRef = useRef(0);
  const pullDistance = useRef(new NativeAnimated.Value(0)).current;
  const pullSpace = pullDistance.interpolate({
    inputRange: [0, 76],
    outputRange: [0, 76],
    extrapolate: 'clamp',
  });
  const pullIndicatorOpacity = pullDistance.interpolate({
    inputRange: [0, 14, 34],
    outputRange: [0, 0.35, 1],
    extrapolate: 'clamp',
  });
  const isLoadingMorePostsRef = useRef(false);
  const [isLoadingMorePosts, setIsLoadingMorePosts] = useState(false);
  const [hasMorePosts, setHasMorePosts] = useState(
    () => getCachedData<boolean>('feed:has-more') ?? true,
  );
  const hasMorePostsRef = useRef(hasMorePosts);
  hasMorePostsRef.current = hasMorePosts;
  const historyExhaustedRef = useRef(
    getCachedData<boolean>('feed:history-exhausted')
      ?? getCachedData<boolean>('feed:has-more') === false,
  );
  const [engagementByPost, setEngagementByPost] = useState<Record<string, PostEngagementSummary>>(cachedEngagement);
  const [activeReelIndex, setActiveReelIndex] = useState(0);
  const [activeFeedVideoId, setActiveFeedVideoId] = useState<string | null>(null);
  const [activeEngagement, setActiveEngagement] = useState<{
    mode: 'comments' | 'likes';
    postId: string;
  } | null>(null);
  const [pendingLikeIds, setPendingLikeIds] = useState<string[]>([]);

  const updateHasMorePosts = useCallback((hasMore: boolean) => {
    hasMorePostsRef.current = hasMore;
    setHasMorePosts(hasMore);
    setCachedData('feed:has-more', hasMore);
  }, []);
  const isReels = selectedFeed === 'Reels';
  const reelPageHeight = viewportHeight || windowHeight - insets.bottom;
  const feedPosts: FeedPost[] = publishedPosts;
  const reelPosts: FeedPost[] = publishedPosts.filter((post) => post.videoUrl);
  const reelPostsRef = useRef(reelPosts);
  reelPostsRef.current = reelPosts;
  const postViewerItems = feedPosts.map((post) => toPostViewerItem(post, engagementByPost[post.id]));
  const feedViewabilityConfig = useRef({ itemVisiblePercentThreshold: 65 }).current;
  const prefetchedFeedImagesRef = useRef(new Set<string>());

  const showNotice = useCallback((message: string) => {
    setNotice(message);
    setTimeout(() => setNotice(''), 2200);
  }, []);

  const prefetchPostImages = useCallback(async (postsToPrefetch: FeedPost[]) => {
    const imageUrls = [...new Set(
      postsToPrefetch
        .slice(0, 4)
        .flatMap((post) => post.image ? [post.image] : []),
    )].filter((url) => !prefetchedFeedImagesRef.current.has(url));
    if (!imageUrls.length) return;
    for (const url of imageUrls) {
      prefetchedFeedImagesRef.current.add(url);
      if (prefetchedFeedImagesRef.current.size > 80) {
        const oldestUrl = prefetchedFeedImagesRef.current.values().next().value;
        if (oldestUrl) prefetchedFeedImagesRef.current.delete(oldestUrl);
      }
    }
    try {
      if (!await ExpoImage.prefetch(imageUrls, 'disk')) {
        imageUrls.forEach((url) => prefetchedFeedImagesRef.current.delete(url));
        console.warn('Could not prefetch some feed post images.');
      }
    } catch (error) {
      imageUrls.forEach((url) => prefetchedFeedImagesRef.current.delete(url));
      console.warn('Could not prefetch feed post images.', error);
    }
  }, []);

  const onFeedViewableItemsChanged = useRef<NonNullable<FlatListProps<FeedPost>['onViewableItemsChanged']>>(
    ({ viewableItems }) => {
      const visibleVideo = viewableItems.find(({ item, isViewable }) => isViewable && item.videoUrl);
      setActiveFeedVideoId(visibleVideo?.item.id ?? null);
      const lastVisibleIndex = Math.max(
        -1,
        ...viewableItems
          .filter((item) => item.isViewable && item.index !== null)
          .map((item) => item.index ?? -1),
      );
      if (lastVisibleIndex >= 0) {
        void prefetchPostImages(publishedPostsRef.current.slice(lastVisibleIndex + 1, lastVisibleIndex + 5));
        if (lastVisibleIndex >= publishedPostsRef.current.length - 4) {
          void loadMorePosts();
        }
      }
    },
  ).current;

  const onReelViewableItemsChanged = useRef<NonNullable<FlatListProps<FeedPost>['onViewableItemsChanged']>>(
    ({ viewableItems }) => {
      const visibleReel = viewableItems.find(({ isViewable, index }) => isViewable && index !== null);
      if (!visibleReel || typeof visibleReel.index !== 'number') return;
      setActiveReelIndex(visibleReel.index);
      void prefetchPostImages(reelPostsRef.current.slice(visibleReel.index + 1, visibleReel.index + 4));
      if (visibleReel.index >= reelPostsRef.current.length - 3) {
        void loadMorePosts();
      }
    },
  ).current;

  const openAuthorProfile = useCallback((handle: string) => {
    const username = handle.replace(/^@+/, '');
    if (!username) return;
    router.push({ pathname: '/profile', params: { username } });
  }, [router]);

  const refreshPostEngagement = useCallback(async (postIds: string[]) => {
    if (!postIds.length) return;
    try {
      const loadedEngagement = await fetchPostEngagement(postIds);
      const currentEngagement = getCachedData<Record<string, PostEngagementSummary>>('feed:engagement') ?? {};
      const nextEngagement = { ...currentEngagement, ...loadedEngagement };
      setEngagementByPost(nextEngagement);
      setCachedData('feed:engagement', nextEngagement);
      const currentLiked = getCachedData<string[]>('feed:liked-posts') ?? likedPosts;
      const postIdSet = new Set(postIds);
      const nextLiked = [
        ...currentLiked.filter((id) => !postIdSet.has(id)),
        ...postIds.filter((id) => loadedEngagement[id]?.likedByMe),
      ];
      setLikedPosts(nextLiked);
      setCachedData('feed:liked-posts', nextLiked);
    } catch (error) {
      showNotice(error instanceof Error ? error.message : 'Could not load likes and comments.');
    }
  }, [showNotice]);

  const refreshPublishedPosts = useCallback(async (options: { showNewPosts?: boolean } = {}) => {
    setFeedLoadError('');
    try {
      const currentPosts = getCachedData<FeedPost[]>('feed:published-posts') ?? [];
      const loadedPosts = await fetchPublishedPosts(undefined, {
        limit: feedPageSize,
        after: currentPosts[0]?.createdAt,
      });
      const mappedPosts = loadedPosts.map(mapPublishedPost);
      if (mappedPosts.length) {
        if (options.showNewPosts && feedScrollOffsetRef.current > 120) {
          setNewPostsCount((current) => current + mappedPosts.length);
        }
        const knownNewestPost = currentPosts[0] ?? publishedPostsRef.current[0];
        const byId = new Map([...mappedPosts, ...publishedPostsRef.current].map((post) => [post.id, post]));
        const merged = [...byId.values()].sort((a, b) =>
          (b.createdAt ?? '').localeCompare(a.createdAt ?? ''),
        );
        publishedPostsRef.current = merged;
        setPublishedPosts(merged);
        setCachedData('feed:published-posts', merged);
        void prefetchPostImages(mappedPosts);
        const oldestNewPost = mappedPosts[mappedPosts.length - 1];
        if (
          knownNewestPost?.createdAt &&
          mappedPosts.length === feedPageSize &&
          oldestNewPost?.createdAt &&
          oldestNewPost.createdAt > knownNewestPost.createdAt
        ) {
          const existingRanges = getCachedData<PublishedPostRange[]>('feed:pending-ranges') ?? [];
          setCachedData<PublishedPostRange[]>('feed:pending-ranges', [
            { after: knownNewestPost.createdAt, before: oldestNewPost.createdAt },
            ...existingRanges,
          ]);
          updateHasMorePosts(true);
        } else if (mappedPosts.length === feedPageSize) {
          if (!currentPosts.length) {
            historyExhaustedRef.current = false;
            setCachedData('feed:history-exhausted', false);
          }
          updateHasMorePosts(true);
        } else if (!currentPosts.length) {
          historyExhaustedRef.current = true;
          setCachedData('feed:history-exhausted', true);
          updateHasMorePosts(false);
        }
      } else if (!currentPosts.length) {
        historyExhaustedRef.current = true;
        setCachedData('feed:history-exhausted', true);
        updateHasMorePosts(false);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Could not load posts.';
      setFeedLoadError(message);
      showNotice(message);
    } finally {
      setFeedInitialLoadComplete(true);
    }
  }, [prefetchPostImages, showNotice, updateHasMorePosts]);

  const refreshFeed = useCallback(async () => {
    if (isRefreshingFeed) return;
    setIsRefreshingFeed(true);
    setNewPostsCount(0);
    NativeAnimated.spring(pullDistance, {
      toValue: 64,
      damping: 20,
      stiffness: 190,
      useNativeDriver: false,
    }).start();
    try {
      await refreshPublishedPosts();
    } finally {
      setIsRefreshingFeed(false);
      NativeAnimated.spring(pullDistance, {
        toValue: 0,
        damping: 20,
        stiffness: 190,
        useNativeDriver: false,
      }).start();
    }
  }, [isRefreshingFeed, pullDistance, refreshPublishedPosts]);

  const pullResponder = useMemo(
    () => PanResponder.create({
      onMoveShouldSetPanResponderCapture: (_, gesture) =>
        !isReels &&
        !isRefreshingFeed &&
        (
          feedScrollOffsetRef.current <= 2 ||
          gesture.y0 <= insets.top + feedTopBarHeight + 150 ||
          gesture.y0 >= windowHeight - 120
        ) &&
        gesture.dy > 8 &&
        gesture.dy > Math.abs(gesture.dx) * 1.2,
      onPanResponderMove: (_, gesture) => {
        const dragDistance = Math.max(0, gesture.dy);
        pullDistance.setValue(76 * (1 - Math.exp(-dragDistance / 55)));
      },
      onPanResponderRelease: (_, gesture) => {
        if (gesture.dy >= 82) {
          void refreshFeed();
          return;
        }
        NativeAnimated.spring(pullDistance, {
          toValue: 0,
          damping: 18,
          stiffness: 180,
          useNativeDriver: false,
        }).start();
      },
      onPanResponderTerminate: () => {
        NativeAnimated.spring(pullDistance, {
          toValue: 0,
          damping: 18,
          stiffness: 180,
          useNativeDriver: false,
        }).start();
      },
    }),
    [feedTopBarHeight, insets.top, isRefreshingFeed, isReels, pullDistance, refreshFeed, windowHeight],
  );

  const goToFeedTopAndRefresh = useCallback(() => {
    setSelectedFeed('Feed');
    feedScrollOffsetRef.current = 0;
    setNewPostsCount(0);
    feedListRef.current?.scrollToOffset({ offset: 0, animated: true });
    reelsListRef.current?.scrollToOffset({ offset: 0, animated: true });
    void refreshFeed();
  }, [refreshFeed]);

  useEffect(() => {
    let previousState = AppState.currentState ?? 'active';
    const subscription = AppState.addEventListener('change', (nextState) => {
      const returnedToForeground =
        previousState.match(/inactive|background/) && nextState === 'active';
      previousState = nextState;
      if (returnedToForeground) {
        void refreshPublishedPosts({ showNewPosts: true });
      }
    });
    const refreshTimer = setInterval(() => {
      if (AppState.currentState === 'active') {
        void refreshPublishedPosts({ showNewPosts: true });
      }
    }, 60_000);
    return () => {
      subscription.remove();
      clearInterval(refreshTimer);
    };
  }, [refreshPublishedPosts]);

  useEffect(() => {
    let active = true;
    const liveFeedChannel = supabase.channel(`live-feed-updates:${++liveFeedChannelInstance}`);
    liveFeedChannel
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'posts' },
        () => {
          if (active) void refreshPublishedPosts({ showNewPosts: true });
        },
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'post_likes' },
        (payload) => {
          const postId =
            (payload.new as { post_id?: string } | null)?.post_id
            ?? (payload.old as { post_id?: string } | null)?.post_id;
          if (active && postId) void refreshPostEngagement([postId]);
        },
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'post_comments' },
        (payload) => {
          const postId =
            (payload.new as { post_id?: string } | null)?.post_id
            ?? (payload.old as { post_id?: string } | null)?.post_id;
          if (active && postId) void refreshPostEngagement([postId]);
        },
      )
      .subscribe();
    return () => {
      active = false;
      void supabase.removeChannel(liveFeedChannel);
    };
  }, [refreshPostEngagement, refreshPublishedPosts]);

  useEffect(() => {
    const postIds = publishedPosts
      .filter((post) => post.isPublished && !engagementByPost[post.id])
      .map((post) => post.id);
    if (postIds.length) void refreshPostEngagement(postIds);
  }, [engagementByPost, publishedPosts, refreshPostEngagement]);

  useEffect(() => {
    let active = true;
    void fetchSavedPostIds()
      .then((postIds) => {
        if (!active) return;
        setSavedPostIds(postIds);
        setCachedData('saved-post-ids', postIds);
      })
      .catch((error: unknown) => {
        if (active) showNotice(error instanceof Error ? error.message : 'Could not load saved posts.');
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    if (publishedPostsRef.current.length) {
      setFeedCacheHydrated(true);
      return;
    }
    void readPersistedFeedSnapshot<FeedPost, PublishedPostRange>().then((snapshot) => {
      if (!active) return;
      if (snapshot && !publishedPostsRef.current.length) {
        publishedPostsRef.current = snapshot.posts;
        setPublishedPosts(snapshot.posts);
        setCachedData('feed:published-posts', snapshot.posts);
        setCachedData('feed:history-exhausted', snapshot.historyExhausted);
        historyExhaustedRef.current = snapshot.historyExhausted;
        if (snapshot.pendingRanges.length) {
          setCachedData('feed:pending-ranges', snapshot.pendingRanges);
        } else {
          deleteCachedData('feed:pending-ranges');
        }
        updateHasMorePosts(snapshot.hasMorePosts);
        setFeedInitialLoadComplete(true);
        void prefetchPostImages(snapshot.posts);
      }
      setFeedCacheHydrated(true);
    });
    return () => {
      active = false;
    };
  }, [prefetchPostImages, updateHasMorePosts]);

  useEffect(() => {
    if (feedCacheHydrated) void refreshPublishedPosts();
  }, [feedCacheHydrated, refreshPublishedPosts]);

  useEffect(() => {
    if (!publishedPosts.length) return;
    void writePersistedFeedSnapshot<FeedPost, PublishedPostRange>({
      posts: publishedPosts
        .filter((post) => {
          if (typeof post.mediaCachedAt !== 'number') return false;
          const age = Date.now() - post.mediaCachedAt;
          return age >= 0 && age < cachedMediaMaxAgeMs;
        })
        .slice(0, persistedFeedPageLimit),
      hasMorePosts,
      historyExhausted: historyExhaustedRef.current,
      pendingRanges: getCachedData<PublishedPostRange[]>('feed:pending-ranges') ?? [],
    });
  }, [hasMorePosts, publishedPosts]);

  const loadMorePosts = useCallback(async () => {
    if (isLoadingMorePostsRef.current || !hasMorePostsRef.current) return;
    isLoadingMorePostsRef.current = true;
    setIsLoadingMorePosts(true);
    try {
      const currentPosts = publishedPostsRef.current;
      const oldestPost = currentPosts[currentPosts.length - 1];
      const pendingRanges = getCachedData<PublishedPostRange[]>('feed:pending-ranges') ?? [];
      const pendingRange = pendingRanges[0];
      if (!pendingRange && historyExhaustedRef.current) {
        updateHasMorePosts(false);
        return;
      }
      if (!pendingRange && !oldestPost?.createdAt) {
        historyExhaustedRef.current = true;
        setCachedData('feed:history-exhausted', true);
        updateHasMorePosts(false);
        return;
      }

      const nextPage = await fetchPublishedPosts(undefined, pendingRange
        ? { limit: feedPageSize, after: pendingRange.after, before: pendingRange.before }
        : { limit: feedPageSize, before: oldestPost?.createdAt });
      const mappedPage = nextPage.map(mapPublishedPost);
      if (pendingRange) {
        const oldestNewPost = mappedPage[mappedPage.length - 1];
        if (mappedPage.length === feedPageSize && oldestNewPost?.createdAt) {
          setCachedData<PublishedPostRange[]>('feed:pending-ranges', [
            { ...pendingRange, before: oldestNewPost.createdAt },
            ...pendingRanges.slice(1),
          ]);
        } else {
          const remainingRanges = pendingRanges.slice(1);
          if (remainingRanges.length) setCachedData('feed:pending-ranges', remainingRanges);
          else deleteCachedData('feed:pending-ranges');
        }
      } else if (nextPage.length < feedPageSize) {
        historyExhaustedRef.current = true;
        setCachedData('feed:history-exhausted', true);
      }
      const byId = new Map([...publishedPostsRef.current, ...mappedPage].map((post) => [post.id, post]));
      const merged = [...byId.values()].sort((a, b) =>
        (b.createdAt ?? '').localeCompare(a.createdAt ?? ''),
      );
      publishedPostsRef.current = merged;
      setPublishedPosts(merged);
      setCachedData('feed:published-posts', merged);
      void prefetchPostImages(mappedPage);
      const hasMore = Boolean(pendingRange)
        || pendingRanges.length > 1
        || (!historyExhaustedRef.current && nextPage.length === feedPageSize);
      updateHasMorePosts(hasMore);
    } catch (error) {
      showNotice(error instanceof Error ? error.message : 'Could not load more posts.');
    } finally {
      isLoadingMorePostsRef.current = false;
      setIsLoadingMorePosts(false);
    }
  }, [prefetchPostImages, showNotice, updateHasMorePosts]);

  useEffect(() => {
    void prefetchPostImages((getCachedData<FeedPost[]>('feed:published-posts') ?? []).slice(0, feedPageSize));
  }, [prefetchPostImages]);

  useEffect(() => {
    if (!feedInitialLoadComplete || appPreloadStartedRef.current) return;
    appPreloadStartedRef.current = true;
    for (const route of ['/profile', '/inbox', '/discover', '/notifications', '/explore'] as const) {
      router.prefetch(route);
    }
    const timer = setTimeout(() => {
      void preloadAppScreens().catch((error: unknown) =>
        console.warn('Could not preload app screens.', error),
      );
    }, 1200);
    return () => clearTimeout(timer);
  }, [feedInitialLoadComplete, router]);

  useEffect(() => {
    setActiveReelIndex(0);
  }, [reelPosts.length]);

  useEffect(() => {
    if (createPost !== '1') return;
    setSelectedFeed('Feed');
    setIsComposerVisible(true);
    router.setParams({ createPost: '0' });
  }, [createPost, router]);

  async function toggleLike(postId: string) {
    const post = publishedPosts.find((item) => item.id === postId);
    if (!post) {
      showNotice('Likes are available on published posts.');
      return;
    }
    if (pendingLikeIds.includes(postId)) return;

    const previous = engagementByPost[postId] ?? {
      likeCount: 0,
      commentCount: 0,
      likedByMe: likedPosts.includes(postId),
    };
    const liked = !previous.likedByMe;
    const optimistic = {
      ...previous,
      likeCount: Math.max(0, previous.likeCount + (liked ? 1 : -1)),
      likedByMe: liked,
    };
    setEngagementByPost((current) => ({ ...current, [postId]: optimistic }));
    setLikedPosts((current) =>
      liked ? [...current, postId] : current.filter((id) => id !== postId),
    );
    setPendingLikeIds((current) => [...current, postId]);
    try {
      await setPostLiked(postId, liked);
      await refreshPostEngagement([postId]);
    } catch (error) {
      setEngagementByPost((current) => ({ ...current, [postId]: previous }));
      setLikedPosts((current) =>
        previous.likedByMe ? [...new Set([...current, postId])] : current.filter((id) => id !== postId),
      );
      showNotice(error instanceof Error ? error.message : 'Could not update your like.');
    } finally {
      setPendingLikeIds((current) => current.filter((id) => id !== postId));
    }
  }

  async function toggleSavedPost(post: FeedPost) {
    if (pendingSavedPostIds.includes(post.id)) return;
    if (!post.isPublished) {
      showNotice('Only published posts can be saved.');
      return;
    }
    if (post.allowBookmarks === false) {
      showNotice('The author does not allow this post to be saved.');
      return;
    }
    const wasSaved = savedPostIds.includes(post.id);
    const nextSavedPostIds = wasSaved
      ? savedPostIds.filter((id) => id !== post.id)
      : [post.id, ...savedPostIds];
    setSavedPostIds(nextSavedPostIds);
    setCachedData('saved-post-ids', nextSavedPostIds);
    setPendingSavedPostIds((current) => [...current, post.id]);
    try {
      await setPostSaved(post.id, !wasSaved);
    } catch (error) {
      setSavedPostIds(savedPostIds);
      setCachedData('saved-post-ids', savedPostIds);
      showNotice(error instanceof Error ? error.message : 'Could not update saved posts.');
    } finally {
      setPendingSavedPostIds((current) => current.filter((id) => id !== post.id));
    }
  }

  function openPostEngagement(mode: 'comments' | 'likes', post: FeedPost) {
    if (!post.isPublished) {
      showNotice('Comments and likes are available on published posts.');
      return;
    }
    setActiveEngagement({ mode, postId: post.id });
  }

  function openPostComposer() {
    setSelectedFeed('Feed');
    setIsComposerVisible(true);
  }

  function handlePostPublished() {
    showNotice('Post published successfully.');
    void refreshPublishedPosts();
  }

  const feedActionsRef = useRef({
    openPost: (_postId: string) => {},
    openAuthor: (_handle: string) => {},
    notice: (_message: string) => {},
    like: (_postId: string) => {},
    openEngagement: (_mode: 'comments' | 'likes', _post: FeedPost) => {},
    toggleSave: (_post: FeedPost) => {},
  });
  feedActionsRef.current = {
    openPost: (postId) => setSelectedPostId(postId),
    openAuthor: openAuthorProfile,
    notice: showNotice,
    like: (postId) => {
      void toggleLike(postId);
    },
    openEngagement: openPostEngagement,
    toggleSave: (post) => {
      void toggleSavedPost(post);
    },
  };
  const onOpenPostCard = useCallback(
    (postId: string) => feedActionsRef.current.openPost(postId),
    [],
  );
  const onOpenAuthorCard = useCallback(
    (handle: string) => feedActionsRef.current.openAuthor(handle),
    [],
  );
  const onFeedNotice = useCallback(
    (message: string) => feedActionsRef.current.notice(message),
    [],
  );
  const onFeedLike = useCallback(
    (postId: string) => feedActionsRef.current.like(postId),
    [],
  );
  const onFeedEngagement = useCallback(
    (mode: 'comments' | 'likes', post: FeedPost) =>
      feedActionsRef.current.openEngagement(mode, post),
    [],
  );
  const onFeedComments = useCallback(
    (post: FeedPost) => onFeedEngagement('comments', post),
    [onFeedEngagement],
  );
  const onFeedLikes = useCallback(
    (post: FeedPost) => onFeedEngagement('likes', post),
    [onFeedEngagement],
  );
  const onFeedToggleSave = useCallback(
    (post: FeedPost) => feedActionsRef.current.toggleSave(post),
    [],
  );

  return (
    <SafeAreaView
      {...pullResponder.panHandlers}
      edges={['bottom']}
      style={[
        styles.safeArea,
        isDark && styles.darkScreen,
        isReels && styles.reelsSafeArea,
      ]}>
      <StatusBar
        barStyle={isComposerVisible ? 'dark-content' : isReels || colorScheme === 'dark' ? 'light-content' : 'dark-content'}
      />
      <View
        style={[
          styles.header,
          isDark && styles.darkHeader,
          isReels && styles.reelsHeader,
          { paddingTop: insets.top + 10 },
        ]}>
        {isDark && !isReels ? (
          <Svg
            pointerEvents="none"
            preserveAspectRatio="none"
            style={styles.headerGradient}
            viewBox="0 0 100 200">
            <Defs>
              <LinearGradient id="feed-header-background" x1="0%" y1="0%" x2="0%" y2="100%">
                <Stop offset="0%" stopColor="#F6A44B" stopOpacity="0.34" />
                <Stop offset="48%" stopColor="#F6A44B" stopOpacity="0.12" />
                <Stop offset="100%" stopColor="#080808" stopOpacity="0" />
              </LinearGradient>
            </Defs>
            <Rect width="100" height="200" fill="url(#feed-header-background)" />
          </Svg>
        ) : null}
        <View
          onLayout={({ nativeEvent }) => {
            const height = nativeEvent.layout.height;
            setFeedTopBarHeight((current) => (current === height ? current : height));
          }}
          style={[styles.headerTop, isReels && styles.reelsHeaderTop]}>
          <View
            onLayout={({ nativeEvent }) => {
              const width = nativeEvent.layout.width;
              setFeedTabsWidth((current) => (current === width ? current : width));
            }}
            style={[
              styles.feedTabs,
              isDark && styles.darkFeedTabs,
              isReels && styles.reelFeedTabs,
            ]}>
            <NativeAnimated.View
              pointerEvents="none"
              style={[
                styles.feedTabIndicator,
                isDark && styles.darkFeedTabIndicator,
                { width: feedTabWidth },
                {
                  transform: [
                    {
                      translateX: feedTabPosition.interpolate({
                        inputRange: [0, 1, 2],
                        outputRange: [0, feedTabWidth + 4, (feedTabWidth + 4) * 2],
                      }),
                    },
                  ],
                },
              ]}
            />
            {['Feed', 'Following', 'Reels'].map((tab) => (
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ selected: selectedFeed === tab }}
                key={tab}
                onPress={() => {
                  setActiveEngagement(null);
                  setSelectedFeed(tab);
                }}
                style={({ pressed }) => [
                  styles.feedTab,
                  pressed && styles.feedTabPressed,
                ]}>
                <Text
                  style={[
                    styles.feedTabText,
                    (isDark || isReels) && styles.darkFeedTabText,
                    selectedFeed === tab && (isDark
                      ? styles.darkFeedTabTextActive
                      : styles.feedTabTextActive),
                  ]}>
                  {tab}
                </Text>
              </Pressable>
            ))}
          </View>
          <View style={styles.headerActions}>
            <Pressable
              accessibilityLabel="Search"
              accessibilityRole="button"
              onPress={() => router.push('/discover')}
              style={[
                styles.roundAction,
                isDark && styles.darkRoundAction,
                isReels && styles.reelRoundAction,
              ]}>
              <Search
                color={isReels || isDark ? colors.white : colors.blue}
                size={20}
                strokeWidth={1.8}
              />
            </Pressable>
            <Pressable
              accessibilityLabel={unreadNotificationCount > 0
                ? `Notifications, ${unreadNotificationCount} unread`
                : 'Notifications'}
              accessibilityRole="button"
              onPress={() => router.push('/notifications')}
              style={[
                styles.roundAction,
                isDark && styles.darkRoundAction,
                isReels && styles.reelRoundAction,
              ]}>
              <Bell
                color={isReels || isDark ? colors.white : colors.blue}
                size={19}
                strokeWidth={1.8}
              />
              {unreadNotificationCount > 0 ? (
                <View style={styles.notificationBadge}>
                  <Text style={styles.notificationBadgeText}>
                    {unreadNotificationCount > 99 ? '99+' : unreadNotificationCount}
                  </Text>
                </View>
              ) : null}
            </Pressable>
          </View>
        </View>

        {!isReels && (
          <>
            <NativeAnimated.View
              pointerEvents="none"
              style={[styles.refreshIndicatorSpace, { height: pullSpace, opacity: pullIndicatorOpacity }]}>
              <ActivityIndicator color={colors.muted} size="small" />
            </NativeAnimated.View>
            <ScrollView
              contentContainerStyle={styles.storiesContent}
              horizontal
              showsHorizontalScrollIndicator={false}>
              {stories.map((story, index) => (
                <View key={story.name}>
                  <Pressable
                    accessibilityLabel={`${story.own ? 'Add' : 'View'} ${story.own ? 'story' : `${story.name}'s story`}`}
                    accessibilityRole="button"
                    onPress={() => showNotice(story.own ? 'Story creation is coming soon' : `${story.name}’s story`)}
                    style={({ pressed }) => pressed && styles.pressed}>
                    <View style={styles.storyItem}>
                      <View
                        style={[
                          styles.storyRing,
                          isDark && styles.darkStoryRing,
                          story.own && styles.ownStoryRing,
                        ]}>
                        {story.own ? (
                          <View style={[styles.addStoryCircle, isDark && styles.darkAddStoryCircle]}>
                            <Text style={[styles.addStoryPlus, isDark && styles.darkAddStoryPlus]}>+</Text>
                          </View>
                        ) : (
                          <ExpoImage
                            source={{ uri: story.image }}
                            style={styles.storyAvatar}
                            contentFit="cover"
                            cachePolicy="memory-disk"
                            transition={260}
                          />
                        )}
                        {isDark && !story.own ? (
                          <Svg
                            pointerEvents="none"
                            style={styles.storyGradientRing}
                            viewBox="0 0 60 60">
                            <Defs>
                              <LinearGradient
                                id={`story-ring-${index}`}
                                x1="0%"
                                y1="100%"
                                x2="100%"
                                y2="0%">
                                <Stop offset="0%" stopColor="#F5A13A" />
                                <Stop offset="55%" stopColor="#FFD35C" />
                                <Stop offset="100%" stopColor="#FFF0A3" />
                              </LinearGradient>
                            </Defs>
                            <Circle
                              cx="30"
                              cy="30"
                              r="28"
                              fill="none"
                              stroke={`url(#story-ring-${index})`}
                              strokeWidth="2"
                            />
                          </Svg>
                        ) : null}
                      </View>
                      <Text numberOfLines={1} style={[styles.storyName, isDark && styles.darkStoryName]}>
                        {story.own ? 'Add Story' : story.name}
                      </Text>
                    </View>
                  </Pressable>
                </View>
              ))}
            </ScrollView>
          </>
        )}
      </View>

      {isReels ? (
        <FlatList
          ref={reelsListRef}
          key="reels-list"
          data={reelPosts}
          decelerationRate="fast"
          getItemLayout={(_, index) => ({
            length: reelPageHeight,
            offset: reelPageHeight * index,
            index,
          })}
          initialNumToRender={1}
          keyExtractor={(post) => post.id}
          maxToRenderPerBatch={2}
          refreshControl={
            <RefreshControl
              onRefresh={() => void refreshFeed()}
              refreshing={isRefreshingFeed}
              tintColor={colors.blue}
            />
          }
          onEndReached={() => {
            if (reelPosts.length) void loadMorePosts();
          }}
          onEndReachedThreshold={1.2}
          pagingEnabled
          onMomentumScrollEnd={({ nativeEvent }) => {
            setActiveReelIndex(Math.round(nativeEvent.contentOffset.y / reelPageHeight));
          }}
          onLayout={({ nativeEvent }) => {
            const height = nativeEvent.layout.height;
            setViewportHeight((current) => (current === height ? current : height));
          }}
          onScroll={({ nativeEvent }) => {
            feedScrollOffsetRef.current = nativeEvent.contentOffset.y;
          }}
          onViewableItemsChanged={onReelViewableItemsChanged}
          viewabilityConfig={feedViewabilityConfig}
          removeClippedSubviews={false}
          ListEmptyComponent={
            <FeedbackState
              loading={!feedLoadError && (
                !feedInitialLoadComplete || isLoadingMorePosts || isRefreshingFeed
              )}
              title={
                feedLoadError
                  ? 'Could not refresh reels'
                  : isRefreshingFeed
                    ? 'Refreshing reels...'
                  : isLoadingMorePosts
                    ? 'Finding reels...'
                    : feedInitialLoadComplete
                      ? 'No reels to show yet'
                      : 'Loading reels...'
              }
              description={
                feedLoadError
                  ? 'Check your connection and try again.'
                  : feedInitialLoadComplete
                    ? 'Videos from your community will show up here.'
                    : 'Loading videos from your community.'
              }
              actionLabel={isLoadingMorePosts || isRefreshingFeed
                ? undefined
                : feedLoadError
                  ? 'Try again'
                  : hasMorePosts
                    ? 'Find more reels'
                    : undefined}
              onAction={isLoadingMorePosts || isRefreshingFeed
                ? undefined
                : feedLoadError
                  ? () => void refreshFeed()
                  : () => void loadMorePosts()}
            />
          }
          renderItem={({ item: post, index }) => (
            <ReelPage
              active={index === activeReelIndex}
              height={reelPageHeight}
              onOpenAuthor={onOpenAuthorCard}
              liked={likedPosts.includes(post.id)}
              likesCount={String(engagementByPost[post.id]?.likeCount ?? post.likes)}
              commentsCount={String(engagementByPost[post.id]?.commentCount ?? post.comments)}
              onLike={onFeedLike}
              onOpenComments={onFeedComments}
              onOpenLikes={onFeedLikes}
              onNotice={onFeedNotice}
              onToggleSave={onFeedToggleSave}
              post={post}
              saved={savedPostIds.includes(post.id)}
            />
          )}
          showsVerticalScrollIndicator={false}
          style={styles.reelsList}
          windowSize={3}
        />
      ) : (
      <FlashList
        ref={feedListRef}
        key="feed-list"
        data={feedPosts}
        keyExtractor={(post) => post.id}
        estimatedItemSize={520}
        initialNumToRender={3}
        maxToRenderPerBatch={4}
        windowSize={5}
        bounces={false}
        overScrollMode="never"
        maintainVisibleContentPosition={{ minIndexForVisible: 1 }}
        onScroll={({ nativeEvent }) => {
          feedScrollOffsetRef.current = nativeEvent.contentOffset.y;
        }}
        scrollEventThrottle={16}
        onEndReached={() => void loadMorePosts()}
        onEndReachedThreshold={1.2}
        ListEmptyComponent={
          <FeedbackState
            loading={!feedLoadError && (!feedInitialLoadComplete || isRefreshingFeed)}
            title={
              feedLoadError
                ? 'Could not refresh your feed'
                : isRefreshingFeed
                  ? 'Refreshing your feed...'
                : feedInitialLoadComplete
                  ? 'Your feed is all caught up'
                  : 'Loading your feed...'
            }
            description={
              feedLoadError
                ? 'Check your connection and try again.'
                : 'Posts from your community will appear here.'
            }
            actionLabel={isRefreshingFeed
              ? undefined
              : feedLoadError
                ? 'Try again'
                : feedInitialLoadComplete
                  ? 'Create a post'
                  : undefined}
            onAction={isRefreshingFeed
              ? undefined
              : feedLoadError
                ? () => void refreshFeed()
                : () => setIsComposerVisible(true)}
          />
        }
        ListFooterComponent={isLoadingMorePosts ? (
          <FeedbackState
            compact
            loading
            title="Loading more posts..."
          />
        ) : undefined}
        onViewableItemsChanged={onFeedViewableItemsChanged}
        viewabilityConfig={feedViewabilityConfig}
        removeClippedSubviews
        contentContainerStyle={styles.feedContent}
        showsVerticalScrollIndicator={false}
        decelerationRate="normal"
        style={[styles.feedList, isDark && styles.darkFeedList]}
        renderItem={({ item: post }) => (
          <FeedPostCard
            activeVideo={activeFeedVideoId === post.id}
            commentCount={String(engagementByPost[post.id]?.commentCount ?? post.comments)}
            isDark={isDark}
            likeCount={String(engagementByPost[post.id]?.likeCount ?? post.likes)}
            liked={likedPosts.includes(post.id)}
            onLike={onFeedLike}
            onNotice={onFeedNotice}
            onOpenAuthor={onOpenAuthorCard}
            onOpenComments={onFeedComments}
            onOpenPost={onOpenPostCard}
            post={post}
          />
        )}
      />

      )}

      {isReels && isLoadingMorePosts ? (
        <View pointerEvents="none" style={styles.reelMoreLoading}>
          <ActivityIndicator color={colors.white} size="small" />
          <Text style={styles.reelMoreLoadingText}>Loading more reels...</Text>
        </View>
      ) : null}

      {newPostsCount > 0 ? (
        <Pressable
          accessibilityRole="button"
          onPress={goToFeedTopAndRefresh}
          style={styles.newPostsPill}>
          <Text style={styles.newPostsPillText}>
            {newPostsCount === 1 ? '1 new post' : `${newPostsCount} new posts`} · Tap to view
          </Text>
        </Pressable>
      ) : null}

      {notice ? (
        <View accessibilityLiveRegion="polite" style={styles.notice}>
          <Text style={styles.noticeText}>{notice}</Text>
        </View>
      ) : null}

      {activeEngagement ? (
        <PostEngagementSheet
          key={`${activeEngagement.postId}-${activeEngagement.mode}`}
          mode={activeEngagement.mode}
          onChanged={() => void refreshPostEngagement([activeEngagement.postId])}
          onClose={() => setActiveEngagement(null)}
          postId={activeEngagement.postId}
          visible
        />
      ) : null}

      <PostViewer
        initialPostId={selectedPostId}
        onEngagementChanged={(postId) => void refreshPostEngagement([postId])}
        onClose={() => setSelectedPostId(null)}
        posts={postViewerItems}
        visible={selectedPostId !== null}
      />
      {selectedPostId === null && activeEngagement === null && (
        <FeedBottomNav
          activeTab="Home"
          onHome={goToFeedTopAndRefresh}
          onCreate={openPostComposer}
          onNotice={showNotice}
          variant={isReels || colorScheme === 'dark' ? 'dark' : 'light'}
        />
      )}
      <PostComposer
        onClose={() => setIsComposerVisible(false)}
        onPublished={handlePostPublished}
        topOffset={insets.top + 10 + feedTopBarHeight}
        visible={isComposerVisible}
      />
    </SafeAreaView>
  );
}

const styles = createThemeAwareStyles(StyleSheet.create({
  safeArea: {
    flex: 1,
    width: '100%',
    maxWidth: 560,
    alignSelf: 'center',
    backgroundColor: colors.panel,
  },
  darkScreen: {
    backgroundColor: '#080808',
  },
  reelsSafeArea: {
    backgroundColor: '#080808',
  },
  header: {
    backgroundColor: colors.panel,
    borderBottomLeftRadius: 22,
    borderBottomRightRadius: 22,
    paddingBottom: 15,
    shadowColor: '#203A62',
    shadowOffset: { width: 0, height: 5 },
    shadowOpacity: 0.04,
    shadowRadius: 10,
    elevation: 3,
  },
  darkHeader: {
    backgroundColor: '#080808',
    shadowColor: '#000000',
    shadowOpacity: 0,
    elevation: 0,
  },
  headerGradient: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  reelsHeader: {
    position: 'absolute',
    top: 0,
    right: 0,
    left: 0,
    zIndex: 3,
    paddingBottom: 0,
    borderBottomLeftRadius: 0,
    borderBottomRightRadius: 0,
    backgroundColor: 'transparent',
    shadowOpacity: 0,
    shadowRadius: 0,
    elevation: 0,
  },
  headerTop: {
    minHeight: 50,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 21,
  },
  refreshIndicatorSpace: {
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  reelsHeaderTop: {
    minHeight: 50,
  },
  feedTabs: {
    position: 'relative',
    flexDirection: 'row',
    alignItems: 'center',
    flexGrow: 0,
    flexShrink: 1,
    width: 220,
    maxWidth: 260,
    height: 42,
    gap: 4,
    marginRight: 12,
    padding: 2,
    borderWidth: 1,
    borderColor: '#E5ECF5',
    borderRadius: 18,
    backgroundColor: '#F3F6FB',
  },
  feedTabIndicator: {
    position: 'absolute',
    top: 3,
    bottom: 3,
    left: 3,
    zIndex: 0,
    borderRadius: 13,
    backgroundColor: colors.blue,
    shadowColor: colors.blue,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.22,
    shadowRadius: 5,
    elevation: 3,
  },
  darkFeedTabIndicator: {
    backgroundColor: '#F6A44B',
    shadowColor: '#F6A44B',
  },
  darkFeedTabs: {
    borderColor: 'rgba(255,255,255,0.12)',
    backgroundColor: 'rgba(255,255,255,0.1)',
  },
  reelFeedTabs: {
    borderColor: 'rgba(255,255,255,0.16)',
    backgroundColor: 'rgba(0,0,0,0.34)',
  },
  feedTab: {
    flex: 1,
    zIndex: 1,
    minWidth: 0,
    minHeight: 36,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 3,
    borderRadius: 13,
  },
  feedTabPressed: {
    opacity: 0.82,
  },
  feedTabText: {
    color: colors.muted,
    fontSize: 13,
    fontWeight: '600',
  },
  feedTabTextActive: {
    color: colors.white,
    fontWeight: '700',
  },
  darkFeedTabTextActive: {
    color: '#17120B',
    fontWeight: '700',
  },
  darkFeedTabText: {
    color: 'rgba(255,255,255,0.72)',
  },
  headerActions: {
    flexDirection: 'row',
    gap: 10,
  },
  roundAction: {
    width: 42,
    height: 42,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 22,
    backgroundColor: colors.paleBlue,
  },
  darkRoundAction: {
    borderColor: '#353535',
    backgroundColor: '#1C1C1C',
  },
  reelRoundAction: {
    width: 36,
    height: 36,
    borderColor: 'rgba(255,255,255,0.4)',
    backgroundColor: 'rgba(20,32,49,0.28)',
  },
  notificationBadge: {
    position: 'absolute',
    minWidth: 17,
    height: 17,
    top: -4,
    right: -4,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
    borderRadius: 9,
    backgroundColor: '#F04452',
  },
  notificationBadgeText: {
    color: colors.white,
    fontSize: 9,
    fontWeight: '800',
  },
  storiesContent: {
    paddingLeft: 19,
    paddingTop: 15,
    paddingRight: 10,
    gap: 13,
  },
  storyItem: {
    width: 66,
    alignItems: 'center',
  },
  storyRing: {
    width: 60,
    height: 60,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: colors.blue,
    borderRadius: 31,
    padding: 3,
    backgroundColor: colors.white,
  },
  darkStoryRing: {
    backgroundColor: '#121212',
    borderColor: 'transparent',
  },
  ownStoryRing: {
    borderColor: 'transparent',
  },
  storyAvatar: {
    width: '100%',
    height: '100%',
    borderRadius: 27,
  },
  storyGradientRing: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  addStoryCircle: {
    width: '100%',
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 27,
    backgroundColor: colors.paleBlue,
  },
  darkAddStoryCircle: {
    backgroundColor: '#202020',
  },
  addStoryPlus: {
    marginTop: -3,
    color: colors.blue,
    fontSize: 31,
    fontWeight: '300',
  },
  darkAddStoryPlus: {
    color: '#F6A44B',
  },
  storyName: {
    maxWidth: 66,
    marginTop: 8,
    color: colors.ink,
    fontSize: 10,
  },
  darkStoryName: {
    color: '#E8E8E8',
  },
  feedContent: {
    paddingHorizontal: 16,
    paddingTop: 15,
    paddingBottom: 104,
    gap: 19,
    flexGrow: 1,
  },
  feedList: {
    flex: 1,
    backgroundColor: colors.background,
  },
  darkFeedList: {
    backgroundColor: '#080808',
  },
  reelsList: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: '#080808',
  },
  reelMoreLoading: {
    position: 'absolute',
    bottom: 96,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 20,
    backgroundColor: 'rgba(8,8,8,0.84)',
  },
  reelMoreLoadingText: {
    color: colors.white,
    fontSize: 12,
    fontWeight: '600',
  },
  reelPage: {
    width: '100%',
    justifyContent: 'flex-end',
    backgroundColor: '#080808',
  },
  reelImage: {
    width: '100%',
    height: '100%',
  },
  reelShade: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  reelActions: {
    position: 'absolute',
    right: 12,
    bottom: 110,
    alignItems: 'center',
    gap: 18,
  },
  reelAuthorAction: {
    width: 44,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  reelAvatar: {
    width: 40,
    height: 40,
    borderWidth: 2,
    borderColor: colors.white,
    borderRadius: 20,
  },
  reelAction: {
    minWidth: 42,
    alignItems: 'center',
    gap: 3,
  },
  reelActionButton: {
    minHeight: 30,
    alignItems: 'center',
    justifyContent: 'center',
  },
  reelActionCount: {
    color: colors.white,
    fontSize: 10,
    fontWeight: '600',
    textShadowColor: 'rgba(0,0,0,0.6)',
    textShadowRadius: 4,
  },
  reelDetails: {
    position: 'absolute',
    right: 76,
    bottom: 96,
    left: 17,
  },
  reelAuthorName: {
    color: colors.white,
    fontSize: 13,
    fontWeight: '700',
    textShadowColor: 'rgba(0,0,0,0.55)',
    textShadowRadius: 4,
  },
  reelAuthorDetails: {
    alignSelf: 'flex-start',
    marginBottom: 6,
  },
  reelAuthorHandle: {
    marginTop: 2,
    marginBottom: 5,
    color: '#FFFFFF',
    fontSize: 10,
    textShadowColor: 'rgba(0,0,0,0.55)',
    textShadowRadius: 4,
  },
  reelCaption: {
    color: colors.white,
    fontSize: 12,
    lineHeight: 17,
    textShadowColor: 'rgba(0,0,0,0.6)',
    textShadowRadius: 4,
  },
  reelAudio: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 8,
  },
  reelAudioText: {
    flexShrink: 1,
    color: colors.white,
    fontSize: 10,
    textShadowColor: 'rgba(0,0,0,0.55)',
    textShadowRadius: 4,
  },
  animatedPost: {
    width: '100%',
    marginBottom: 8,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 22,
    backgroundColor: colors.white,
    shadowColor: '#17243A',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.055,
    shadowRadius: 11,
    elevation: 2,
  },
  postCard: {
    width: '100%',
    borderRadius: 22,
    backgroundColor: colors.white,
  },
  postHeader: {
    minHeight: 68,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  authorIdentity: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
  },
  authorCopy: {
    flex: 1,
    minWidth: 0,
  },
  postImageContainer: {
    aspectRatio: 0.9,
    overflow: 'hidden',
    marginHorizontal: 12,
    borderRadius: 16,
    backgroundColor: '#E9EEF5',
  },
  textOnlyPostContainer: {
    backgroundColor: '#36445A',
  },
  openPost: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  authorAvatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
  },
  authorNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  authorName: {
    color: colors.ink,
    fontSize: 13,
    fontWeight: '700',
  },
  verified: {
    color: colors.blue,
    fontSize: 8,
  },
  authorHandle: {
    marginTop: 3,
    color: colors.muted,
    fontSize: 10,
  },
  moreButton: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 18,
    backgroundColor: colors.background,
  },
  postActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 20,
  },
  postAction: {
    minHeight: 42,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  actionCount: {
    color: colors.muted,
    fontSize: 11,
    fontWeight: '600',
  },
  postFooter: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 15,
    paddingTop: 5,
  },
  postCaption: {
    paddingHorizontal: 15,
    paddingBottom: 16,
  },
  captionText: {
    color: colors.ink,
    fontSize: 12,
    lineHeight: 18,
  },
  captionAuthor: {
    color: colors.ink,
    fontWeight: '700',
  },
  notice: {
    position: 'absolute',
    bottom: 86,
    alignSelf: 'center',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 20,
    backgroundColor: colors.blue,
  },
  newPostsPill: {
    position: 'absolute',
    top: 62,
    alignSelf: 'center',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 20,
    backgroundColor: colors.blue,
    elevation: 4,
  },
  newPostsPillText: {
    color: colors.white,
    fontSize: 12,
    fontWeight: '700',
  },
  noticeText: {
    color: colors.white,
    fontSize: 12,
  },
  pressed: {
    opacity: 0.76,
  },
}), { preserveWhiteText: true });
