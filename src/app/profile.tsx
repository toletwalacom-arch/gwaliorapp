import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  Share,
  StatusBar,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import { File } from 'expo-file-system';
import * as DocumentPicker from 'expo-document-picker';
import { SymbolView } from 'expo-symbols';
import Animated, {
  Easing,
  FadeIn,
  FadeInDown,
  FadeOut,
  SlideInDown,
  SlideOutDown,
} from 'react-native-reanimated';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { FeedBottomNav } from '@/components/feed-bottom-nav';
import { PostViewer } from '@/components/post-viewer';
import { PostGridThumbnail } from '@/components/post-grid-thumbnail';
import { createThemeAwareStyles, useAppColorScheme, useAppTheme } from '@/hooks/app-theme';
import { unregisterCurrentDevicePushToken } from '@/hooks/notification-provider';
import {
  fetchPublishedPostCount,
  fetchPublishedPosts,
  formatRelativePostTime,
  type PublishedPost,
  type PublishedPostRange,
} from '@/lib/posts';
import {
  deleteCachedData,
  getCachedData,
  isCachedDataFresh,
  setCachedData,
} from '@/lib/data-cache';
import {
  readPersistedProfileSnapshot,
  writePersistedProfileSnapshot,
} from '@/lib/persisted-profile-cache';
import {
  fetchConnections,
  fetchFollowState,
  fetchProfileById,
  fetchProfileByUsername,
  saveOwnProfile,
  toggleFollow as toggleProfileFollow,
  type ProfilePhoto,
  type SocialProfile,
} from '@/lib/profiles';
import {
  persistProfileConnections,
  preloadProfileConnections,
} from '@/lib/profile-connections-cache';
import { fetchSavedPostIds } from '@/lib/post-engagement';
import { supabase } from '@/lib/supabase';

const colors = {
  background: '#080808',
  panel: '#121212',
  white: '#FFFFFF',
  muted: '#A6A6A6',
  accent: '#F6A44B',
};
const profilePostsPageSize = 8;
const persistedProfilePostLimit = profilePostsPageSize * 3;
const cachedProfileMediaMaxAgeMs = 20 * 60 * 60 * 1000;

type EditableProfile = {
  name: string;
  email: string;
  username: string;
  bio: string;
  avatar: string;
};

type ProfileMedia = {
  id: string;
  image: string;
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
  allowBookmarks?: boolean;
  mediaCachedAt?: number;
};

function mapProfilePost(post: PublishedPost): ProfileMedia {
  const image = post.media.find((media) => media.mimeType.startsWith('image/'));
  const video = post.media.find((media) => media.mimeType.startsWith('video/'));

  return {
    id: post.id,
    image: image?.url ?? '',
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
    allowBookmarks: post.allowBookmarks,
    mediaCachedAt: Date.now(),
  };
}

type CachedProfileScreen = {
  ownProfile: EditableProfile;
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

type SettingsToggleKey =
  | 'privateAccount'
  | 'activityStatus'
  | 'messageRequests'
  | 'likesNotifications'
  | 'commentsNotifications'
  | 'followsNotifications'
  | 'messagesNotifications';

const profileSettingsStorageKey = 'gwalior-app-profile-settings';
const defaultSettingToggles: Record<SettingsToggleKey, boolean> = {
  privateAccount: false,
  activityStatus: true,
  messageRequests: true,
  likesNotifications: true,
  commentsNotifications: true,
  followsNotifications: true,
  messagesNotifications: true,
};

async function readProfileSettings() {
  if (Platform.OS === 'web') {
    return typeof localStorage !== 'undefined'
      ? localStorage.getItem(profileSettingsStorageKey)
      : null;
  }
  return AsyncStorage.getItem(profileSettingsStorageKey);
}

async function writeProfileSettings(value: string) {
  if (Platform.OS === 'web') {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(profileSettingsStorageKey, value);
    }
    return;
  }
  await AsyncStorage.setItem(profileSettingsStorageKey, value);
}

type SettingsRow =
  | { title: string; description?: string; kind: 'toggle'; key: SettingsToggleKey }
  | { title: string; description?: string; kind: 'action'; message?: string }
  | { title: string; description?: string; kind: 'value'; value: string };

const settingsSections: { title: string; rows: SettingsRow[] }[] = [
  {
    title: 'Account',
    rows: [
      { title: 'Personal information', kind: 'action' },
      { title: 'Login & security', kind: 'action' },
      { title: 'Connected accounts', kind: 'action' },
    ],
  },
  {
    title: 'Privacy & safety',
    rows: [
      { title: 'Private account', description: 'Only approved followers can see your posts', kind: 'toggle', key: 'privateAccount' },
      { title: 'Activity status', description: 'Show when you are active', kind: 'toggle', key: 'activityStatus' },
      { title: 'Allow message requests', kind: 'toggle', key: 'messageRequests' },
      { title: 'Blocked accounts', kind: 'action' },
      { title: 'Muted words', kind: 'action' },
      { title: 'Report words', kind: 'action' },
      { title: 'Report history', kind: 'action' },
    ],
  },
  {
    title: 'Notifications',
    rows: [
      { title: 'Likes', kind: 'toggle', key: 'likesNotifications' },
      { title: 'Comments', kind: 'toggle', key: 'commentsNotifications' },
      { title: 'New followers', kind: 'toggle', key: 'followsNotifications' },
      { title: 'Messages', kind: 'toggle', key: 'messagesNotifications' },
    ],
  },
  {
    title: 'Appearance & accessibility',
    rows: [
      { title: 'Theme', kind: 'value', value: 'Dark' },
      { title: 'Text size', kind: 'value', value: 'Standard' },
      { title: 'Language', kind: 'value', value: 'English' },
    ],
  },
  {
    title: 'Data & support',
    rows: [
      { title: 'Download your information', kind: 'action' },
      { title: 'Clear search history', kind: 'action' },
      { title: 'Clear watch history', kind: 'action' },
      { title: 'Help center', kind: 'action' },
      { title: 'About', kind: 'action' },
      { title: 'Send feedback', kind: 'action' },
    ],
  },
  {
    title: 'Account actions',
    rows: [
      { title: 'Log out', kind: 'action' },
      { title: 'Delete account', kind: 'action', message: 'Account actions are not connected yet.' },
    ],
  },
];

const initialProfile: EditableProfile = {
  name: '',
  email: '',
  username: '',
  bio: '',
  avatar: 'https://images.unsplash.com/photo-1524504388940-b1c1722653e1?w=320&h=320&fit=crop&crop=faces',
};

function firstParamValue(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

const mediaTabs = [
  { name: 'All', icon: { ios: 'square.grid.2x2.fill', android: 'grid_view', web: 'grid_view' } },
  { name: 'Images', icon: { ios: 'photo', android: 'image', web: 'image' } },
  { name: 'Videos', icon: { ios: 'video', android: 'videocam', web: 'videocam' } },
  { name: 'Saved', icon: { ios: 'bookmark', android: 'bookmark_border', web: 'bookmark_border' } },
] as const;

export default function ProfileScreen() {
  const router = useRouter();
  useAppColorScheme();
  const {
    colorScheme,
    setColorScheme,
    textSize,
    setTextSize: setAppTextSize,
    language,
    setLanguage,
  } = useAppTheme();
  const isDark = colorScheme === 'dark';
  const settingsColors = isDark
    ? { background: '#151515', group: '#1C1C1C', text: '#FFFFFF', muted: '#A6A6A6', border: '#2A2A2A', close: '#292929' }
    : { background: '#F6F8FC', group: '#FFFFFF', text: '#17243A', muted: '#77849A', border: '#E5ECF5', close: '#EEF2F8' };
  const routeParams = useLocalSearchParams<{
    username?: string;
    name?: string;
    avatar?: string;
    bio?: string;
  }>();
  const routeUsername = firstParamValue(routeParams.username)?.replace(/^@+/, '');
  const profileCacheKey = routeUsername ? `profile:${routeUsername.toLowerCase()}` : 'profile:self';
  const cachedProfile = getCachedData<CachedProfileScreen>(profileCacheKey);
  const hasCachedProfile = Boolean(cachedProfile);
  const [hydratedProfileCacheKey, setHydratedProfileCacheKey] = useState(
    hasCachedProfile ? profileCacheKey : '',
  );
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const [selectedMediaTab, setSelectedMediaTab] = useState<(typeof mediaTabs)[number]['name']>('All');
  const [notice, setNotice] = useState('');
  const [selectedPostId, setSelectedPostId] = useState<string | null>(null);
  const [activeConnections, setActiveConnections] = useState<'followers' | 'following' | null>(null);
  const [connectionProfiles, setConnectionProfiles] = useState<SocialProfile[]>([]);
  const [connectionsLoading, setConnectionsLoading] = useState(false);
  const [connectionsError, setConnectionsError] = useState('');
  const connectionsRequestIdRef = useRef(0);
  const [ownProfile, setOwnProfile] = useState(cachedProfile?.ownProfile ?? initialProfile);
  const [viewedProfile, setViewedProfile] = useState<SocialProfile | null>(cachedProfile?.viewedProfile ?? null);
  const [profileOwnerId, setProfileOwnerId] = useState(cachedProfile?.profileOwnerId ?? '');
  const [followCounts, setFollowCounts] = useState(cachedProfile?.followCounts ?? { followers: 0, following: 0 });
  const [isFollowingProfile, setIsFollowingProfile] = useState(cachedProfile?.isFollowingProfile ?? false);
  const [isFollowBusy, setIsFollowBusy] = useState(false);
  const [profileDraft, setProfileDraft] = useState(initialProfile);
  const [selectedProfilePhoto, setSelectedProfilePhoto] = useState<ProfilePhoto | null>(null);
  const [profilePosts, setProfilePosts] = useState<ProfileMedia[]>(cachedProfile?.profilePosts ?? []);
  const [savedPosts, setSavedPosts] = useState<ProfileMedia[]>(
    () => getCachedData<ProfileMedia[]>(`profile:saved-posts:${cachedProfile?.profileOwnerId ?? ''}`) ?? [],
  );
  const [isLoadingSavedPosts, setIsLoadingSavedPosts] = useState(false);
  const profileLoadedRef = useRef(hasCachedProfile);
  const profilePostsRef = useRef(profilePosts);
  profilePostsRef.current = profilePosts;
  const prefetchedProfileImagesRef = useRef(new Set<string>());
  const [postsCount, setPostsCount] = useState(cachedProfile?.postsCount ?? 0);
  const [isLoadingProfile, setIsLoadingProfile] = useState(!cachedProfile);
  const [isRefreshingProfile, setIsRefreshingProfile] = useState(false);
  const [profileRefreshNonce, setProfileRefreshNonce] = useState(0);
  const isLoadingMoreProfilePostsRef = useRef(false);
  const [hasMoreProfilePosts, setHasMoreProfilePosts] = useState(
    cachedProfile?.hasMorePosts ?? (cachedProfile?.profilePosts.length ?? 0) >= profilePostsPageSize,
  );
  const hasMoreProfilePostsRef = useRef(hasMoreProfilePosts);
  hasMoreProfilePostsRef.current = hasMoreProfilePosts;
  const historyExhaustedProfileRef = useRef(
    cachedProfile?.profileOwnerId
      ? getCachedData<boolean>(`profile:history-exhausted:${cachedProfile.profileOwnerId}`)
        ?? cachedProfile.hasMorePosts === false
      : false,
  );
  const [profileLoadError, setProfileLoadError] = useState('');
  const [postsLoadError, setPostsLoadError] = useState('');
  const [isSigningOut, setIsSigningOut] = useState(false);
  const [isEditingProfile, setIsEditingProfile] = useState(false);
  const [isSavingProfile, setIsSavingProfile] = useState(false);
  const [profileEditError, setProfileEditError] = useState('');
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [activeSetting, setActiveSetting] = useState<SettingsRow | null>(null);
  const [detailValue, setDetailValue] = useState('');
  const [mutedWords, setMutedWords] = useState<string[]>([]);
  const [reportedWords, setReportedWords] = useState<string[]>([]);
  const [settingToggles, setSettingToggles] = useState(defaultSettingToggles);
  const [settingsPreferencesLoaded, setSettingsPreferencesLoaded] = useState(false);
  const settingsPreferencesLoadCompleted = useRef(false);

  useEffect(() => {
    if (settingsPreferencesLoadCompleted.current) return;
    let active = true;

    async function loadSettingsPreferences() {
      try {
        const serialized = await readProfileSettings();
        if (serialized && active) {
          const parsed: unknown = JSON.parse(serialized);
          if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
            throw new Error('Saved profile settings have an invalid format.');
          }

          const saved = parsed as Record<string, unknown>;
          const savedToggles = saved.toggles;
          if (savedToggles && typeof savedToggles === 'object' && !Array.isArray(savedToggles)) {
            const toggleValues = savedToggles as Record<string, unknown>;
            const restoredToggles = { ...defaultSettingToggles };
            for (const key of Object.keys(defaultSettingToggles) as SettingsToggleKey[]) {
              const value = toggleValues[key];
              if (typeof value === 'boolean') restoredToggles[key] = value;
            }
            setSettingToggles(restoredToggles);
          }
          if (Array.isArray(saved.mutedWords)) {
            setMutedWords(saved.mutedWords.filter((word): word is string => typeof word === 'string'));
          }
          if (Array.isArray(saved.reportedWords)) {
            setReportedWords(saved.reportedWords.filter((word): word is string => typeof word === 'string'));
          }
        }
      } catch (error) {
        console.error('Could not load profile settings.', error);
      } finally {
        if (active) {
          settingsPreferencesLoadCompleted.current = true;
          setSettingsPreferencesLoaded(true);
        }
      }
    }

    void loadSettingsPreferences();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!settingsPreferencesLoaded) return;

    const serialized = JSON.stringify({
      toggles: settingToggles,
      mutedWords,
      reportedWords,
    });
    void writeProfileSettings(serialized).catch((error: unknown) => {
      console.error('Could not save profile settings.', error);
    });
  }, [mutedWords, reportedWords, settingToggles, settingsPreferencesLoaded]);
  const isOwnProfile = !routeUsername || routeUsername.toLowerCase() === ownProfile.username.toLowerCase();
  const profile: EditableProfile = isOwnProfile
    ? ownProfile
    : {
        name: viewedProfile?.name ?? firstParamValue(routeParams.name) ?? routeUsername,
        email: '',
        username: viewedProfile?.username ?? routeUsername,
        bio: viewedProfile?.bio ?? firstParamValue(routeParams.bio) ?? '',
        avatar: viewedProfile?.avatar ?? firstParamValue(routeParams.avatar) ?? initialProfile.avatar,
      };

  const updateHasMoreProfilePosts = useCallback((ownerId: string, hasMore: boolean) => {
    hasMoreProfilePostsRef.current = hasMore;
    setHasMoreProfilePosts(hasMore);
    setCachedData(`profile:has-more:${ownerId}`, hasMore);
    const snapshot = getCachedData<CachedProfileScreen>(profileCacheKey);
    if (snapshot) setCachedData(profileCacheKey, { ...snapshot, hasMorePosts: hasMore });
  }, [profileCacheKey]);

  const prefetchProfileImages = useCallback(async (postsToPrefetch: ProfileMedia[]) => {
    const imageUrls = [...new Set(
      postsToPrefetch
        .slice(0, 4)
        .flatMap((post) => post.image ? [post.image] : []),
    )].filter((url) => !prefetchedProfileImagesRef.current.has(url));
    if (imageUrls.length) {
      for (const url of imageUrls) {
        prefetchedProfileImagesRef.current.add(url);
        if (prefetchedProfileImagesRef.current.size > 80) {
          const oldestUrl = prefetchedProfileImagesRef.current.values().next().value;
          if (oldestUrl) prefetchedProfileImagesRef.current.delete(oldestUrl);
        }
      }
      try {
        if (!await ExpoImage.prefetch(imageUrls, 'disk')) {
          imageUrls.forEach((url) => prefetchedProfileImagesRef.current.delete(url));
          console.warn('Could not prefetch some profile post images.');
        }
      } catch (error) {
        imageUrls.forEach((url) => prefetchedProfileImagesRef.current.delete(url));
        console.warn('Could not prefetch profile post images.', error);
      }
    }
  }, []);

  useEffect(() => {
    let active = true;
    profileLoadedRef.current = hasCachedProfile;
    if (hasCachedProfile) {
      setHydratedProfileCacheKey(profileCacheKey);
      return () => {
        active = false;
      };
    }

    void readPersistedProfileSnapshot<CachedProfileScreen>(profileCacheKey).then((snapshot) => {
      if (!active) return;
      if (!snapshot || profileLoadedRef.current) {
        setHydratedProfileCacheKey(profileCacheKey);
        return;
      }
      const recentPosts = snapshot.profilePosts.filter((post) => {
        if (typeof post.mediaCachedAt !== 'number') return false;
        const age = Date.now() - post.mediaCachedAt;
        return age >= 0 && age < cachedProfileMediaMaxAgeMs;
      }).slice(0, persistedProfilePostLimit);
      const hydratedProfile = { ...snapshot, profilePosts: recentPosts };

      setOwnProfile(snapshot.ownProfile);
      setProfileDraft(snapshot.ownProfile);
      setViewedProfile(snapshot.viewedProfile);
      setProfileOwnerId(snapshot.profileOwnerId);
      setFollowCounts(snapshot.followCounts);
      setIsFollowingProfile(snapshot.isFollowingProfile);
      profilePostsRef.current = recentPosts;
      setProfilePosts(recentPosts);
      setPostsCount(snapshot.postsCount);
      setCachedData(profileCacheKey, hydratedProfile);
      setCachedData(`profile:posts:${snapshot.profileOwnerId}`, recentPosts);
      setCachedData(`profile:has-more:${snapshot.profileOwnerId}`, snapshot.hasMorePosts);
      setCachedData(`profile:history-exhausted:${snapshot.profileOwnerId}`, !snapshot.hasMorePosts);
      if (snapshot.followers) {
        setCachedData(`profile:connections:${snapshot.profileOwnerId}:followers`, snapshot.followers);
      }
      if (snapshot.following) {
        setCachedData(`profile:connections:${snapshot.profileOwnerId}:following`, snapshot.following);
      }
      historyExhaustedProfileRef.current = !snapshot.hasMorePosts;
      updateHasMoreProfilePosts(snapshot.profileOwnerId, snapshot.hasMorePosts);
      setProfileLoadError('');
      setPostsLoadError('');
      setIsLoadingProfile(false);
      profileLoadedRef.current = true;
      void prefetchProfileImages(recentPosts);
      setHydratedProfileCacheKey(profileCacheKey);
    });

    return () => {
      active = false;
    };
  }, [hasCachedProfile, prefetchProfileImages, profileCacheKey, updateHasMoreProfilePosts]);

  useEffect(() => {
    if (hydratedProfileCacheKey !== profileCacheKey) return;
    let isMounted = true;
    const savedScreen = getCachedData<CachedProfileScreen>(profileCacheKey);
    profileLoadedRef.current = Boolean(savedScreen);
    if (savedScreen) {
      setOwnProfile(savedScreen.ownProfile);
      setProfileDraft(savedScreen.ownProfile);
      setViewedProfile(savedScreen.viewedProfile);
      setProfileOwnerId(savedScreen.profileOwnerId);
      setFollowCounts(savedScreen.followCounts);
      setIsFollowingProfile(savedScreen.isFollowingProfile);
      setProfilePosts(savedScreen.profilePosts);
      setPostsCount(savedScreen.postsCount);
      if (savedScreen.followers) {
        setCachedData(`profile:connections:${savedScreen.profileOwnerId}:followers`, savedScreen.followers);
      }
      if (savedScreen.following) {
        setCachedData(`profile:connections:${savedScreen.profileOwnerId}:following`, savedScreen.following);
      }
      updateHasMoreProfilePosts(
        savedScreen.profileOwnerId,
        savedScreen.hasMorePosts ?? savedScreen.profilePosts.length >= profilePostsPageSize,
      );
      setIsLoadingProfile(false);
    } else {
      setIsLoadingProfile(true);
      setProfilePosts([]);
      setPostsCount(0);
      setViewedProfile(null);
      setProfileOwnerId('');
      setFollowCounts({ followers: 0, following: 0 });
      setIsFollowingProfile(false);
      hasMoreProfilePostsRef.current = true;
      setHasMoreProfilePosts(true);
    }
    setProfileLoadError('');
    setPostsLoadError('');

    async function loadProfile() {
      try {
        const { data: { user }, error: userError } = await supabase.auth.getUser();
        if (userError) throw userError;
        if (!user) {
          router.replace('/');
          return;
        }

        const [loadedOwnProfile, requestedProfile] = await Promise.all([
          fetchProfileById(user.id),
          routeUsername ? fetchProfileByUsername(routeUsername) : Promise.resolve(null),
        ]);
        const profile: EditableProfile = {
          ...initialProfile,
          name: loadedOwnProfile?.name ?? user.user_metadata.full_name ?? '',
          email: user.email ?? '',
          username: loadedOwnProfile?.username ?? user.user_metadata.username ?? '',
          bio: loadedOwnProfile?.bio ?? '',
          avatar: loadedOwnProfile?.avatar ?? initialProfile.avatar,
        };
        if (isMounted) {
          setOwnProfile(profile);
          setProfileDraft(profile);
        }

        let targetProfile = loadedOwnProfile;
        if (routeUsername && routeUsername.toLowerCase() !== profile.username.toLowerCase()) {
          targetProfile = requestedProfile;
          if (!targetProfile) {
            if (isMounted) setPostsLoadError('Could not find this profile.');
            return;
          }
        }

        if (!targetProfile) {
          throw new Error('Your profile record could not be found.');
        }

        const isViewingOwnProfile = targetProfile.id === user.id;
        if (isMounted) {
          setProfileOwnerId(targetProfile.id);
          setViewedProfile(isViewingOwnProfile ? null : targetProfile);
        }

        const cachedPosts = getCachedData<ProfileMedia[]>(`profile:posts:${targetProfile.id}`) ?? [];
        historyExhaustedProfileRef.current = getCachedData<boolean>(
          `profile:history-exhausted:${targetProfile.id}`,
        ) ?? getCachedData<boolean>(`profile:has-more:${targetProfile.id}`) === false;
        const [newPosts, loadedFollowState, loadedPostsCount] = await Promise.all([
          fetchPublishedPosts(targetProfile.id, {
            limit: profilePostsPageSize,
            after: cachedPosts[0]?.createdAt,
          }),
          fetchFollowState(targetProfile.id),
          fetchPublishedPostCount(targetProfile.id),
        ]);
        const loadedPosts = [
          ...newPosts.map(mapProfilePost),
          ...cachedPosts.filter((cachedPost) => !newPosts.some((post) => post.id === cachedPost.id)),
        ];
        profilePostsRef.current = loadedPosts;
        setCachedData(`profile:posts:${targetProfile.id}`, loadedPosts);
        void prefetchProfileImages(loadedPosts);
        const pendingRangeKey = `profile:pending-ranges:${targetProfile.id}`;
        const oldestNewPost = newPosts[newPosts.length - 1];
        if (cachedPosts[0]?.createdAt && newPosts.length === profilePostsPageSize && oldestNewPost?.createdAt) {
          const existingRanges = getCachedData<PublishedPostRange[]>(pendingRangeKey) ?? [];
          setCachedData<PublishedPostRange[]>(pendingRangeKey, [
            { after: cachedPosts[0].createdAt, before: oldestNewPost.createdAt },
            ...existingRanges,
          ]);
        }
        let hasMore = getCachedData<boolean>(`profile:has-more:${targetProfile.id}`)
          ?? cachedPosts.length >= profilePostsPageSize;
        if (newPosts.length === profilePostsPageSize) {
          hasMore = true;
          if (!cachedPosts.length) {
            historyExhaustedProfileRef.current = false;
            setCachedData(`profile:history-exhausted:${targetProfile.id}`, false);
          }
        } else if (!cachedPosts.length) {
          hasMore = false;
          historyExhaustedProfileRef.current = true;
          setCachedData(`profile:history-exhausted:${targetProfile.id}`, true);
        }
        updateHasMoreProfilePosts(targetProfile.id, hasMore);
        if (isMounted) {
          setProfilePosts(loadedPosts);
          setPostsCount(loadedPostsCount);
          setFollowCounts({
            followers: loadedFollowState.followers,
            following: loadedFollowState.following,
          });
          setIsFollowingProfile(loadedFollowState.isFollowing);
          setCachedData(profileCacheKey, {
            ownProfile: profile,
            viewedProfile: isViewingOwnProfile ? null : targetProfile,
            profileOwnerId: targetProfile.id,
            followCounts: {
              followers: loadedFollowState.followers,
              following: loadedFollowState.following,
            },
            isFollowingProfile: loadedFollowState.isFollowing,
            profilePosts: loadedPosts,
            postsCount: loadedPostsCount,
            hasMorePosts: hasMore,
          } satisfies CachedProfileScreen);
          profileLoadedRef.current = true;
          void preloadProfileConnections(targetProfile.id, profileCacheKey);
        }
      } catch (error) {
        if (isMounted) {
          setProfileLoadError(error instanceof Error ? error.message : 'Unable to load your profile.');
        }
      } finally {
        if (isMounted) {
          setIsLoadingProfile(false);
          setIsRefreshingProfile(false);
        }
      }
    }

    void loadProfile();
    return () => {
      isMounted = false;
    };
  }, [hydratedProfileCacheKey, prefetchProfileImages, profileCacheKey, profileRefreshNonce, routeUsername, router, updateHasMoreProfilePosts]);

  useEffect(() => {
    const snapshot = getCachedData<CachedProfileScreen>(profileCacheKey);
    if (!snapshot) return;
    const recentPosts = snapshot.profilePosts
      .filter((post) => {
        if (typeof post.mediaCachedAt !== 'number') return false;
        const age = Date.now() - post.mediaCachedAt;
        return age >= 0 && age < cachedProfileMediaMaxAgeMs;
      })
      .slice(0, persistedProfilePostLimit);
    void writePersistedProfileSnapshot(profileCacheKey, {
      ...snapshot,
      profilePosts: recentPosts,
    });
  }, [
    followCounts,
    hasMoreProfilePosts,
    isFollowingProfile,
    ownProfile,
    profileCacheKey,
    profileOwnerId,
    profilePosts,
    postsCount,
    viewedProfile,
  ]);

  const loadMoreProfilePosts = useCallback(async () => {
    if (!profileOwnerId || isLoadingMoreProfilePostsRef.current || !hasMoreProfilePostsRef.current) return;
    isLoadingMoreProfilePostsRef.current = true;
    try {
      const oldestPost = profilePostsRef.current[profilePostsRef.current.length - 1];
      const pendingRangeKey = `profile:pending-ranges:${profileOwnerId}`;
      const pendingRanges = getCachedData<PublishedPostRange[]>(pendingRangeKey) ?? [];
      const pendingRange = pendingRanges[0];
      if (!pendingRange && historyExhaustedProfileRef.current) {
        updateHasMoreProfilePosts(profileOwnerId, false);
        return;
      }
      if (!pendingRange && !oldestPost?.createdAt) {
        historyExhaustedProfileRef.current = true;
        setCachedData(`profile:history-exhausted:${profileOwnerId}`, true);
        updateHasMoreProfilePosts(profileOwnerId, false);
        return;
      }

      const nextPage = await fetchPublishedPosts(profileOwnerId, pendingRange
        ? {
            limit: profilePostsPageSize,
            after: pendingRange.after,
            before: pendingRange.before,
          }
        : {
            limit: profilePostsPageSize,
            before: oldestPost?.createdAt,
          });
      const mappedPage = nextPage.map(mapProfilePost);
      if (pendingRange) {
        const oldestNewPost = mappedPage[mappedPage.length - 1];
        if (mappedPage.length === profilePostsPageSize && oldestNewPost?.createdAt) {
          setCachedData<PublishedPostRange[]>(pendingRangeKey, [
            { ...pendingRange, before: oldestNewPost.createdAt },
            ...pendingRanges.slice(1),
          ]);
        } else {
          const remainingRanges = pendingRanges.slice(1);
          if (remainingRanges.length) setCachedData(pendingRangeKey, remainingRanges);
          else deleteCachedData(pendingRangeKey);
        }
      } else if (nextPage.length < profilePostsPageSize) {
        historyExhaustedProfileRef.current = true;
        setCachedData(`profile:history-exhausted:${profileOwnerId}`, true);
      }
      const byId = new Map([...profilePostsRef.current, ...mappedPage].map((post) => [post.id, post]));
      const merged = [...byId.values()].sort((a, b) =>
        (b.createdAt ?? '').localeCompare(a.createdAt ?? ''),
      );
      profilePostsRef.current = merged;
      setProfilePosts(merged);
      setCachedData(`profile:posts:${profileOwnerId}`, merged);
      const hasMore = Boolean(pendingRange)
        || pendingRanges.length > 1
        || (!historyExhaustedProfileRef.current && nextPage.length === profilePostsPageSize);
      updateHasMoreProfilePosts(profileOwnerId, hasMore);
      const snapshot = getCachedData<CachedProfileScreen>(profileCacheKey);
      if (snapshot) setCachedData(profileCacheKey, { ...snapshot, profilePosts: merged, hasMorePosts: hasMore });
      void prefetchProfileImages(mappedPage);
    } catch (error) {
      setPostsLoadError(error instanceof Error ? error.message : 'Could not load more posts.');
    } finally {
      isLoadingMoreProfilePostsRef.current = false;
    }
  }, [prefetchProfileImages, profileCacheKey, profileOwnerId, updateHasMoreProfilePosts]);

  const activeMediaTab = !isOwnProfile && selectedMediaTab === 'Saved' ? 'All' : selectedMediaTab;
  const visibleMediaTabs = isOwnProfile ? mediaTabs : mediaTabs.filter((tab) => tab.name !== 'Saved');
  const visibleMedia = activeMediaTab === 'Saved'
    ? savedPosts
    : profilePosts.filter((media) => {
        if (activeMediaTab === 'Images') return Boolean(media.image);
        if (activeMediaTab === 'Videos') return media.video;
        return true;
      });

  useEffect(() => {
    if (
      !isOwnProfile ||
      activeMediaTab !== 'Saved' ||
      !profileOwnerId ||
      selectedPostId !== null
    ) return;
    let active = true;
    const savedPostsKey = `profile:saved-posts:${profileOwnerId}`;
    const cachedSavedPosts = getCachedData<ProfileMedia[]>(savedPostsKey);
    if (cachedSavedPosts) {
      setSavedPosts(cachedSavedPosts);
      setIsLoadingSavedPosts(false);
    } else {
      setIsLoadingSavedPosts(true);
    }

    async function loadSavedPosts() {
      try {
        const savedIds = await fetchSavedPostIds();
        const loadedPosts = savedIds.length
          ? await fetchPublishedPosts(undefined, { limit: savedIds.length, postIds: savedIds })
          : [];
        if (!active) return;
        const mappedPosts = loadedPosts.map((post) => ({ ...mapProfilePost(post), saved: true }));
        setSavedPosts(mappedPosts);
        setCachedData(savedPostsKey, mappedPosts);
        void prefetchProfileImages(mappedPosts);
      } catch (error) {
        if (active) {
          setPostsLoadError(error instanceof Error ? error.message : 'Could not load saved posts.');
        }
      } finally {
        if (active) setIsLoadingSavedPosts(false);
      }
    }

    void loadSavedPosts();
    return () => {
      active = false;
    };
  }, [
    activeMediaTab,
    isOwnProfile,
    prefetchProfileImages,
    profileOwnerId,
    selectedPostId,
  ]);
  const visibleProfileStats = [
    { value: String(followCounts.followers), label: 'Followers', connectionType: 'followers' as const },
    { value: String(followCounts.following), label: 'Following', connectionType: 'following' as const },
    { value: String(postsCount), label: 'Posts', connectionType: null },
  ];

  function showNotice(message: string) {
    setNotice(message);
    setTimeout(() => setNotice(''), 2200);
  }

  function openProfileEditor() {
    setProfileDraft(profile);
    setSelectedProfilePhoto(null);
    setProfileEditError('');
    setIsEditingProfile(true);
  }

  function closeProfileEditor() {
    setIsEditingProfile(false);
    setSelectedProfilePhoto(null);
    setProfileEditError('');
  }

  function updateProfileDraft(field: keyof EditableProfile, value: string) {
    setProfileDraft((current) => ({ ...current, [field]: value }));
    setProfileEditError('');
  }

  async function chooseProfilePhoto() {
    try {
      if (Platform.OS === 'web') {
        const result = await DocumentPicker.getDocumentAsync({
          type: 'image/*',
          copyToCacheDirectory: true,
        });
        if (result.canceled) return;

        const asset = result.assets[0];
        if (asset.mimeType && !asset.mimeType.startsWith('image/')) {
          setProfileEditError('Choose an image file for your profile photo.');
          return;
        }
        setSelectedProfilePhoto({
          uri: asset.uri,
          name: asset.name,
          mimeType: asset.mimeType || 'image/jpeg',
        });
        updateProfileDraft('avatar', asset.uri);
      } else {
        const result = await File.pickFileAsync({ mimeTypes: ['image/*'] });
        if (result.canceled) return;
        const pickedFile = result.result;
        if (pickedFile.type && !pickedFile.type.startsWith('image/')) {
          setProfileEditError('Choose an image file for your profile photo.');
          return;
        }
        setSelectedProfilePhoto({
          uri: pickedFile.uri,
          name: pickedFile.name,
          mimeType: pickedFile.type || 'image/jpeg',
          file: pickedFile,
        });
        updateProfileDraft('avatar', pickedFile.uri);
      }
    } catch (error) {
      console.error('Unable to select profile photo', error);
      setProfileEditError(error instanceof Error ? error.message : 'Could not open images. Please try again.');
    }
  }

  async function saveProfile() {
    if (isSavingProfile) return;
    const name = profileDraft.name.trim();
    if (!name) {
      setProfileEditError('Enter your name.');
      return;
    }
    if (profileDraft.bio.trim().length > 150) {
      setProfileEditError('Bio must be 150 characters or fewer.');
      return;
    }

    setIsSavingProfile(true);
    setProfileEditError('');
    try {
      const saved = await saveOwnProfile({
        fullName: name,
        bio: profileDraft.bio.trim(),
        photo: selectedProfilePhoto ?? undefined,
      });
      const updatedProfile = {
        ...profileDraft,
        name: saved.name,
        username: saved.username,
        email: ownProfile.email,
        bio: saved.bio,
        avatar: saved.avatar,
      };
      setOwnProfile(updatedProfile);
      setProfileDraft(updatedProfile);
      const updatedPosts = profilePosts.map((post) => ({
        ...post,
        author: saved.name,
        handle: `@${saved.username}`,
        avatar: saved.avatar,
      }));
      setProfilePosts(updatedPosts);
      setCachedData(profileCacheKey, {
        ownProfile: updatedProfile,
        viewedProfile,
        profileOwnerId,
        followCounts,
        isFollowingProfile,
        profilePosts: updatedPosts,
        postsCount,
        hasMorePosts: hasMoreProfilePosts,
      } satisfies CachedProfileScreen);
      closeProfileEditor();
      showNotice('Profile updated');
    } catch (error) {
      setProfileEditError(error instanceof Error ? error.message : 'Could not save your profile.');
    } finally {
      setIsSavingProfile(false);
    }
  }

  async function openConnections(type: 'followers' | 'following') {
    if (!profileOwnerId) return;
    const cacheKey = `profile:connections:${profileOwnerId}:${type}`;
    const cachedConnections = getCachedData<SocialProfile[]>(cacheKey);
    const requestId = ++connectionsRequestIdRef.current;
    setActiveConnections(type);
    setConnectionProfiles(cachedConnections ?? []);
    setConnectionsLoading(!cachedConnections);
    setConnectionsError('');
    if (cachedConnections && isCachedDataFresh(cacheKey, 30_000)) return;

    try {
      const loadedConnections = await fetchConnections(profileOwnerId, type);
      setCachedData(cacheKey, loadedConnections);
      void persistProfileConnections(profileOwnerId, profileCacheKey, type, loadedConnections);
      if (requestId === connectionsRequestIdRef.current) {
        setConnectionProfiles(loadedConnections);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : `Could not load ${type}.`;
      if (!cachedConnections && requestId === connectionsRequestIdRef.current) {
        setConnectionsError(message);
      } else if (cachedConnections) {
        showNotice(`Could not refresh ${type}: ${message}`);
      }
    } finally {
      if (requestId === connectionsRequestIdRef.current) setConnectionsLoading(false);
    }
  }

  async function handleFollowProfile() {
    if (!profileOwnerId || isFollowBusy) return;
    setIsFollowBusy(true);
    try {
      await toggleProfileFollow(profileOwnerId, isFollowingProfile);
      const nextFollowing = !isFollowingProfile;
      setIsFollowingProfile(nextFollowing);
      const nextFollowCounts = {
        ...followCounts,
        followers: followCounts.followers + (nextFollowing ? 1 : -1),
      };
      setFollowCounts(nextFollowCounts);
      const snapshot = getCachedData<CachedProfileScreen>(profileCacheKey);
      if (snapshot) setCachedData(profileCacheKey, {
        ...snapshot,
        followCounts: nextFollowCounts,
        isFollowingProfile: nextFollowing,
      });
    } catch (error) {
      showNotice(error instanceof Error ? error.message : 'Could not update follow status.');
    } finally {
      setIsFollowBusy(false);
    }
  }

  function openSetting(row: SettingsRow) {
    setDetailValue('');
    setActiveSetting(row);
  }

  async function handleSignOut() {
    if (isSigningOut) return;
    setIsSigningOut(true);
    try {
      try {
        await unregisterCurrentDevicePushToken();
      } catch (error) {
        console.warn('Could not unregister this device from push notifications before sign out.', error);
      }
      const { error } = await supabase.auth.signOut();
      if (error) throw error;
      setActiveSetting(null);
      setIsSettingsOpen(false);
      router.replace('/');
    } catch (error) {
      showNotice(error instanceof Error ? error.message : 'Unable to sign out. Please try again.');
    } finally {
      setIsSigningOut(false);
    }
  }

  function getSettingsValue(row: SettingsRow) {
    if (row.title === 'Theme') return colorScheme === 'dark' ? 'Dark' : 'Light';
    if (row.title === 'Text size') return textSize;
    if (row.title === 'Language') return language;
    return row.kind === 'value' ? row.value : '';
  }

  function applySettingDetail() {
    if (!activeSetting) return;
    const word = detailValue.trim();

    if (activeSetting.title === 'Muted words' || activeSetting.title === 'Report words') {
      if (!word) return;
      const updateWords = activeSetting.title === 'Muted words' ? setMutedWords : setReportedWords;
      updateWords((current) => [...new Set([...current, word])]);
      setDetailValue('');
      return;
    }

    if (activeSetting.title === 'Personal information') {
      setActiveSetting(null);
      setIsSettingsOpen(false);
      openProfileEditor();
      return;
    }

    if (activeSetting.title === 'Send feedback') {
      if (!word) return;
      setActiveSetting(null);
      showNotice('Feedback noted for this session');
      return;
    }

    if (activeSetting.title === 'Clear search history' || activeSetting.title === 'Clear watch history') {
      setActiveSetting(null);
      showNotice('There is no saved history on this device to clear');
      return;
    }

    if (activeSetting.title === 'Download your information') {
      const exportData = JSON.stringify({
        profile: ownProfile,
        preferences: { ...settingToggles, theme: colorScheme, textSize, language },
        mutedWords,
        reportedWords,
      }, null, 2);
      setActiveSetting(null);

      if (Platform.OS === 'web') {
        const fileUrl = URL.createObjectURL(new Blob([exportData], { type: 'application/json' }));
        const link = document.createElement('a');
        link.href = fileUrl;
        link.download = 'gwalior-account-information.json';
        link.click();
        URL.revokeObjectURL(fileUrl);
        showNotice('Your information download has started');
      } else {
        Share.share({ title: 'Account information', message: exportData }).catch((error: unknown) => {
          console.error('Unable to share account information', error);
          showNotice('Could not share your information. Please try again.');
        });
      }
      return;
    }

    if (activeSetting.title === 'Delete account') {
      setActiveSetting(null);
      showNotice('Account deletion needs a connected account service');
      return;
    }

    setActiveSetting(null);
  }

  if (isSettingsOpen) {
    return (
      <SafeAreaView edges={['top', 'bottom']} style={[styles.settingsScreen, { backgroundColor: settingsColors.background }]}>
        <StatusBar barStyle={isDark ? 'light-content' : 'dark-content'} />
        <View style={[styles.settingsSheet, { paddingBottom: Math.max(16, insets.bottom + 8), backgroundColor: settingsColors.background }]}>
          <View style={[styles.settingsHeader, { borderBottomColor: settingsColors.border }]}>
            <View>
              <Text style={[styles.settingsTitle, { color: settingsColors.text }]}>Settings</Text>
              <Text style={[styles.editSubtitle, { color: settingsColors.muted }]}>Manage your account and preferences</Text>
            </View>
            <Pressable
              accessibilityLabel="Close settings"
              accessibilityRole="button"
              onPress={() => setIsSettingsOpen(false)}
              style={[styles.editCloseButton, { backgroundColor: settingsColors.close }]}>
              <SymbolView
                name={{ ios: 'xmark', android: 'close', web: 'close' }}
                size={17}
                tintColor={settingsColors.text}
              />
            </Pressable>
          </View>
          <ScrollView
            contentContainerStyle={styles.settingsList}
            showsVerticalScrollIndicator={false}>
            {settingsSections.map((section) => (
              <View key={section.title}>
                <Text style={styles.settingsSectionTitle}>{section.title}</Text>
                <View style={[styles.settingsGroup, { backgroundColor: settingsColors.group, borderColor: settingsColors.border }]}>
                  {section.rows.map((row, index) => (
                    <View
                      key={row.title}
                      style={[
                        styles.settingsRow,
                        { borderBottomColor: settingsColors.border },
                        index === section.rows.length - 1 && styles.settingsRowLast,
                      ]}>
                      {row.kind === 'toggle' ? (
                        <>
                          <Pressable
                            accessibilityRole="switch"
                            accessibilityState={{ checked: settingToggles[row.key] }}
                            onPress={() => setSettingToggles((current) => ({
                              ...current,
                              [row.key]: !current[row.key],
                            }))}
                            style={styles.settingsRowCopy}>
                            <Text style={[styles.settingsRowTitle, { color: settingsColors.text }]}>{row.title}</Text>
                            {row.description ? (
                              <Text style={[styles.settingsRowDescription, { color: settingsColors.muted }]}>{row.description}</Text>
                            ) : null}
                          </Pressable>
                          <Switch
                            accessibilityLabel={row.title}
                            onValueChange={(value) => setSettingToggles((current) => ({
                              ...current,
                              [row.key]: value,
                            }))}
                            thumbColor="#FFFFFF"
                            trackColor={{ false: settingsColors.border, true: colors.accent }}
                            value={settingToggles[row.key]}
                          />
                        </>
                      ) : (
                        <Pressable
                          accessibilityRole="button"
                          onPress={() => openSetting(row)}
                          style={styles.settingsActionRow}>
                          <View style={styles.settingsRowCopy}>
                            <Text style={[styles.settingsRowTitle, { color: settingsColors.text }]}>{row.title}</Text>
                            {row.description ? (
                              <Text style={[styles.settingsRowDescription, { color: settingsColors.muted }]}>{row.description}</Text>
                            ) : null}
                          </View>
                          {row.kind === 'value' ? (
                            <Text style={[styles.settingsValue, { color: settingsColors.muted }]}>{getSettingsValue(row)}</Text>
                          ) : null}
                          <SymbolView
                            name={{ ios: 'chevron.right', android: 'chevron_right', web: 'chevron_right' }}
                            size={14}
                            tintColor={settingsColors.muted}
                          />
                        </Pressable>
                      )}
                    </View>
                  ))}
                </View>
              </View>
            ))}
          </ScrollView>
        </View>
        <Modal
          animationType="slide"
          onRequestClose={() => setActiveSetting(null)}
          transparent
          visible={activeSetting !== null}>
          <View style={styles.detailModalRoot}>
            <Pressable
              accessibilityLabel="Close setting details"
              onPress={() => setActiveSetting(null)}
              style={styles.editBackdrop}
            />
            <View style={[styles.settingDetailSheet, { backgroundColor: settingsColors.background }]}>
              <View style={[styles.settingsHeader, { borderBottomColor: settingsColors.border }]}>
                <Text style={[styles.settingsTitle, { color: settingsColors.text }]}>{activeSetting?.title}</Text>
                <Pressable
                  accessibilityLabel="Close setting details"
                  onPress={() => setActiveSetting(null)}
                  style={[styles.editCloseButton, { backgroundColor: settingsColors.close }]}>
                  <SymbolView name={{ ios: 'xmark', android: 'close', web: 'close' }} size={17} tintColor={settingsColors.text} />
                </Pressable>
              </View>
              {activeSetting?.title === 'Theme' ? (
                <View style={styles.settingChoices}>
                  {(['light', 'dark'] as const).map((scheme) => (
                    <Pressable
                      accessibilityRole="radio"
                      accessibilityState={{ selected: colorScheme === scheme }}
                      key={scheme}
                      onPress={() => {
                        setColorScheme(scheme);
                        setActiveSetting(null);
                      }}
                      style={[styles.settingChoice, { backgroundColor: settingsColors.group, borderColor: settingsColors.border }]}>
                      <Text style={[styles.settingsRowTitle, { color: settingsColors.text }]}>{scheme === 'light' ? 'Light' : 'Dark'}</Text>
                      <Text style={[styles.settingsRowDescription, { color: settingsColors.muted }]}>
                        {scheme === 'light' ? 'Use a bright appearance throughout the app' : 'Use a dark appearance throughout the app'}
                      </Text>
                      {colorScheme === scheme ? <Text style={styles.settingsValue}>Selected</Text> : null}
                    </Pressable>
                  ))}
                </View>
              ) : activeSetting?.title === 'Text size' || activeSetting?.title === 'Language' ? (
                <View style={styles.settingChoices}>
                  {(activeSetting.title === 'Text size' ? ['Small', 'Standard', 'Large'] : ['English', 'Hindi']).map((choice) => {
                    const selected = activeSetting.title === 'Text size' ? textSize === choice : language === choice;
                    return (
                      <Pressable
                        accessibilityRole="radio"
                        accessibilityState={{ selected }}
                        key={choice}
                        onPress={() => {
                          if (activeSetting.title === 'Text size') setAppTextSize(choice as 'Small' | 'Standard' | 'Large');
                          else setLanguage(choice as 'English' | 'Hindi');
                          setActiveSetting(null);
                        }}
                        style={[styles.settingChoice, { backgroundColor: settingsColors.group, borderColor: settingsColors.border }]}>
                        <Text style={[styles.settingsRowTitle, { color: settingsColors.text }]}>{choice}</Text>
                        {selected ? <Text style={styles.settingsValue}>Selected</Text> : null}
                      </Pressable>
                    );
                  })}
                </View>
              ) : (
                <ScrollView contentContainerStyle={styles.settingDetailContent}>
                  <Text style={[styles.settingsRowDescription, { color: settingsColors.muted }]}>
                    {activeSetting?.title === 'Muted words' || activeSetting?.title === 'Report words'
                      ? 'Words added here are saved on this device. A connected moderation service is needed to apply them across your account.'
                      : activeSetting?.title === 'Log out'
                        ? 'Sign out of your Supabase account on this device.'
                        : activeSetting?.title === 'Delete account'
                          ? 'Account deletion cannot be completed until an account service is connected.'
                          : activeSetting?.title === 'Blocked accounts'
                            ? 'No blocked accounts are saved in this session.'
                            : activeSetting?.title === 'Report history'
                              ? 'There are no reports recorded in this session.'
                              : activeSetting?.title === 'Clear search history' || activeSetting?.title === 'Clear watch history'
                                ? 'Clear the history stored by this app on this device.'
                                : activeSetting?.title === 'Download your information'
                                  ? 'Your profile information is currently stored locally in this app.'
                                  : activeSetting?.title === 'Send feedback'
                                    ? 'Share feedback about your experience.'
                                    : `${activeSetting?.title} is managed locally in this app. Account-level changes require a connected service.`}
                  </Text>
                  {activeSetting?.title === 'Muted words' || activeSetting?.title === 'Report words' || activeSetting?.title === 'Send feedback' ? (
                    <TextInput
                      onChangeText={setDetailValue}
                      placeholder={activeSetting.title === 'Send feedback' ? 'Write your feedback' : 'Enter a word'}
                      placeholderTextColor={settingsColors.muted}
                      style={[styles.settingDetailInput, { color: settingsColors.text, borderColor: settingsColors.border, backgroundColor: settingsColors.group }]}
                      value={detailValue}
                    />
                  ) : null}
                  {(activeSetting?.title === 'Muted words' || activeSetting?.title === 'Report words') &&
                  (activeSetting.title === 'Muted words' ? mutedWords : reportedWords).length > 0 ? (
                    <View style={styles.mutedWordList}>
                      {(activeSetting.title === 'Muted words' ? mutedWords : reportedWords).map((word) => (
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={`Remove ${word}`}
                          key={word}
                          onPress={() => {
                            const updateWords = activeSetting.title === 'Muted words' ? setMutedWords : setReportedWords;
                            updateWords((current) => current.filter((entry) => entry !== word));
                          }}
                          style={[styles.mutedWordChip, { backgroundColor: settingsColors.group, borderColor: settingsColors.border }]}>
                          <Text style={[styles.settingsRowTitle, { color: settingsColors.text }]}>{word}  ×</Text>
                        </Pressable>
                      ))}
                    </View>
                  ) : null}
                  <Pressable
                    accessibilityRole="button"
                    disabled={isSigningOut}
                    onPress={() => activeSetting?.title === 'Log out' ? void handleSignOut() : applySettingDetail()}
                    style={styles.settingPrimaryButton}>
                    <Text style={styles.settingPrimaryButtonText}>
                      {activeSetting?.title === 'Log out' ? isSigningOut ? 'Signing out...' : 'Log out'
                        : activeSetting?.title === 'Delete account' ? 'Close'
                          : activeSetting?.title === 'Clear search history' || activeSetting?.title === 'Clear watch history' ? 'Clear history'
                            : activeSetting?.title === 'Muted words' || activeSetting?.title === 'Report words' ? 'Add word'
                              : activeSetting?.title === 'Send feedback' ? 'Send feedback'
                                : activeSetting?.title === 'Download your information' ? 'Download information' : 'Done'}
                    </Text>
                  </Pressable>
                </ScrollView>
              )}
            </View>
          </View>
        </Modal>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView edges={['bottom']} style={styles.safeArea}>
      <StatusBar barStyle={isDark ? 'light-content' : 'dark-content'} />
      <ScrollView
        refreshControl={
          <RefreshControl
            refreshing={isRefreshingProfile}
            onRefresh={() => {
              setIsRefreshingProfile(true);
              setProfileRefreshNonce((value) => value + 1);
            }}
            tintColor={colors.accent}
          />
        }
        onScroll={({ nativeEvent }) => {
          const { contentOffset, contentSize, layoutMeasurement } = nativeEvent;
          const scrollableDistance = Math.max(1, contentSize.height - layoutMeasurement.height);
          const progress = Math.min(1, Math.max(0, contentOffset.y / scrollableDistance));
          const mediaProgress = Math.min(1, Math.max(0, (progress - 0.25) / 0.75));
          const prefetchStart = Math.floor(mediaProgress * Math.max(0, visibleMedia.length - 4));
          void prefetchProfileImages(visibleMedia.slice(prefetchStart + 2, prefetchStart + 6));
          if (contentOffset.y > 0 && contentOffset.y + layoutMeasurement.height >= contentSize.height - 600) {
            void loadMoreProfilePosts();
          }
        }}
        scrollEventThrottle={120}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}>
        <View style={styles.cover}>
          <ExpoImage
            source={{
              uri: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=1200&h=700&fit=crop',
            }}
            style={styles.coverImage}
            contentFit="cover"
            cachePolicy="memory-disk"
            transition={300}
          />
          <View style={[styles.coverTopRow, { top: insets.top + 10 }]}>
            {!isOwnProfile ? (
              <>
                <Pressable
                  accessibilityLabel="Back"
                  accessibilityRole="button"
                  onPress={() => router.back()}
                  style={[styles.settingsButton, styles.profileBackButton]}>
                  <SymbolView
                    name={{ ios: 'chevron.left', android: 'arrow_back', web: 'arrow_back' }}
                    size={18}
                    tintColor={colors.white}
                  />
                </Pressable>
                <Pressable
                  accessibilityLabel={`Message ${profile.name}`}
                  accessibilityRole="button"
                  onPress={() => router.push({ pathname: '/inbox', params: { handle: profile.username } })}
                  style={styles.messageProfileButton}>
                  <SymbolView
                    name={{ ios: 'bubble.left.fill', android: 'chat_bubble', web: 'chat_bubble' }}
                    size={16}
                    tintColor={colors.white}
                  />
                  <Text style={styles.messageProfileText}>Message</Text>
                </Pressable>
              </>
            ) : (
              <Pressable
                accessibilityLabel="Profile settings"
                accessibilityRole="button"
                onPress={() => setIsSettingsOpen(true)}
                style={styles.settingsButton}>
                <SymbolView
                  name={{ ios: 'slider.horizontal.3', android: 'tune', web: 'tune' }}
                  size={18}
                  tintColor={colors.white}
                />
              </Pressable>
            )}
          </View>
        </View>

        <View style={styles.profileDetails}>
          <View style={styles.avatarFrame}>
            <ExpoImage
              source={{ uri: profile.avatar }}
              style={styles.avatar}
              contentFit="cover"
              cachePolicy="memory-disk"
              transition={250}
            />
            {isOwnProfile ? (
              <Pressable
                accessibilityLabel="Add to story"
                accessibilityRole="button"
                onPress={() => showNotice('Story creation is coming soon')}
                style={styles.addStoryButton}>
                <Text style={styles.addStoryText}>+</Text>
              </Pressable>
            ) : null}
          </View>

          <View style={styles.nameRow}>
            <Text style={styles.name}>
              {isOwnProfile && isLoadingProfile ? 'Loading profile...' : profile.name || 'Your name'}
            </Text>
            {isOwnProfile ? (
              <Pressable
                accessibilityLabel="Edit profile"
                accessibilityRole="button"
                onPress={openProfileEditor}
                style={styles.editButton}>
                <Text style={styles.editText}>Edit profile</Text>
              </Pressable>
            ) : (
              <Pressable
                accessibilityLabel={isFollowingProfile ? `Unfollow ${profile.name}` : `Follow ${profile.name}`}
                accessibilityRole="button"
                disabled={isFollowBusy || !profileOwnerId}
                onPress={() => void handleFollowProfile()}
                style={[styles.editButton, isFollowingProfile && styles.followingProfileButton]}>
                <Text style={[styles.editText, isFollowingProfile && styles.followingEditText]}>
                  {isFollowBusy ? 'Please wait...' : isFollowingProfile ? 'Following' : 'Follow'}
                </Text>
              </Pressable>
            )}
          </View>
          {profile.username ? (
            <Text style={styles.profileHandle}>@{profile.username}</Text>
          ) : isOwnProfile && isLoadingProfile ? (
            <Text style={styles.profileHandle}>Loading username...</Text>
          ) : null}
          {isOwnProfile && profile.email ? <Text style={styles.profileEmail}>{profile.email}</Text> : null}
          {isOwnProfile && profileLoadError ? (
            <Text accessibilityLiveRegion="polite" style={styles.profileLoadError}>
              {profileLoadError}
            </Text>
          ) : null}
          <Text style={styles.bio}>{profile.bio}</Text>

          <View style={styles.statsRow}>
            {visibleProfileStats.map((stat, index) => {
              const statStyle = [styles.stat, index < 2 && styles.statDivider];
              const statContent = (
                <>
                  <Text style={styles.statValue}>{stat.value}</Text>
                  <Text style={styles.statLabel}>{stat.label}</Text>
                </>
              );

              return stat.connectionType ? (
                <Pressable
                  accessibilityLabel={`Show ${stat.label.toLowerCase()}`}
                  accessibilityRole="button"
                  key={stat.label}
                  onPress={() => void openConnections(stat.connectionType)}
                  style={statStyle}>
                  {statContent}
                </Pressable>
              ) : (
                <View key={stat.label} style={statStyle}>
                  {statContent}
                </View>
              );
            })}
          </View>

          <View style={styles.mediaTabs}>
            {visibleMediaTabs.map((tab) => {
              const selected = activeMediaTab === tab.name;
              return (
                <Pressable
                  accessibilityLabel={tab.name}
                  accessibilityRole="button"
                  key={tab.name}
                  onPress={() => setSelectedMediaTab(tab.name)}
                  style={styles.mediaTab}>
                  <SymbolView
                    name={tab.icon}
                    size={19}
                    tintColor={selected ? colors.white : colors.muted}
                  />
                  {selected && <View style={styles.selectedTabIndicator} />}
                </Pressable>
              );
            })}
          </View>

          {postsLoadError ? (
            <Text accessibilityLiveRegion="polite" style={styles.postsLoadError}>
              {postsLoadError}
            </Text>
          ) : null}
          {visibleMedia.length === 0 ? (
            <Text style={styles.emptyPosts}>
              {activeMediaTab === 'Saved'
                ? isLoadingSavedPosts ? 'Loading saved posts...' : 'No saved posts yet.'
                : isLoadingProfile ? 'Loading posts...' : 'No posts yet.'}
            </Text>
          ) : (
            <View style={styles.gallery}>
              {Array.from({ length: Math.ceil(visibleMedia.length / 3) }, (_, rowIndex) => (
                <View key={`gallery-row-${rowIndex}`} style={styles.galleryRow}>
                  {visibleMedia.slice(rowIndex * 3, rowIndex * 3 + 3).map((media) => (
                    <Animated.View
                      entering={FadeInDown
                        .delay(Math.min(rowIndex * 24, 120))
                        .duration(220)
                        .easing(Easing.out(Easing.cubic))}
                      key={media.id}
                      style={styles.mediaCard}>
                      <Pressable
                        accessibilityLabel={`Open post by ${media.author}`}
                        accessibilityRole="button"
                        onPress={() => setSelectedPostId(media.id)}
                        style={styles.mediaPressable}>
                        {media.image || media.videoUrl ? (
                          <PostGridThumbnail imageUri={media.image} videoUri={media.videoUrl} />
                        ) : (
                          <View style={[styles.mediaImage, styles.textPostTile]}>
                            <Text numberOfLines={5} style={styles.textPostTileText}>{media.caption || 'Post'}</Text>
                          </View>
                        )}
                        {media.video && (
                          <View style={styles.playButton}>
                            <SymbolView
                              name={{ ios: 'play.fill', android: 'play_arrow', web: 'play_arrow' }}
                              size={15}
                              tintColor={colors.white}
                            />
                          </View>
                        )}
                      </Pressable>
                    </Animated.View>
                  ))}
                  {Array.from(
                    { length: 3 - visibleMedia.slice(rowIndex * 3, rowIndex * 3 + 3).length },
                    (_, spacerIndex) => (
                      <View key={`gallery-spacer-${rowIndex}-${spacerIndex}`} style={styles.gallerySpacer} />
                    ),
                  )}
                </View>
              ))}
            </View>
          )}
        </View>
      </ScrollView>

      {notice ? (
        <Animated.View
          accessibilityLiveRegion="polite"
          entering={FadeInDown.duration(220)}
          style={styles.notice}>
          <Text style={styles.noticeText}>{notice}</Text>
        </Animated.View>
      ) : null}
      <Modal
        animationType="slide"
        onRequestClose={closeProfileEditor}
        transparent
        visible={isEditingProfile}>
        <View style={styles.editModalRoot}>
          <Pressable
            accessibilityLabel="Close profile editor"
            onPress={closeProfileEditor}
            style={styles.editBackdrop}
          />
          <KeyboardAvoidingView
            behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
            style={styles.editKeyboardAvoiding}>
            <View style={[styles.editSheet, { paddingBottom: Math.max(20, insets.bottom + 12) }]}>
              <View style={styles.editHeader}>
                <View>
                  <Text style={styles.editTitle}>Edit profile</Text>
                  <Text style={styles.editSubtitle}>Make your profile your own</Text>
                </View>
                <Pressable
                  accessibilityLabel="Close"
                  accessibilityRole="button"
                  onPress={closeProfileEditor}
                  style={styles.editCloseButton}>
                  <SymbolView
                    name={{ ios: 'xmark', android: 'close', web: 'close' }}
                    size={17}
                    tintColor={colors.white}
                  />
                </Pressable>
              </View>
              <ScrollView
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator={false}>
                <View style={styles.photoEditRow}>
                  <ExpoImage
                    source={{ uri: profileDraft.avatar }}
                    style={styles.editAvatar}
                    contentFit="cover"
                    cachePolicy="memory-disk"
                  />
                  <View style={styles.photoEditCopy}>
                    <Text style={styles.fieldLabel}>Profile photo</Text>
                    <Text style={styles.fieldHint}>Choose a clear image of yourself</Text>
                  </View>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => void chooseProfilePhoto()}
                    style={styles.changePhotoButton}>
                    <Text style={styles.changePhotoText}>Change</Text>
                  </Pressable>
                </View>

                <Text style={styles.fieldLabel}>Name</Text>
                <TextInput
                  autoCapitalize="words"
                  maxLength={50}
                  onChangeText={(value) => updateProfileDraft('name', value)}
                  placeholder="Your name"
                  placeholderTextColor="#777777"
                  style={styles.profileInput}
                  value={profileDraft.name}
                />

                <View style={styles.bioLabelRow}>
                  <Text style={styles.fieldLabel}>Bio</Text>
                  <Text style={styles.bioCounter}>{profileDraft.bio.length}/150</Text>
                </View>
                <TextInput
                  maxLength={150}
                  multiline
                  onChangeText={(value) => updateProfileDraft('bio', value)}
                  placeholder="Tell people a little about yourself"
                  placeholderTextColor="#777777"
                  style={[styles.profileInput, styles.bioInput]}
                  textAlignVertical="top"
                  value={profileDraft.bio}
                />

                {profileEditError ? (
                  <Text accessibilityLiveRegion="polite" style={styles.profileEditError}>
                    {profileEditError}
                  </Text>
                ) : null}
                <View style={styles.editActions}>
                  <Pressable
                    accessibilityRole="button"
                    onPress={closeProfileEditor}
                    style={styles.cancelEditButton}>
                    <Text style={styles.cancelEditText}>Cancel</Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    disabled={isSavingProfile}
                    onPress={() => void saveProfile()}
                    style={[styles.saveProfileButton, isSavingProfile && styles.disabledAction]}>
                    <Text style={styles.saveProfileText}>{isSavingProfile ? 'Saving...' : 'Save changes'}</Text>
                  </Pressable>
                </View>
              </ScrollView>
            </View>
          </KeyboardAvoidingView>
        </View>
      </Modal>
      <PostViewer
        initialPostId={selectedPostId}
        onClose={() => setSelectedPostId(null)}
        posts={profilePosts}
        visible={selectedPostId !== null}
      />
      {activeConnections && (
        <View style={styles.connectionsOverlay}>
          <Animated.View
            entering={FadeIn.duration(180).easing(Easing.out(Easing.cubic))}
            exiting={FadeOut.duration(140).easing(Easing.in(Easing.cubic))}
            style={styles.connectionsBackdrop}>
            <Pressable
              accessibilityLabel="Close connections list"
              onPress={() => setActiveConnections(null)}
              style={styles.connectionsBackdropPressable}
            />
          </Animated.View>
          <Animated.View
            entering={SlideInDown.duration(280).easing(Easing.out(Easing.cubic))}
            exiting={SlideOutDown.duration(200).easing(Easing.in(Easing.cubic))}
            style={[
              styles.connectionsSheet,
              {
                maxHeight: Math.max(260, windowHeight - insets.top - insets.bottom - 100),
                paddingBottom: Math.max(12, insets.bottom),
              },
            ]}>
            <View style={styles.connectionsHeader}>
              <View>
                <Text style={styles.connectionsTitle}>
                  {activeConnections === 'followers' ? 'Followers' : 'Following'}
                </Text>
                <Text style={styles.connectionsSubtitle}>
                  {activeConnections === 'followers'
                    ? `${followCounts.followers} people`
                    : `${followCounts.following} people`}
                </Text>
              </View>
              <Pressable
                accessibilityLabel="Close"
                accessibilityRole="button"
                onPress={() => setActiveConnections(null)}
                style={styles.connectionsClose}>
                <SymbolView
                  name={{ ios: 'xmark', android: 'close', web: 'close' }}
                  size={17}
                  tintColor="#77849A"
                />
              </Pressable>
            </View>
            {connectionsLoading ? (
              <Text style={styles.connectionsMessage}>Loading {activeConnections}...</Text>
            ) : connectionsError ? (
              <Text style={styles.connectionsMessage}>{connectionsError}</Text>
            ) : (
              <FlatList
                data={connectionProfiles}
                keyExtractor={(person) => person.id}
                ListEmptyComponent={<Text style={styles.connectionsMessage}>No {activeConnections} yet.</Text>}
                renderItem={({ item: person }) => (
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => {
                      setActiveConnections(null);
                      router.push({ pathname: '/profile', params: { username: person.username } });
                    }}
                    style={styles.connectionRow}>
                    <ExpoImage
                      source={{ uri: person.avatar }}
                      style={styles.connectionAvatar}
                      contentFit="cover"
                      cachePolicy="memory-disk"
                    />
                    <View style={styles.connectionDetails}>
                      <Text style={styles.connectionName}>{person.name}</Text>
                      <Text style={styles.connectionHandle}>@{person.username}</Text>
                    </View>
                  </Pressable>
                )}
                showsVerticalScrollIndicator={false}
                style={styles.connectionsList}
              />
            )}
          </Animated.View>
        </View>
      )}
      {selectedPostId === null && <FeedBottomNav activeTab="Profile" onNotice={showNotice} />}
    </SafeAreaView>
  );
}

const styles = createThemeAwareStyles(StyleSheet.create({
  safeArea: {
    flex: 1,
    width: '100%',
    maxWidth: 560,
    alignSelf: 'center',
    backgroundColor: colors.background,
  },
  scrollContent: {
    paddingBottom: 112,
  },
  cover: {
    height: 204,
    overflow: 'hidden',
    borderBottomLeftRadius: 24,
    borderBottomRightRadius: 24,
    backgroundColor: colors.panel,
  },
  coverImage: {
    width: '100%',
    height: '100%',
  },
  coverTopRow: {
    position: 'absolute',
    top: 10,
    right: 16,
    left: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
  },
  profileBackButton: {
    position: 'absolute',
    left: 0,
  },
  settingsButton: {
    width: 35,
    height: 35,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.28)',
    borderRadius: 18,
    backgroundColor: 'rgba(20,20,20,0.42)',
  },
  messageProfileButton: {
    minHeight: 35,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.28)',
    borderRadius: 18,
    backgroundColor: 'rgba(20,20,20,0.52)',
  },
  messageProfileText: {
    color: colors.white,
    fontSize: 11,
    fontWeight: '600',
  },
  profileDetails: {
    alignItems: 'center',
    paddingHorizontal: 20,
  },
  avatarFrame: {
    width: 100,
    height: 100,
    marginTop: -50,
    borderWidth: 4,
    borderColor: colors.background,
    borderRadius: 51,
    backgroundColor: colors.panel,
    zIndex: 1,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 5 },
    shadowOpacity: 0.28,
    shadowRadius: 10,
    elevation: 5,
  },
  avatar: {
    width: '100%',
    height: '100%',
    borderRadius: 47,
  },
  addStoryButton: {
    position: 'absolute',
    right: -1,
    bottom: 1,
    width: 21,
    height: 21,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: colors.background,
    borderRadius: 11,
    backgroundColor: '#777777',
  },
  addStoryText: {
    marginTop: -2,
    color: colors.white,
    fontSize: 16,
    lineHeight: 18,
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 12,
  },
  name: {
    flexShrink: 1,
    color: colors.white,
    fontSize: 19,
    fontWeight: '700',
  },
  editButton: {
    minHeight: 34,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 15,
    borderRadius: 17,
    backgroundColor: colors.accent,
  },
  followingProfileButton: {
    borderWidth: 1,
    borderColor: '#3A3A3A',
    backgroundColor: '#222222',
  },
  editText: {
    color: '#2A1B0A',
    fontSize: 11,
    fontWeight: '700',
  },
  followingEditText: {
    color: '#F0F2F5',
  },
  profileHandle: {
    marginTop: 4,
    color: colors.muted,
    fontSize: 12,
  },
  profileEmail: {
    marginTop: 4,
    color: colors.muted,
    fontSize: 10,
  },
  profileLoadError: {
    marginTop: 8,
    color: '#FF8B8B',
    fontSize: 11,
    textAlign: 'center',
  },
  bio: {
    maxWidth: 360,
    marginTop: 9,
    color: '#B9B9B9',
    fontSize: 11,
    lineHeight: 17,
    textAlign: 'center',
  },
  statsRow: {
    width: '100%',
    flexDirection: 'row',
    marginTop: 20,
    marginBottom: 18,
    paddingVertical: 14,
    borderWidth: 1,
    borderColor: '#262626',
    borderRadius: 16,
    backgroundColor: colors.panel,
  },
  stat: {
    flex: 1,
    alignItems: 'center',
  },
  statDivider: {
    borderRightWidth: 1,
    borderRightColor: '#292929',
  },
  statValue: {
    color: colors.white,
    fontSize: 16,
    fontWeight: '700',
  },
  statLabel: {
    marginTop: 4,
    color: colors.muted,
    fontSize: 10,
  },
  mediaTabs: {
    width: '100%',
    height: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    borderBottomWidth: 1,
    borderBottomColor: '#2A2A2A',
  },
  mediaTab: {
    height: '100%',
    minWidth: 38,
    alignItems: 'center',
    justifyContent: 'center',
  },
  selectedTabIndicator: {
    position: 'absolute',
    right: 0,
    bottom: -1,
    left: 0,
    height: 3,
    borderRadius: 2,
    backgroundColor: colors.accent,
  },
  gallery: {
    width: '100%',
    gap: 8,
    paddingTop: 12,
  },
  galleryRow: {
    flexDirection: 'row',
    gap: 8,
  },
  gallerySpacer: {
    flex: 1,
  },
  emptyPosts: {
    paddingVertical: 28,
    color: colors.muted,
    fontSize: 13,
    textAlign: 'center',
  },
  postsLoadError: {
    paddingTop: 12,
    color: '#D85B5B',
    fontSize: 12,
    textAlign: 'center',
  },
  mediaCard: {
    flex: 1,
    aspectRatio: 1,
    position: 'relative',
    overflow: 'hidden',
    borderRadius: 14,
    backgroundColor: colors.panel,
  },
  mediaPressable: {
    flex: 1,
  },
  mediaImage: {
    width: '100%',
    height: '100%',
  },
  textPostTile: {
    justifyContent: 'center',
    padding: 14,
    backgroundColor: '#25354A',
  },
  textPostTileText: {
    color: colors.white,
    fontSize: 13,
  },
  playButton: {
    position: 'absolute',
    top: '50%',
    left: '50%',
    width: 29,
    height: 29,
    marginTop: -14,
    marginLeft: -14,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.55)',
    borderRadius: 15,
    backgroundColor: 'rgba(30,30,30,0.38)',
  },
  notice: {
    position: 'absolute',
    right: 24,
    bottom: 89,
    left: 24,
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 20,
    backgroundColor: '#272727',
    zIndex: 5,
  },
  noticeText: {
    color: colors.white,
    fontSize: 12,
  },
  editModalRoot: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  settingsScreen: {
    flex: 1,
    width: '100%',
    backgroundColor: '#151515',
  },
  settingsSheet: {
    flex: 1,
    width: '100%',
    paddingHorizontal: 20,
    paddingTop: 10,
    backgroundColor: '#151515',
  },
  settingsHeader: {
    minHeight: 62,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottomWidth: 1,
    borderBottomColor: '#2A2A2A',
  },
  settingsTitle: {
    color: colors.white,
    fontSize: 18,
    fontWeight: '700',
  },
  settingsList: {
    paddingTop: 8,
    paddingBottom: 8,
  },
  settingsSectionTitle: {
    marginTop: 16,
    marginBottom: 8,
    color: colors.accent,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.6,
    textTransform: 'uppercase',
  },
  settingsGroup: {
    overflow: 'hidden',
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: '#292929',
    borderRadius: 14,
    backgroundColor: '#1C1C1C',
  },
  settingsRow: {
    minHeight: 52,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#2A2A2A',
  },
  settingsRowLast: {
    borderBottomWidth: 0,
  },
  settingsRowCopy: {
    flex: 1,
    justifyContent: 'center',
    paddingVertical: 10,
  },
  settingsRowTitle: {
    color: colors.white,
    fontSize: 13,
    fontWeight: '500',
  },
  settingsRowDescription: {
    marginTop: 4,
    color: colors.muted,
    fontSize: 10,
    lineHeight: 14,
  },
  settingsActionRow: {
    minHeight: 51,
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  settingsValue: {
    color: colors.muted,
    fontSize: 11,
  },
  detailModalRoot: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  settingDetailSheet: {
    maxHeight: '80%',
    minHeight: 230,
    paddingHorizontal: 20,
    paddingTop: 10,
    paddingBottom: 28,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
  },
  settingDetailContent: {
    paddingTop: 20,
    paddingBottom: 12,
  },
  settingChoices: {
    gap: 10,
    paddingTop: 18,
  },
  settingChoice: {
    minHeight: 56,
    justifyContent: 'center',
    gap: 4,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderWidth: 1,
    borderRadius: 12,
  },
  settingDetailInput: {
    minHeight: 48,
    marginTop: 18,
    marginBottom: 14,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderRadius: 10,
  },
  mutedWordList: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 14,
  },
  mutedWordChip: {
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderWidth: 1,
    borderRadius: 18,
  },
  settingPrimaryButton: {
    minHeight: 46,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 18,
    borderRadius: 12,
    backgroundColor: colors.accent,
  },
  settingPrimaryButtonText: {
    color: '#171717',
    fontSize: 13,
    fontWeight: '700',
  },
  editBackdrop: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(0,0,0,0.68)',
  },
  editKeyboardAvoiding: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  editSheet: {
    maxHeight: '88%',
    paddingHorizontal: 20,
    paddingTop: 10,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    backgroundColor: '#151515',
  },
  editHeader: {
    minHeight: 62,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottomWidth: 1,
    borderBottomColor: '#2A2A2A',
  },
  editTitle: {
    color: colors.white,
    fontSize: 18,
    fontWeight: '700',
  },
  editSubtitle: {
    marginTop: 3,
    color: colors.muted,
    fontSize: 11,
  },
  editCloseButton: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 18,
    backgroundColor: '#292929',
  },
  photoEditRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginTop: 18,
    marginBottom: 22,
  },
  editAvatar: {
    width: 54,
    height: 54,
    borderRadius: 27,
    backgroundColor: colors.panel,
  },
  photoEditCopy: {
    flex: 1,
  },
  fieldLabel: {
    marginBottom: 8,
    color: '#E8E8E8',
    fontSize: 12,
    fontWeight: '600',
  },
  fieldHint: {
    marginTop: -4,
    color: colors.muted,
    fontSize: 10,
  },
  changePhotoButton: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
    backgroundColor: '#292929',
  },
  changePhotoText: {
    color: colors.accent,
    fontSize: 11,
    fontWeight: '600',
  },
  profileInput: {
    minHeight: 46,
    marginBottom: 18,
    paddingHorizontal: 13,
    paddingVertical: 11,
    borderWidth: 1,
    borderColor: '#363636',
    borderRadius: 12,
    backgroundColor: '#202020',
    color: colors.white,
    fontSize: 14,
  },
  usernameInputWrap: {
    minHeight: 46,
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 18,
    paddingHorizontal: 13,
    borderWidth: 1,
    borderColor: '#363636',
    borderRadius: 12,
    backgroundColor: '#202020',
  },
  usernamePrefix: {
    color: colors.accent,
    fontSize: 14,
    fontWeight: '600',
  },
  usernameInput: {
    flex: 1,
    minHeight: 44,
    paddingHorizontal: 5,
    color: colors.white,
    fontSize: 14,
  },
  bioLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  bioCounter: {
    marginBottom: 8,
    color: colors.muted,
    fontSize: 10,
  },
  bioInput: {
    minHeight: 92,
    marginBottom: 14,
  },
  profileEditError: {
    marginBottom: 12,
    color: '#FF8B8B',
    fontSize: 11,
  },
  editActions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 2,
  },
  cancelEditButton: {
    flex: 1,
    minHeight: 46,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#414141',
    borderRadius: 13,
    backgroundColor: '#222222',
  },
  cancelEditText: {
    color: colors.white,
    fontSize: 13,
    fontWeight: '600',
  },
  saveProfileButton: {
    flex: 1.3,
    minHeight: 46,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 13,
    backgroundColor: colors.accent,
  },
  disabledAction: {
    opacity: 0.6,
  },
  saveProfileText: {
    color: '#171717',
    fontSize: 13,
    fontWeight: '700',
  },
  connectionsOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 1,
  },
  connectionsBackdrop: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(12,18,30,0.46)',
  },
  connectionsBackdropPressable: {
    flex: 1,
  },
  connectionsSheet: {
    position: 'absolute',
    right: 0,
    bottom: 0,
    left: 0,
    height: '58%',
    overflow: 'hidden',
    paddingHorizontal: 20,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    backgroundColor: colors.white,
  },
  connectionsHeader: {
    minHeight: 66,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottomWidth: 1,
    borderBottomColor: '#EEF0F4',
  },
  connectionsTitle: {
    color: '#17243A',
    fontSize: 15,
    fontWeight: '700',
  },
  connectionsSubtitle: {
    marginTop: 3,
    color: '#8997AD',
    fontSize: 10,
  },
  connectionsClose: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  connectionsList: {
    flex: 1,
  },
  connectionsMessage: {
    paddingVertical: 24,
    color: '#8997AD',
    fontSize: 12,
    textAlign: 'center',
  },
  connectionRow: {
    minHeight: 64,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
  },
  connectionAvatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#EEF2F8',
  },
  connectionDetails: {
    flex: 1,
    gap: 3,
  },
  connectionName: {
    color: '#17243A',
    fontSize: 12,
    fontWeight: '700',
  },
  connectionHandle: {
    color: '#8997AD',
    fontSize: 10,
  },
}));
