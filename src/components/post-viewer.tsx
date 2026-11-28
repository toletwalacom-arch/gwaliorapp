import { useEffect, useState } from 'react';
import { useRouter } from 'expo-router';
import {
  FlatList,
  Modal,
  Pressable,
  StatusBar,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import { PostVideo } from '@/components/post-video';
import { PostEngagementSheet } from '@/components/post-engagement-sheet';
import { SymbolView } from 'expo-symbols';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { createThemeAwareStyles, useAppColorScheme } from '@/hooks/app-theme';
import {
  fetchSavedPostIds,
  fetchPostEngagement,
  setPostSaved,
  setPostLiked,
  type PostEngagementSummary,
} from '@/lib/post-engagement';
import { getCachedData, isCachedDataFresh, setCachedData } from '@/lib/data-cache';

export type PostViewerItem = {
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
};

type PostViewerProps = {
  posts: PostViewerItem[];
  initialPostId: string | null;
  visible: boolean;
  onClose: () => void;
  onEngagementChanged?: (postId: string) => void;
};

const colors = {
  background: '#080808',
  white: '#FFFFFF',
  ink: '#17243A',
  muted: '#77849A',
  pale: '#F6F8FC',
  accent: '#246BDE',
};

export function PostViewer({
  posts,
  initialPostId,
  visible,
  onClose,
  onEngagementChanged,
}: PostViewerProps) {
  const router = useRouter();
  const colorScheme = useAppColorScheme();
  const themeColors = colorScheme === 'dark'
    ? { white: '#FFFFFF', muted: '#A6A6A6' }
    : { white: '#FFFFFF', muted: '#77849A' };
  const insets = useSafeAreaInsets();
  const [viewportHeight, setViewportHeight] = useState(0);
  const [activeSheet, setActiveSheet] = useState<'comments' | 'likes' | null>(null);
  const [savedPostIds, setSavedPostIds] = useState<string[]>(
    () => getCachedData<string[]>('saved-post-ids') ?? [],
  );
  const [pendingSavePostIds, setPendingSavePostIds] = useState<string[]>([]);
  const [engagementByPost, setEngagementByPost] = useState<Record<string, PostEngagementSummary>>({});
  const [notice, setNotice] = useState('');
  const [pendingLikeIds, setPendingLikeIds] = useState<string[]>([]);
  const [activePostId, setActivePostId] = useState(initialPostId);
  const initialIndex = Math.max(0, posts.findIndex((post) => post.id === initialPostId));
  const activePostPersisted = posts.find((post) => post.id === activePostId)?.persisted ?? false;

  useEffect(() => {
    if (visible) setActivePostId(initialPostId);
  }, [initialPostId, visible]);

  useEffect(() => {
    if (!visible) return;
    const cachedSavedPostIds = getCachedData<string[]>('saved-post-ids');
    if (cachedSavedPostIds) setSavedPostIds(cachedSavedPostIds);
    if (isCachedDataFresh('saved-post-ids', 30_000)) return;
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
  }, [visible]);

  useEffect(() => {
    if (!visible || !activePostId) return;
    const activePost = posts.find((post) => post.id === activePostId);
    if (!activePost?.persisted) return;

    let active = true;
    void fetchPostEngagement([activePostId])
      .then((loaded) => {
        if (!active) return;
        setEngagementByPost((current) => ({ ...current, ...loaded }));
      })
      .catch((error: unknown) => {
        if (active) setNotice(error instanceof Error ? error.message : 'Could not load post activity.');
      });
    return () => {
      active = false;
    };
  }, [activePostId, activePostPersisted, visible]);

  function showNotice(message: string) {
    setNotice(message);
    setTimeout(() => setNotice(''), 2200);
  }

  async function togglePostLike(postId: string) {
    const item = posts.find((post) => post.id === postId);
    if (!item?.persisted || pendingLikeIds.includes(postId)) {
      if (!item?.persisted) showNotice('Likes are available on published posts.');
      return;
    }

    const previous = engagementByPost[postId] ?? {
      likeCount: Number(item.likes) || 0,
      commentCount: Number(item.comments) || 0,
      likedByMe: item.liked ?? false,
    };
    const likedByMe = !previous.likedByMe;
    setEngagementByPost((current) => ({
      ...current,
      [postId]: {
        ...previous,
        likeCount: Math.max(0, previous.likeCount + (likedByMe ? 1 : -1)),
        likedByMe,
      },
    }));
    setPendingLikeIds((current) => [...current, postId]);
    try {
      await setPostLiked(postId, likedByMe);
      const loaded = await fetchPostEngagement([postId]);
      setEngagementByPost((current) => ({ ...current, ...loaded }));
      onEngagementChanged?.(postId);
    } catch (error) {
      setEngagementByPost((current) => ({ ...current, [postId]: previous }));
      showNotice(error instanceof Error ? error.message : 'Could not update your like.');
    } finally {
      setPendingLikeIds((current) => current.filter((id) => id !== postId));
    }
  }

  async function refreshActivePostEngagement() {
    if (!activePostId) return;
    try {
      const loaded = await fetchPostEngagement([activePostId]);
      setEngagementByPost((current) => ({ ...current, ...loaded }));
      onEngagementChanged?.(activePostId);
    } catch (error) {
      showNotice(error instanceof Error ? error.message : 'Could not refresh post activity.');
    }
  }

  async function toggleSaved(postId: string) {
    const item = posts.find((post) => post.id === postId);
    if (pendingSavePostIds.includes(postId)) return;
    if (!item?.persisted) {
      showNotice('Only published posts can be saved.');
      return;
    }
    if (item.allowBookmarks === false) {
      showNotice('The author does not allow this post to be saved.');
      return;
    }
    const wasSaved = savedPostIds.includes(postId);
    const nextSavedPostIds = wasSaved
      ? savedPostIds.filter((id) => id !== postId)
      : [postId, ...savedPostIds];
    setSavedPostIds(nextSavedPostIds);
    setCachedData('saved-post-ids', nextSavedPostIds);
    setPendingSavePostIds((current) => [...current, postId]);
    try {
      await setPostSaved(postId, !wasSaved);
    } catch (error) {
      setSavedPostIds(savedPostIds);
      setCachedData('saved-post-ids', savedPostIds);
      showNotice(error instanceof Error ? error.message : 'Could not update saved posts.');
    } finally {
      setPendingSavePostIds((current) => current.filter((id) => id !== postId));
    }
  }

  function closeViewer() {
    setActiveSheet(null);
    onClose();
  }

  function openAuthorProfile(handle: string) {
    const username = handle.replace(/^@+/, '');
    if (!username) return;
    closeViewer();
    router.push({ pathname: '/profile', params: { username } });
  }

  function handleRequestClose() {
    if (activeSheet) {
      setActiveSheet(null);
      return;
    }

    closeViewer();
  }

  return (
    <Modal
      animationType="fade"
      onRequestClose={handleRequestClose}
      statusBarTranslucent
      visible={visible}>
      {visible && (
        <View style={styles.modalRoot}>
          <StatusBar barStyle="light-content" />
          <View
            onLayout={({ nativeEvent }) => {
              const height = nativeEvent.layout.height;
              setViewportHeight((current) => (current === height ? current : height));
            }}
            style={styles.pager}>
            {viewportHeight > 0 && (
              <FlatList
                key={initialPostId}
                data={posts}
                decelerationRate="normal"
                getItemLayout={(_, index) => ({
                  length: viewportHeight,
                  offset: viewportHeight * index,
                  index,
                })}
                initialScrollIndex={initialIndex}
                initialNumToRender={2}
                keyExtractor={(post) => post.id}
                maxToRenderPerBatch={2}
                onMomentumScrollEnd={({ nativeEvent }) => {
                  const index = Math.round(nativeEvent.contentOffset.y / viewportHeight);
                  setActivePostId(posts[index]?.id ?? null);
                }}
                pagingEnabled
                removeClippedSubviews={false}
                renderItem={({ item }) => {
                  const isSaved = savedPostIds.includes(item.id);
                  const engagement = engagementByPost[item.id];
                  const isLiked = engagement?.likedByMe ?? item.liked ?? false;
                  const likeCount = engagement?.likeCount ?? item.likes;
                  const commentCount = engagement?.commentCount ?? item.comments;
                  return (
                    <View style={[styles.postPage, { height: viewportHeight }]}>
                      {item.videoUrl ? (
                        <PostVideo
                          active={activePostId === item.id}
                          muted={false}
                          posterUri={item.image !== item.videoUrl ? item.image : undefined}
                          uri={item.videoUrl}
                          style={StyleSheet.absoluteFill}
                        />
                      ) : item.image ? (
                        <ExpoImage
                          source={{ uri: item.image }}
                          style={styles.postImage}
                          contentFit="cover"
                          transition={180}
                        />
                      ) : (
                        <View style={[styles.postImage, styles.textPostBackground]} />
                      )}
                      <Svg
                        pointerEvents="none"
                        style={styles.shade}
                        viewBox="0 0 100 100"
                        preserveAspectRatio="none">
                        <Defs>
                          <LinearGradient
                            id={`post-viewer-top-${item.id}`}
                            x1="0"
                            y1="0"
                            x2="0"
                            y2="100"
                            gradientUnits="userSpaceOnUse">
                            <Stop offset="0" stopColor="#101A2B" stopOpacity="0.55" />
                            <Stop offset="0.5" stopColor="#101A2B" stopOpacity="0" />
                          </LinearGradient>
                          <LinearGradient
                            id={`post-viewer-bottom-${item.id}`}
                            x1="0"
                            y1="35"
                            x2="0"
                            y2="100"
                            gradientUnits="userSpaceOnUse">
                            <Stop offset="0" stopColor="#101A2B" stopOpacity="0" />
                            <Stop offset="1" stopColor="#101A2B" stopOpacity="0.8" />
                          </LinearGradient>
                        </Defs>
                        <Rect width="100" height="100" fill={`url(#post-viewer-top-${item.id})`} />
                        <Rect
                          width="100"
                          height="100"
                          fill={`url(#post-viewer-bottom-${item.id})`}
                        />
                      </Svg>

                      {notice ? (
                        <View
                          accessibilityLiveRegion="polite"
                          style={[styles.notice, { bottom: insets.bottom + 100 }]}>
                          <Text style={styles.noticeText}>{notice}</Text>
                        </View>
                      ) : null}

                      <Pressable
                        accessibilityLabel="Back"
                        accessibilityRole="button"
                        onPress={closeViewer}
                        style={[styles.backButton, { top: insets.top + 10 }]}>
                        <SymbolView
                          name={{ ios: 'chevron.left', android: 'arrow_back', web: 'arrow_back' }}
                          size={22}
                          tintColor={themeColors.white}
                        />
                      </Pressable>

                      <Pressable
                        accessibilityLabel={`View ${item.author}'s profile`}
                        accessibilityRole="button"
                        onPress={() => openAuthorProfile(item.handle)}
                        style={[styles.author, { top: insets.top + 10 }]}>
                        <ExpoImage
                          source={{ uri: item.avatar }}
                          style={styles.avatar}
                          contentFit="cover"
                        />
                        <View style={styles.authorText}>
                          <Text style={styles.authorName}>{item.author}</Text>
                          <Text style={styles.authorHandle}>
                            {item.handle} · {item.time}
                          </Text>
                        </View>
                        <SymbolView
                          name={{ ios: 'checkmark.seal.fill', android: 'verified', web: 'verified' }}
                          size={15}
                          tintColor="#74A9F5"
                        />
                      </Pressable>

                      <View style={[styles.actions, { bottom: insets.bottom + 110 }]}>
                        <View style={styles.action}>
                          <Pressable
                            accessibilityLabel={isLiked ? 'Unlike post' : 'Like post'}
                            accessibilityRole="button"
                            disabled={pendingLikeIds.includes(item.id)}
                            onPress={() => void togglePostLike(item.id)}>
                            <SymbolView
                              name={{
                                ios: isLiked ? 'heart.fill' : 'heart',
                                android: isLiked ? 'favorite' : 'favorite_border',
                                web: isLiked ? 'favorite' : 'favorite_border',
                              }}
                              size={28}
                              tintColor={isLiked ? '#FF4568' : themeColors.white}
                            />
                          </Pressable>
                          <Pressable
                            accessibilityLabel="Show people who liked this post"
                            accessibilityRole="button"
                            onPress={() =>
                              item.persisted
                                ? setActiveSheet('likes')
                                : showNotice('Likes are available on published posts.')
                            }>
                            <Text style={styles.actionCount}>{likeCount}</Text>
                          </Pressable>
                        </View>
                        <Pressable
                          accessibilityLabel="Show comments"
                          accessibilityRole="button"
                          onPress={() =>
                            item.persisted
                              ? setActiveSheet('comments')
                              : showNotice('Comments are available on published posts.')
                          }
                          style={styles.action}>
                          <SymbolView
                            name={{
                              ios: 'bubble.right',
                              android: 'chat_bubble_outline',
                              web: 'chat_bubble_outline',
                            }}
                            size={27}
                            tintColor={themeColors.white}
                          />
                          <Text style={styles.actionCount}>{commentCount}</Text>
                        </Pressable>
                        <Pressable
                          accessibilityLabel="Share post"
                          accessibilityRole="button"
                          onPress={() => showNotice('Sharing is coming soon')}
                          style={styles.action}>
                          <SymbolView
                            name={{ ios: 'paperplane', android: 'send', web: 'send' }}
                            size={26}
                            tintColor={themeColors.white}
                          />
                          <Text style={styles.actionCount}>{item.shares}</Text>
                        </Pressable>
                        <Pressable
                          accessibilityLabel={item.allowBookmarks === false
                            ? 'Saving not allowed'
                            : isSaved ? 'Unsave post' : 'Save post'}
                          accessibilityRole="button"
                          disabled={!item.persisted || item.allowBookmarks === false || pendingSavePostIds.includes(item.id)}
                          onPress={() => void toggleSaved(item.id)}
                          style={styles.action}>
                          <SymbolView
                            name={{
                              ios: isSaved ? 'bookmark.fill' : 'bookmark',
                              android: isSaved ? 'bookmark' : 'bookmark_border',
                              web: isSaved ? 'bookmark' : 'bookmark_border',
                            }}
                            size={25}
                            tintColor={isSaved ? '#F6A44B' : themeColors.white}
                          />
                          <Text style={styles.actionCount}>
                            {item.allowBookmarks === false ? 'Not allowed' : isSaved ? 'Saved' : 'Save'}
                          </Text>
                        </Pressable>
                      </View>

                      <View style={[styles.caption, { bottom: insets.bottom + 24 }]}>
                        <View style={styles.captionRule} />
                        <Text style={styles.captionText}>{item.caption}</Text>
                      </View>
                    </View>
                  );
                }}
                showsVerticalScrollIndicator={false}
                style={styles.list}
                windowSize={3}
              />
            )}
          </View>
          {activeSheet && activePostId ? (
            <PostEngagementSheet
              key={`${activePostId}-${activeSheet}`}
              mode={activeSheet}
              onChanged={() => void refreshActivePostEngagement()}
              onClose={() => setActiveSheet(null)}
              postId={activePostId}
              visible
            />
          ) : null}
        </View>
      )}
    </Modal>
  );
}

const styles = createThemeAwareStyles(StyleSheet.create({
  modalRoot: {
    flex: 1,
    backgroundColor: colors.background,
  },
  pager: {
    flex: 1,
    backgroundColor: colors.background,
  },
  list: {
    flex: 1,
  },
  postPage: {
    flex: 1,
    overflow: 'hidden',
    backgroundColor: colors.background,
  },
  postImage: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  textPostBackground: {
    backgroundColor: '#26364B',
  },
  shade: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  notice: {
    position: 'absolute',
    right: 24,
    left: 24,
    zIndex: 2,
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 20,
    backgroundColor: '#272727',
  },
  noticeText: {
    color: colors.white,
    fontSize: 12,
  },
  backButton: {
    position: 'absolute',
    left: 16,
    width: 42,
    height: 42,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 22,
    backgroundColor: 'rgba(20,32,49,0.48)',
  },
  author: {
    position: 'absolute',
    left: 68,
    maxWidth: '68%',
    minHeight: 52,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 28,
    backgroundColor: 'rgba(20,32,49,0.62)',
  },
  avatar: {
    width: 38,
    height: 38,
    marginRight: 9,
    borderRadius: 19,
  },
  authorText: {
    flexShrink: 1,
    marginRight: 6,
  },
  authorName: {
    color: colors.white,
    fontSize: 12,
    fontWeight: '700',
  },
  authorHandle: {
    marginTop: 3,
    color: '#FFFFFF',
    fontSize: 10,
  },
  actions: {
    position: 'absolute',
    right: 12,
    alignItems: 'center',
    gap: 18,
  },
  action: {
    minWidth: 42,
    alignItems: 'center',
  },
  actionCount: {
    marginTop: 3,
    color: colors.white,
    fontSize: 11,
    fontWeight: '600',
    textShadowColor: 'rgba(0,0,0,0.55)',
    textShadowRadius: 4,
  },
  caption: {
    position: 'absolute',
    right: 70,
    left: 18,
  },
  captionRule: {
    width: 32,
    height: 3,
    marginBottom: 8,
    borderRadius: 2,
    backgroundColor: colors.white,
  },
  captionText: {
    color: colors.white,
    fontSize: 14,
    fontWeight: '600',
    textShadowColor: 'rgba(0,0,0,0.6)',
    textShadowRadius: 5,
  },
  sheetBackdrop: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(12,18,30,0.46)',
    zIndex: 3,
  },
  sheetBackdropPressable: {
    flex: 1,
  },
  sheetKeyboard: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    justifyContent: 'flex-end',
    zIndex: 4,
  },
  sheet: {
    overflow: 'hidden',
    paddingHorizontal: 20,
    paddingBottom: 12,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    backgroundColor: colors.white,
  },
  sheetHeader: {
    minHeight: 59,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sheetTitleGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  sheetTitle: {
    color: colors.ink,
    fontSize: 14,
    fontWeight: '700',
  },
  sheetCount: {
    minWidth: 20,
    height: 20,
    overflow: 'hidden',
    borderRadius: 10,
    paddingHorizontal: 6,
    paddingTop: 3,
    color: colors.muted,
    backgroundColor: '#EEF2F8',
    fontSize: 10,
    fontWeight: '600',
    textAlign: 'center',
  },
  sheetClose: {
    width: 34,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetDivider: {
    height: 1,
    backgroundColor: '#EEF0F4',
  },
  commentInput: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 12,
    marginBottom: 8,
    paddingLeft: 12,
    paddingRight: 4,
    borderWidth: 1,
    borderColor: '#E8ECF2',
    borderRadius: 24,
    backgroundColor: colors.pale,
  },
  commentTextInput: {
    flex: 1,
    minHeight: 40,
    paddingVertical: 0,
    color: colors.ink,
    fontSize: 13,
  },
  sendButton: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 18,
    backgroundColor: '#82A8FF',
  },
  commentsList: {
    flexGrow: 1,
    flexShrink: 1,
  },
  commentRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    paddingVertical: 9,
  },
  commentAvatar: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#EEF2F8',
  },
  youAvatar: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  youAvatarText: {
    color: colors.accent,
    fontSize: 13,
    fontWeight: '700',
  },
  commentBody: {
    flex: 1,
  },
  commentMeta: {
    marginTop: 1,
  },
  commentAuthor: {
    color: colors.ink,
    fontSize: 11,
    fontWeight: '700',
  },
  commentHandle: {
    color: '#8997AD',
    fontSize: 10,
  },
  commentContent: {
    marginTop: 6,
    color: '#4C5B72',
    fontSize: 12,
    lineHeight: 17,
  },
  commentActions: {
    flexDirection: 'row',
    gap: 16,
    marginTop: 5,
  },
  commentActionText: {
    color: '#75849C',
    fontSize: 10,
    fontWeight: '600',
  },
  likeRow: {
    minHeight: 62,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  likePerson: {
    flex: 1,
    gap: 3,
  },
}), { preserveWhiteText: true });
