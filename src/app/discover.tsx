import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'expo-router';
import {
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import { SymbolView } from 'expo-symbols';
import { SafeAreaView } from 'react-native-safe-area-context';
import { createThemeAwareStyles, useAppColorScheme } from '@/hooks/app-theme';
import { getCachedData, isCachedDataFresh, setCachedData } from '@/lib/data-cache';
import { fetchPublishedPosts, formatRelativePostTime, type PublishedPost } from '@/lib/posts';
import { fetchPostEngagement, type PostEngagementSummary } from '@/lib/post-engagement';

import { FeedBottomNav } from '@/components/feed-bottom-nav';
import { PostViewer, type PostViewerItem } from '@/components/post-viewer';
import { PostGridThumbnail } from '@/components/post-grid-thumbnail';
import { fetchFollowingIds, searchProfiles, toggleFollow as toggleProfileFollow } from '@/lib/profiles';
import { supabase } from '@/lib/supabase';

const colors = {
  background: '#F6F8FC',
  white: '#FFFFFF',
  ink: '#17243A',
  muted: '#77849A',
  blue: '#246BDE',
  paleBlue: '#EEF4FF',
  border: '#E5ECF5',
};

const tabs = ['For You', 'Posts', 'People', 'Places', 'Tags'] as const;
type DiscoverTab = (typeof tabs)[number];
const mediaFilters = ['All', 'Photos', 'Reels'] as const;
type MediaFilter = (typeof mediaFilters)[number];
const peopleFilters = ['Everyone'] as const;
type PeopleFilter = (typeof peopleFilters)[number];
const placeFilters = ['All', 'Photos', 'Reels'] as const;
type PlaceFilter = (typeof placeFilters)[number];
const sortModes = ['Trending', 'Recent'] as const;
type SortMode = (typeof sortModes)[number];
const discoverPageSize = 12;

type DiscoverPost = PostViewerItem & {
  type: 'Photo' | 'Reel' | 'Post';
  createdAt: string;
  rank: number;
  hasLocation: boolean;
  tags: string[];
};

type DiscoverPerson = {
  id: string;
  name: string;
  handle: string;
  avatar: string;
  bio: string;
  nearby: boolean;
  creator: boolean;
};

function mapDiscoverPost(post: PublishedPost, engagement?: PostEngagementSummary): DiscoverPost {
  const image = post.media.find((media) => media.mimeType.startsWith('image/'));
  const video = post.media.find((media) => media.mimeType.startsWith('video/'));
  const hashtags = [...post.body.matchAll(/#([\p{L}\p{N}_]+)/gu)].map((match) => match[1]);
  const uniqueTags = [...new Set(hashtags.map((tag) => tag.toLowerCase()))];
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
    tags: uniqueTags,
  };
}

function extractTrendingTags(posts: DiscoverPost[]) {
  const counts = new Map<string, number>();
  for (const post of posts) {
    for (const tag of post.tags) counts.set(tag, (counts.get(tag) ?? 0) + 1);
  }
  return [...counts.entries()]
    .map(([name, count]) => ({ name, count, icon: '#' }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
    .slice(0, 20);
}

export default function DiscoverScreen() {
  const colorScheme = useAppColorScheme();
  const router = useRouter();
  const [query, setQuery] = useState('');
  const [activeTab, setActiveTab] = useState<DiscoverTab>('For You');
  const [mediaFilter, setMediaFilter] = useState<MediaFilter>('All');
  const [peopleFilter, setPeopleFilter] = useState<PeopleFilter>('Everyone');
  const [placeFilter, setPlaceFilter] = useState<PlaceFilter>('All');
  const [sortMode, setSortMode] = useState<SortMode>('Trending');
  const searchTerm = query.trim().replace(/^#/, '').toLowerCase();
  const cachedDiscover = getCachedData<{ people: DiscoverPerson[]; followingIds: string[] }>('discover:people');
  const cachedPosts = getCachedData<DiscoverPost[]>('discover:posts');
  const [discoverPeople, setDiscoverPeople] = useState<DiscoverPerson[]>(cachedDiscover?.people ?? []);
  const [followedPeople, setFollowedPeople] = useState<string[]>(cachedDiscover?.followingIds ?? []);
  const [isLoadingPeople, setIsLoadingPeople] = useState(!cachedDiscover);
  const [peopleLoadError, setPeopleLoadError] = useState('');
  const [peopleReloadKey, setPeopleReloadKey] = useState(0);
  const [discoverPosts, setDiscoverPosts] = useState<DiscoverPost[]>(cachedPosts ?? []);
  const [isLoadingPosts, setIsLoadingPosts] = useState(!cachedPosts);
  const [isLoadingMorePosts, setIsLoadingMorePosts] = useState(false);
  const [hasMorePosts, setHasMorePosts] = useState((cachedPosts?.length ?? 0) >= discoverPageSize);
  const [postsLoadError, setPostsLoadError] = useState('');
  const [postReloadKey, setPostReloadKey] = useState(0);
  const [followingBusyId, setFollowingBusyId] = useState<string | null>(null);
  const [selectedPostId, setSelectedPostId] = useState<string | null>(null);
  const [notice, setNotice] = useState('');

  useEffect(() => {
    let active = true;
    let timeout: ReturnType<typeof setTimeout>;
    async function loadPeople() {
      if (!searchTerm && isCachedDataFresh('discover:people', 30_000)) {
        setIsLoadingPeople(false);
        return;
      }
      setIsLoadingPeople(true);
      setPeopleLoadError('');
      try {
        const profiles = await searchProfiles(searchTerm, 24);
        const { data: { user }, error: userError } = await supabase.auth.getUser();
        if (userError) throw userError;
        const followingIds = !searchTerm && user ? await fetchFollowingIds() : null;
        if (!active) return;
        const people = profiles
          .filter((person) => person.id !== user?.id)
          .map((person) => ({
            ...person,
            handle: `@${person.username}`,
            nearby: false,
            creator: false,
          }));
        setDiscoverPeople(people);
        if (followingIds) {
          setFollowedPeople(followingIds);
          setCachedData('discover:people', { people, followingIds });
        }
      } catch (error) {
        if (active) setPeopleLoadError(error instanceof Error ? error.message : 'Unable to load people.');
      } finally {
        if (active) setIsLoadingPeople(false);
      }
    }
    timeout = setTimeout(() => void loadPeople(), searchTerm ? 250 : 0);
    return () => {
      active = false;
      clearTimeout(timeout);
    };
  }, [peopleReloadKey, searchTerm]);

  useEffect(() => {
    let active = true;
    async function loadLatestPosts() {
      if (!cachedPosts) setIsLoadingPosts(true);
      setPostsLoadError('');
      try {
        const [posts, { data: { user }, error: userError }] = await Promise.all([
          fetchPublishedPosts(undefined, { limit: discoverPageSize }),
          supabase.auth.getUser(),
        ]);
        if (userError) throw userError;
        const summaries = user
          ? await fetchPostEngagement(posts.map((post) => post.id))
          : {};
        if (!active) return;
        const freshPosts = posts.map((post) => mapDiscoverPost(post, summaries[post.id]));
        const freshIds = new Set(freshPosts.map((post) => post.id));
        const mergedPosts = [...freshPosts, ...(cachedPosts ?? []).filter((post) => !freshIds.has(post.id))];
        setDiscoverPosts(mergedPosts);
        setCachedData('discover:posts', mergedPosts);
        setHasMorePosts(posts.length === discoverPageSize);
      } catch (error) {
        if (active) setPostsLoadError(error instanceof Error ? error.message : 'Unable to load posts.');
      } finally {
        if (active) setIsLoadingPosts(false);
      }
    }
    void loadLatestPosts();
    return () => {
      active = false;
    };
  }, [postReloadKey]);

  useEffect(() => {
    if (discoverPosts.length > 0) setCachedData('discover:posts', discoverPosts);
  }, [discoverPosts]);

  async function loadMorePosts() {
    const oldestPost = discoverPosts[discoverPosts.length - 1];
    if (!oldestPost || isLoadingMorePosts || !hasMorePosts) return;
    setIsLoadingMorePosts(true);
    setPostsLoadError('');
    try {
      const [posts, { data: { user }, error: userError }] = await Promise.all([
        fetchPublishedPosts(undefined, {
          limit: discoverPageSize,
          before: oldestPost.createdAt,
        }),
        supabase.auth.getUser(),
      ]);
      if (userError) throw userError;
      const summaries = user ? await fetchPostEngagement(posts.map((post) => post.id)) : {};
      const freshPosts = posts.map((post) => mapDiscoverPost(post, summaries[post.id]));
      const freshIds = new Set(freshPosts.map((post) => post.id));
      setDiscoverPosts((current) => {
        return [...current.filter((post) => !freshIds.has(post.id)), ...freshPosts];
      });
      setHasMorePosts(posts.length === discoverPageSize);
    } catch (error) {
      setPostsLoadError(error instanceof Error ? error.message : 'Unable to load more posts.');
    } finally {
      setIsLoadingMorePosts(false);
    }
  }

  const matchingPosts = useMemo(
    () =>
      discoverPosts
        .filter((post) =>
          `${post.author} ${post.handle} ${post.caption} ${post.tags.join(' ')} ${post.hasLocation ? 'location tagged' : ''}`
            .toLowerCase()
            .includes(searchTerm),
        )
        .filter((post) => {
          if (activeTab !== 'Posts' || mediaFilter === 'All') return true;
          return mediaFilter === 'Photos'
            ? post.type === 'Photo'
            : post.type === 'Reel';
        })
        .sort((a, b) =>
          sortMode === 'Trending'
            ? b.rank - a.rank || b.createdAt.localeCompare(a.createdAt)
            : b.createdAt.localeCompare(a.createdAt),
        ),
    [activeTab, discoverPosts, mediaFilter, searchTerm, sortMode],
  );
  const matchingPeople = discoverPeople.filter((person) => {
    const matchesText = `${person.name} ${person.handle} ${person.bio}`.toLowerCase().includes(searchTerm);
    const matchesFilter =
      peopleFilter === 'Everyone' ||
      (peopleFilter === 'Creators' && person.creator) ||
      (peopleFilter === 'Nearby' && person.nearby);
    return matchesText && matchesFilter;
  });
  const locationTaggedPosts = discoverPosts.filter((post) =>
    post.hasLocation &&
    `${post.author} ${post.handle} ${post.caption}`.toLowerCase().includes(searchTerm),
  );
  const matchingPlaces = locationTaggedPosts.filter((post) =>
    placeFilter === 'All' ||
      (placeFilter === 'Photos' && post.type === 'Photo') ||
      (placeFilter === 'Reels' && post.type === 'Reel'),
  );
  const matchingTags = extractTrendingTags(discoverPosts).filter((tag) =>
    tag.name.toLowerCase().includes(searchTerm),
  );

  function showNotice(message: string) {
    setNotice(message);
    setTimeout(() => setNotice(''), 2200);
  }

  function selectTag(tag: string) {
    setQuery(tag);
    setActiveTab('Posts');
  }

  function openLocationPost(postId: string) {
    setSelectedPostId(postId);
  }

  async function refreshPostEngagement(postId: string) {
    try {
      const { [postId]: summary } = await fetchPostEngagement([postId]);
      if (!summary) return;
      setDiscoverPosts((current) => {
        return current.map((post) =>
          post.id === postId
            ? {
                ...post,
                likes: String(summary.likeCount),
                comments: String(summary.commentCount),
                rank: summary.likeCount,
                liked: summary.likedByMe,
              }
            : post,
        );
      });
    } catch (error) {
      showNotice(error instanceof Error ? error.message : 'Could not refresh post activity.');
    }
  }

  async function toggleFollow(personId: string) {
    if (followingBusyId) return;
    const isFollowing = followedPeople.includes(personId);
    const person = discoverPeople.find((item) => item.id === personId);
    setFollowingBusyId(personId);
    try {
      await toggleProfileFollow(personId, isFollowing);
      const nextFollowingIds = isFollowing
        ? followedPeople.filter((id) => id !== personId)
        : [...followedPeople, personId];
      setFollowedPeople(nextFollowingIds);
      setCachedData('discover:people', { people: discoverPeople, followingIds: nextFollowingIds });
      if (person) showNotice(isFollowing ? `Unfollowed ${person.name}` : `Following ${person.name}`);
    } catch (error) {
      showNotice(error instanceof Error ? error.message : 'Could not update follow status.');
    } finally {
      setFollowingBusyId(null);
    }
  }

  function renderFilterChips<T extends string>(
    options: readonly T[],
    selected: T,
    onSelect: (value: T) => void,
  ) {
    return (
      <ScrollView
        contentContainerStyle={styles.filterList}
        horizontal
        showsHorizontalScrollIndicator={false}>
        {options.map((option) => (
          <Pressable
            accessibilityRole="button"
            key={option}
            onPress={() => onSelect(option)}
            style={[styles.filterChip, selected === option && styles.filterChipActive]}>
            <Text style={[styles.filterChipText, selected === option && styles.filterChipTextActive]}>
              {option}
            </Text>
          </Pressable>
        ))}
      </ScrollView>
    );
  }

  function renderPostGrid(posts: DiscoverPost[]) {
    if (posts.length === 0) {
      return (
        <EmptyState
          title={postsLoadError || (isLoadingPosts ? 'Loading posts...' : 'No posts found')}
        />
      );
    }
    const rows: DiscoverPost[][] = [];
    for (let index = 0; index < posts.length; index += 3) {
      rows.push(posts.slice(index, index + 3));
    }

    return (
      <View style={styles.postGrid}>
        {rows.map((row, rowIndex) => (
          <View key={`post-row-${rowIndex}`} style={styles.postGridRow}>
            {row.map((post, index) => (
              <Pressable
                accessibilityLabel={`Open ${post.type.toLowerCase()} by ${post.author}`}
                accessibilityRole="button"
                key={post.id}
                onPress={() => setSelectedPostId(post.id)}
                style={({ pressed }) => [
                  styles.postTile,
                  pressed && styles.tilePressed,
                ]}>
                {post.image || post.videoUrl ? (
                  <PostGridThumbnail imageUri={post.image} videoUri={post.videoUrl} />
                ) : (
                  <View style={[styles.postTileImage, styles.textPostTile]}>
                    <Text numberOfLines={5} style={styles.textPostPreview}>{post.caption}</Text>
                  </View>
                )}
                <View style={styles.postTileShade} />
                {post.type === 'Reel' && (
                  <View style={styles.reelBadge}>
                    <SymbolView
                      name={{ ios: 'play.fill', android: 'play_arrow', web: 'play_arrow' }}
                      size={11}
                      tintColor={colors.white}
                    />
                    <Text style={styles.reelBadgeText}>REEL</Text>
                  </View>
                )}
                <View style={styles.postTileFooter}>
                  <Text numberOfLines={1} style={styles.postTileAuthor}>
                    {post.author}
                  </Text>
                  <View style={styles.postTileLikes}>
                    <SymbolView
                      name={{ ios: 'heart.fill', android: 'favorite', web: 'favorite' }}
                      size={12}
                      tintColor={colors.white}
                    />
                    <Text style={styles.postTileLikesText}>{post.likes}</Text>
                  </View>
                </View>
              </Pressable>
            ))}
            {Array.from({ length: 3 - row.length }, (_, index) => (
              <View key={`post-spacer-${rowIndex}-${index}`} style={styles.postTileSpacer} />
            ))}
          </View>
        ))}
      </View>
    );
  }

  function renderPostPagination() {
    if (postsLoadError) {
      return (
        <Pressable
          accessibilityRole="button"
          onPress={() => setPostReloadKey((current) => current + 1)}
          style={styles.loadMoreButton}>
          <Text style={styles.loadMoreText}>Could not refresh posts. Tap to retry.</Text>
        </Pressable>
      );
    }
    if (!hasMorePosts) return null;
    return (
      <Pressable
        accessibilityRole="button"
        disabled={isLoadingMorePosts}
        onPress={() => void loadMorePosts()}
        style={styles.loadMoreButton}>
        <Text style={styles.loadMoreText}>{isLoadingMorePosts ? 'Loading...' : 'Load more posts'}</Text>
      </Pressable>
    );
  }

  function renderPeopleList(people: DiscoverPerson[]) {
    if (isLoadingPeople) return <EmptyState title="Loading people..." />;
    if (peopleLoadError) {
      return (
        <View>
          <EmptyState title={peopleLoadError} />
          <Pressable
            accessibilityRole="button"
            onPress={() => setPeopleReloadKey((current) => current + 1)}
            style={styles.loadMoreButton}>
            <Text style={styles.loadMoreText}>Try again</Text>
          </Pressable>
        </View>
      );
    }
    if (people.length === 0) return <EmptyState title="No people found" />;
    return (
      <View style={styles.resultsCard}>
        {people.map((person, index) => {
          const isFollowing = followedPeople.includes(person.id);
          return (
            <View
              key={person.id}
              style={[styles.personRow, index > 0 && styles.rowDivider]}>
              <Pressable
                accessibilityLabel={`View ${person.name}'s profile`}
                accessibilityRole="button"
                onPress={() => router.push({
                  pathname: '/profile',
                  params: {
                    username: person.handle,
                    name: person.name,
                    avatar: person.avatar,
                    bio: person.bio,
                  },
                })}
                style={styles.personIdentity}>
                <ExpoImage
                  source={{ uri: person.avatar }}
                  style={styles.personAvatar}
                  contentFit="cover"
                  cachePolicy="memory-disk"
                />
                <View style={styles.personCopy}>
                  <Text numberOfLines={1} style={styles.personName}>{person.name}</Text>
                  <Text numberOfLines={1} style={styles.personBio}>{person.bio}</Text>
                </View>
              </Pressable>
              <Pressable
                accessibilityLabel={isFollowing ? `Unfollow ${person.name}` : `Follow ${person.name}`}
                accessibilityRole="button"
                disabled={followingBusyId !== null}
                onPress={() => void toggleFollow(person.id)}
                style={[styles.followButton, isFollowing && styles.followingButton]}>
                <Text style={[styles.followButtonText, isFollowing && styles.followingButtonText]}>
                  {followingBusyId === person.id ? 'Please wait...' : isFollowing ? 'Following' : 'Follow'}
                </Text>
              </Pressable>
            </View>
          );
        })}
      </View>
    );
  }

  function renderPlaceList(places: DiscoverPost[]) {
    if (places.length === 0) {
      return <EmptyState title={isLoadingPosts ? 'Loading location-tagged posts...' : 'No location-tagged posts yet'} />;
    }
    return (
      <View style={styles.resultsCard}>
        {places.map((post, index) => (
          <Pressable
            accessibilityLabel={`Open location-tagged post by ${post.author}`}
            accessibilityRole="button"
            key={post.id}
            onPress={() => openLocationPost(post.id)}
            style={[styles.placeRow, index > 0 && styles.rowDivider]}>
            {post.image ? (
              <ExpoImage
                source={{ uri: post.image }}
                style={styles.placeRowImage}
                contentFit="cover"
                cachePolicy="memory-disk"
              />
            ) : (
              <View style={[styles.placeRowImage, styles.textPostTile]} />
            )}
            <View style={styles.placeRowCopy}>
              <Text style={styles.placeCategory}>LOCATION TAGGED</Text>
              <Text numberOfLines={1} style={styles.placeName}>{post.author}</Text>
              <Text numberOfLines={2} style={styles.placeDetail}>{post.caption || 'Shared a location'}</Text>
            </View>
            <SymbolView
              name={{ ios: 'chevron.right', android: 'chevron_right', web: 'chevron_right' }}
              size={16}
              tintColor={colors.muted}
            />
          </Pressable>
        ))}
      </View>
    );
  }

  function renderTagList() {
    if (matchingTags.length === 0) {
      return <EmptyState title={isLoadingPosts ? 'Loading hashtags...' : 'No hashtags found in posts'} />;
    }
    return (
      <View style={styles.resultsCard}>
        {matchingTags.map((tag, index) => (
          <Pressable
            accessibilityLabel={`Show posts for ${tag.name}`}
            accessibilityRole="button"
            key={tag.name}
            onPress={() => selectTag(tag.name)}
            style={[styles.tagRow, index > 0 && styles.rowDivider]}>
            <View style={styles.tagIcon}>
              <Text style={styles.tagEmoji}>{tag.icon}</Text>
            </View>
            <View style={styles.tagCopy}>
              <Text style={styles.tagName}>#{tag.name}</Text>
              <Text style={styles.tagCount}>{tag.count} {tag.count === 1 ? 'post' : 'posts'}</Text>
            </View>
            <SymbolView
              name={{ ios: 'arrow.up.right', android: 'trending_up', web: 'trending_up' }}
              size={17}
              tintColor={colors.blue}
            />
          </Pressable>
        ))}
      </View>
    );
  }

  const hasSearchResults =
    matchingPosts.length + matchingPeople.length + matchingPlaces.length + matchingTags.length > 0;

  return (
    <SafeAreaView edges={['top', 'bottom']} style={styles.safeArea}>
      <StatusBar barStyle={colorScheme === 'dark' ? 'light-content' : 'dark-content'} />
      <View style={styles.header}>
        <View style={styles.titleRow}>
          <Pressable
            accessibilityLabel="Back to feed"
            accessibilityRole="button"
            onPress={() => router.back()}
            style={styles.backButton}>
            <SymbolView
              name={{ ios: 'chevron.left', android: 'arrow_back', web: 'arrow_back' }}
              size={20}
              tintColor={colors.ink}
            />
          </Pressable>
          <View style={styles.titleCopy}>
            <Text style={styles.title}>Discover</Text>
            <Text style={styles.subtitle}>Find your next favorite thing</Text>
          </View>
        </View>

        <View style={styles.searchBox}>
          <SymbolView
            name={{ ios: 'magnifyingglass', android: 'search', web: 'search' }}
            size={19}
            tintColor={colors.muted}
          />
          <TextInput
            accessibilityLabel="Search people, posts, places, and tags"
            onChangeText={setQuery}
            onSubmitEditing={() => setActiveTab('Posts')}
            placeholder="Search people, posts, places..."
            placeholderTextColor="#97A2B3"
            returnKeyType="search"
            style={styles.searchInput}
            value={query}
          />
          {query.length > 0 && (
            <Pressable
              accessibilityLabel="Clear search"
              accessibilityRole="button"
              onPress={() => setQuery('')}
              style={styles.clearButton}>
              <SymbolView
                name={{ ios: 'xmark.circle.fill', android: 'cancel', web: 'cancel' }}
                size={17}
                tintColor="#9AA5B5"
              />
            </Pressable>
          )}
        </View>

        <ScrollView
          contentContainerStyle={styles.tabList}
          horizontal
          showsHorizontalScrollIndicator={false}>
          {tabs.map((tab) => (
            <Pressable
              accessibilityRole="button"
              key={tab}
              onPress={() => setActiveTab(tab)}
              style={[styles.tab, activeTab === tab && styles.tabActive]}>
              <Text style={[styles.tabText, activeTab === tab && styles.tabTextActive]}>
                {tab}
              </Text>
            </Pressable>
          ))}
        </ScrollView>
      </View>

      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}>
        {activeTab === 'For You' && !searchTerm && (
          <>
            <SectionHeading title="Trending searches" detail="POPULAR THIS WEEK" />
            <View style={styles.trendingChips}>
              {matchingTags.slice(0, 4).map((tag) => (
                <Pressable
                  accessibilityRole="button"
                  key={tag.name}
                  onPress={() => selectTag(tag.name)}
                  style={styles.trendingChip}>
                  <Text style={styles.trendingEmoji}>{tag.icon}</Text>
                  <Text style={styles.trendingTagText}>#{tag.name}</Text>
                </Pressable>
              ))}
            </View>

            <SectionHeading title="Location-tagged posts" detail="FROM THE COMMUNITY" />
            {locationTaggedPosts.length === 0 ? (
              <EmptyState title={isLoadingPosts ? 'Loading location-tagged posts...' : 'No location-tagged posts yet'} />
            ) : (
              <ScrollView
                contentContainerStyle={styles.featuredPlaces}
                horizontal
                showsHorizontalScrollIndicator={false}>
              {locationTaggedPosts.slice(0, 4).map((post) => (
                <Pressable
                  accessibilityLabel={`Explore location-tagged post by ${post.author}`}
                  accessibilityRole="button"
                  key={post.id}
                  onPress={() => openLocationPost(post.id)}
                  style={styles.featuredPlace}>
                  {post.image ? (
                    <ExpoImage
                      source={{ uri: post.image }}
                      style={styles.featuredPlaceImage}
                      contentFit="cover"
                      cachePolicy="memory-disk"
                      transition={180}
                    />
                  ) : <View style={[styles.featuredPlaceImage, styles.textPostTile]} />}
                  <View style={styles.featuredPlaceShade} />
                  <View style={styles.featuredPlaceTop}>
                    <Text style={styles.featuredPlaceCategory}>LOCATION TAGGED</Text>
                    <SymbolView
                      name={{ ios: 'arrow.up.right', android: 'trending_up', web: 'trending_up' }}
                      size={15}
                      tintColor={colors.white}
                    />
                  </View>
                  <View style={styles.featuredPlaceText}>
                    <Text style={styles.featuredPlaceName}>{post.author}</Text>
                    <Text numberOfLines={1} style={styles.featuredPlaceDetail}>{post.caption || 'Shared a location'}</Text>
                  </View>
                </Pressable>
              ))}
              </ScrollView>
            )}

            <SectionHeading title="Made for you" detail="PHOTOS & REELS" />
            {renderPostGrid(matchingPosts)}
            {renderPostPagination()}
          </>
        )}

        {activeTab === 'For You' && !!searchTerm && (
          <>
            {!hasSearchResults ? (
              <EmptyState title={`No results for “${query.trim()}”`} />
            ) : (
              <>
                {matchingTags.length > 0 && (
                  <>
                    <SectionHeading title="Trending tags" />
                    {renderTagList()}
                  </>
                )}
                {matchingPeople.length > 0 && (
                  <>
                    <SectionHeading title="People" />
                    {renderPeopleList(matchingPeople.slice(0, 3))}
                  </>
                )}
                {matchingPlaces.length > 0 && (
                  <>
                    <SectionHeading title="Places" />
                    {renderPlaceList(matchingPlaces.slice(0, 2))}
                  </>
                )}
                {matchingPosts.length > 0 && (
                  <>
                    <SectionHeading title="Posts" />
                    {renderPostGrid(matchingPosts)}
                  </>
                )}
              </>
            )}
          </>
        )}

        {activeTab === 'Posts' && (
          <>
            <View style={styles.resultHeadingRow}>
              <SectionHeading title={searchTerm ? 'Posts' : 'Popular posts'} detail="DISCOVER" />
              <Pressable
                accessibilityLabel={`Sort posts by ${sortMode === 'Trending' ? 'recent' : 'trending'}`}
                accessibilityRole="button"
                onPress={() => setSortMode((current) => current === 'Trending' ? 'Recent' : 'Trending')}
                style={styles.sortButton}>
                <SymbolView
                  name={{ ios: 'arrow.up.arrow.down', android: 'sort', web: 'sort' }}
                  size={14}
                  tintColor={colors.blue}
                />
                <Text style={styles.sortButtonText}>{sortMode}</Text>
              </Pressable>
            </View>
            {renderFilterChips(mediaFilters, mediaFilter, setMediaFilter)}
            {renderPostGrid(matchingPosts)}
            {renderPostPagination()}
          </>
        )}

        {activeTab === 'People' && (
          <>
            <SectionHeading title="People to follow" detail="GROW YOUR CIRCLE" />
            {renderFilterChips(peopleFilters, peopleFilter, setPeopleFilter)}
            {renderPeopleList(matchingPeople)}
          </>
        )}

        {activeTab === 'Places' && (
          <>
            <SectionHeading title="Location-tagged posts" detail="SHARED BY THE COMMUNITY" />
            {renderFilterChips(placeFilters, placeFilter, setPlaceFilter)}
            {renderPlaceList(matchingPlaces)}
            {renderPostPagination()}
          </>
        )}

        {activeTab === 'Tags' && (
          <>
            <SectionHeading title="Trending hashtags" detail="JOIN THE CONVERSATION" />
            {renderTagList()}
            {renderPostPagination()}
          </>
        )}
      </ScrollView>

      <PostViewer
        initialPostId={selectedPostId}
        onClose={() => setSelectedPostId(null)}
        onEngagementChanged={(postId) => void refreshPostEngagement(postId)}
        posts={discoverPosts}
        visible={selectedPostId !== null}
      />
      {notice ? (
        <View accessibilityLiveRegion="polite" style={styles.notice}>
          <Text style={styles.noticeText}>{notice}</Text>
        </View>
      ) : null}
      {selectedPostId === null && (
        <FeedBottomNav activeTab="Home" onNotice={showNotice} />
      )}
    </SafeAreaView>
  );
}

function SectionHeading({ title, detail }: { title: string; detail?: string }) {
  return (
    <View style={styles.sectionHeading}>
      <Text style={styles.sectionTitle}>{title}</Text>
      {detail && <Text style={styles.sectionDetail}>{detail}</Text>}
    </View>
  );
}

function EmptyState({ title }: { title: string }) {
  return (
    <View style={styles.emptyState}>
      <View style={styles.emptyIcon}>
        <SymbolView
          name={{ ios: 'magnifyingglass', android: 'search', web: 'search' }}
          size={21}
          tintColor={colors.blue}
        />
      </View>
      <Text style={styles.emptyTitle}>{title}</Text>
      <Text style={styles.emptySubtitle}>Try another search or category.</Text>
    </View>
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
  header: {
    paddingHorizontal: 20,
    paddingTop: 8,
    backgroundColor: colors.background,
  },
  titleRow: {
    minHeight: 55,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  backButton: {
    width: 38,
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 19,
    backgroundColor: colors.white,
  },
  titleCopy: {
    flex: 1,
  },
  title: {
    color: colors.ink,
    fontSize: 24,
    fontWeight: '800',
    letterSpacing: -0.5,
  },
  subtitle: {
    marginTop: 2,
    color: colors.muted,
    fontSize: 11,
  },
  searchBox: {
    height: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 12,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 15,
    backgroundColor: colors.white,
  },
  searchInput: {
    flex: 1,
    minWidth: 0,
    height: 46,
    paddingVertical: 0,
    color: colors.ink,
    fontSize: 12,
  },
  clearButton: {
    width: 28,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabList: {
    gap: 8,
    paddingTop: 15,
    paddingBottom: 12,
  },
  tab: {
    minHeight: 34,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 18,
    backgroundColor: colors.white,
  },
  tabActive: {
    borderColor: colors.blue,
    backgroundColor: colors.blue,
  },
  tabText: {
    color: colors.muted,
    fontSize: 10,
    fontWeight: '700',
  },
  tabTextActive: {
    color: colors.white,
  },
  content: {
    paddingHorizontal: 20,
    paddingTop: 9,
    paddingBottom: 110,
  },
  sectionHeading: {
    minHeight: 28,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 13,
    marginBottom: 10,
  },
  sectionTitle: {
    color: colors.ink,
    fontSize: 15,
    fontWeight: '800',
    letterSpacing: -0.2,
  },
  sectionDetail: {
    color: colors.muted,
    fontSize: 8,
    fontWeight: '800',
    letterSpacing: 0.8,
  },
  trendingChips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  trendingChip: {
    minHeight: 34,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 17,
    backgroundColor: colors.white,
  },
  trendingEmoji: {
    fontSize: 12,
  },
  trendingTagText: {
    color: colors.ink,
    fontSize: 10,
    fontWeight: '600',
  },
  featuredPlaces: {
    gap: 11,
    paddingRight: 20,
  },
  featuredPlace: {
    width: 232,
    height: 156,
    position: 'relative',
    overflow: 'hidden',
    borderRadius: 17,
    backgroundColor: '#DDE4EE',
  },
  featuredPlaceImage: {
    width: '100%',
    height: '100%',
  },
  textPostTile: {
    backgroundColor: '#B9C9DE',
  },
  textPostPreview: {
    flex: 1,
    padding: 18,
    color: colors.ink,
    fontSize: 13,
    fontWeight: '700',
  },
  featuredPlaceShade: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(10, 22, 38, 0.28)',
  },
  featuredPlaceTop: {
    position: 'absolute',
    top: 11,
    right: 12,
    left: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  featuredPlaceCategory: {
    overflow: 'hidden',
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 10,
    color: colors.white,
    fontSize: 8,
    fontWeight: '800',
    letterSpacing: 0.7,
    backgroundColor: 'rgba(17, 29, 47, 0.5)',
  },
  featuredPlaceText: {
    position: 'absolute',
    right: 12,
    bottom: 12,
    left: 12,
  },
  featuredPlaceName: {
    color: colors.white,
    fontSize: 16,
    fontWeight: '800',
  },
  featuredPlaceDetail: {
    marginTop: 4,
    color: 'rgba(255,255,255,0.84)',
    fontSize: 9,
  },
  resultHeadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sortButton: {
    height: 30,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 9,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 15,
    backgroundColor: colors.white,
  },
  sortButtonText: {
    color: colors.blue,
    fontSize: 9,
    fontWeight: '700',
  },
  filterList: {
    gap: 7,
    paddingBottom: 12,
  },
  filterChip: {
    minHeight: 30,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
    borderRadius: 15,
    backgroundColor: '#E9EEF6',
  },
  filterChipActive: {
    backgroundColor: '#DCE9FF',
  },
  filterChipText: {
    color: colors.muted,
    fontSize: 9,
    fontWeight: '700',
  },
  filterChipTextActive: {
    color: colors.blue,
  },
  postGrid: {
    gap: 9,
  },
  postGridRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 9,
  },
  postTile: {
    flex: 1,
    aspectRatio: 1,
    position: 'relative',
    overflow: 'hidden',
    borderRadius: 15,
    backgroundColor: '#DDE4EE',
  },
  postTileImage: {
    width: '100%',
    height: '100%',
  },
  loadMoreButton: {
    minHeight: 42,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 12,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 14,
    backgroundColor: colors.white,
  },
  loadMoreText: {
    color: colors.blue,
    fontSize: 11,
    fontWeight: '700',
  },
  postTileShade: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(10, 20, 34, 0.12)',
  },
  postTileSpacer: {
    flex: 1,
  },
  reelBadge: {
    position: 'absolute',
    top: 9,
    right: 9,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 7,
    paddingVertical: 5,
    borderRadius: 10,
    backgroundColor: 'rgba(17, 29, 47, 0.58)',
  },
  reelBadgeText: {
    color: colors.white,
    fontSize: 7,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  postTileFooter: {
    position: 'absolute',
    right: 10,
    bottom: 10,
    left: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
  postTileAuthor: {
    flex: 1,
    color: colors.white,
    fontSize: 9,
    fontWeight: '700',
    textShadowColor: 'rgba(0,0,0,0.7)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 4,
  },
  postTileLikes: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  postTileLikesText: {
    color: colors.white,
    fontSize: 8,
    fontWeight: '700',
  },
  tilePressed: {
    opacity: 0.9,
  },
  resultsCard: {
    overflow: 'hidden',
    paddingHorizontal: 13,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 16,
    backgroundColor: colors.white,
  },
  personRow: {
    minHeight: 76,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  rowDivider: {
    borderTopWidth: 1,
    borderTopColor: '#EEF1F6',
  },
  personIdentity: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  personAvatar: {
    width: 46,
    height: 46,
    borderRadius: 23,
  },
  personCopy: {
    flex: 1,
    minWidth: 0,
  },
  personName: {
    color: colors.ink,
    fontSize: 11,
    fontWeight: '800',
  },
  personBio: {
    marginTop: 4,
    color: colors.muted,
    fontSize: 9,
  },
  followButton: {
    minWidth: 68,
    height: 30,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 10,
    borderRadius: 15,
    backgroundColor: colors.blue,
  },
  followingButton: {
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
  },
  followButtonText: {
    color: colors.white,
    fontSize: 9,
    fontWeight: '700',
  },
  followingButtonText: {
    color: colors.ink,
  },
  placeRow: {
    minHeight: 84,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
  },
  placeRowImage: {
    width: 62,
    height: 62,
    borderRadius: 12,
    backgroundColor: '#DDE4EE',
  },
  placeRowCopy: {
    flex: 1,
  },
  placeCategory: {
    color: colors.blue,
    fontSize: 7,
    fontWeight: '800',
    letterSpacing: 0.8,
  },
  placeName: {
    marginTop: 3,
    color: colors.ink,
    fontSize: 11,
    fontWeight: '800',
  },
  placeDetail: {
    marginTop: 4,
    color: colors.muted,
    fontSize: 8,
  },
  tagRow: {
    minHeight: 68,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
  },
  tagIcon: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 12,
    backgroundColor: colors.paleBlue,
  },
  tagEmoji: {
    fontSize: 17,
  },
  tagCopy: {
    flex: 1,
  },
  tagName: {
    color: colors.ink,
    fontSize: 11,
    fontWeight: '800',
  },
  tagCount: {
    marginTop: 4,
    color: colors.muted,
    fontSize: 9,
  },
  emptyState: {
    minHeight: 230,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 30,
  },
  emptyIcon: {
    width: 48,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 24,
    backgroundColor: colors.paleBlue,
  },
  emptyTitle: {
    marginTop: 13,
    color: colors.ink,
    fontSize: 14,
    fontWeight: '800',
  },
  emptySubtitle: {
    marginTop: 5,
    color: colors.muted,
    fontSize: 10,
  },
  notice: {
    position: 'absolute',
    bottom: 86,
    alignSelf: 'center',
    paddingHorizontal: 15,
    paddingVertical: 10,
    borderRadius: 18,
    backgroundColor: '#26354D',
  },
  noticeText: {
    color: colors.white,
    fontSize: 11,
  },
}));
