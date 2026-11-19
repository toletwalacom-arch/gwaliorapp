import { useCallback, useRef, useState } from 'react';
import { useFocusEffect, useRouter } from 'expo-router';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import { SymbolView } from 'expo-symbols';
import { SafeAreaView } from 'react-native-safe-area-context';

import { FeedBottomNav } from '@/components/feed-bottom-nav';
import { PostViewer, type PostViewerItem } from '@/components/post-viewer';
import { createThemeAwareStyles, useAppColorScheme } from '@/hooks/app-theme';
import {
  fetchNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  type AppNotification,
  type NotificationKind,
} from '@/lib/notifications';
import { fetchPublishedPosts, formatRelativePostTime } from '@/lib/posts';
import { fetchFollowingIds, toggleFollow as toggleProfileFollow } from '@/lib/profiles';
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

type NotificationFilter = 'All' | 'Unread' | 'Likes' | 'Comments' | 'Follows' | 'Mentions';

const filters: NotificationFilter[] = [
  'All',
  'Unread',
  'Likes',
  'Comments',
  'Follows',
  'Mentions',
];

export default function NotificationsScreen() {
  const colorScheme = useAppColorScheme();
  const router = useRouter();
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const notificationsRef = useRef(notifications);
  notificationsRef.current = notifications;
  const [activeFilter, setActiveFilter] = useState<NotificationFilter>('All');
  const [followingIds, setFollowingIds] = useState<string[]>([]);
  const [pendingFollowIds, setPendingFollowIds] = useState<string[]>([]);
  const [selectedPostId, setSelectedPostId] = useState<string | null>(null);
  const [selectedPosts, setSelectedPosts] = useState<PostViewerItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [notice, setNotice] = useState('');

  const loadNotifications = useCallback(async (background = false) => {
    if (!background) setIsLoading(true);
    try {
      const [loadedNotifications, loadedFollowingIds] = await Promise.all([
        fetchNotifications(),
        fetchFollowingIds(),
      ]);
      notificationsRef.current = loadedNotifications;
      setNotifications(loadedNotifications);
      setFollowingIds(loadedFollowingIds);
      setLoadError('');
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Could not load notifications.';
      setLoadError(message);
      if (background) setNotice(message);
    } finally {
      if (!background) setIsLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      let channel: ReturnType<typeof supabase.channel> | undefined;
      void loadNotifications();
      void supabase.auth.getUser().then(({ data, error }) => {
        if (!active) return;
        if (error) {
          setLoadError(`Could not verify your account: ${error.message}`);
          return;
        }
        if (!data.user) return;
        channel = supabase
          .channel(`notification-list:${data.user.id}`)
          .on(
            'postgres_changes',
            {
              event: '*',
              schema: 'public',
              table: 'notifications',
              filter: `recipient_id=eq.${data.user.id}`,
            },
            () => void loadNotifications(true),
          )
          .subscribe();
      });
      return () => {
        active = false;
        if (channel) void supabase.removeChannel(channel);
      };
    }, [loadNotifications]),
  );

  const unreadCount = notifications.filter((item) => item.unread).length;
  const visibleNotifications = notifications.filter((item) => {
    if (activeFilter === 'Unread') return item.unread;
    if (activeFilter === 'Likes') return item.kind === 'like';
    if (activeFilter === 'Comments') return item.kind === 'comment';
    if (activeFilter === 'Follows') return item.kind === 'follow';
    if (activeFilter === 'Mentions') return item.kind === 'mention';
    return true;
  });
  const todayNotifications = visibleNotifications.filter((item) => item.section === 'Today');
  const earlierNotifications = visibleNotifications.filter((item) => item.section === 'Earlier');

  function updateNotifications(update: (current: AppNotification[]) => AppNotification[]) {
    const updated = update(notificationsRef.current);
    notificationsRef.current = updated;
    setNotifications(updated);
  }

  function markRead(notificationId: string) {
    updateNotifications((current) =>
      current.map((item) =>
        item.id === notificationId ? { ...item, unread: false } : item,
      ),
    );
    void markNotificationRead(notificationId).catch((error: unknown) => {
      const message = error instanceof Error ? error.message : 'Could not mark notification as read.';
      showNotice(message);
      void loadNotifications(true);
    });
  }

  async function openNotification(item: AppNotification) {
    markRead(item.id);
    if (item.postId) {
      try {
        const [post] = await fetchPublishedPosts(undefined, { postIds: [item.postId] });
        if (!post) {
          showNotice('This post is no longer available.');
          return;
        }
        const image = post.media.find((media) => media.mimeType.startsWith('image/'));
        const video = post.media.find((media) => media.mimeType.startsWith('video/'));
        setSelectedPosts([{
          id: post.id,
          image: image?.url ?? video?.url ?? '',
          videoUrl: video?.url,
          persisted: true,
          allowBookmarks: post.allowBookmarks,
          author: post.authorName,
          handle: `@${post.authorUsername}`,
          avatar: post.authorAvatar,
          time: formatRelativePostTime(post.createdAt),
          caption: post.body,
          likes: '0',
          comments: '0',
          shares: '0',
        }]);
        setSelectedPostId(post.id);
      } catch (error) {
        showNotice(error instanceof Error ? error.message : 'Could not open this post.');
      }
    } else {
      router.push({ pathname: '/profile', params: { username: item.handle.replace(/^@/, '') } });
    }
  }

  async function toggleFollow(item: AppNotification) {
    const alreadyFollowing = followingIds.includes(item.actorId);
    if (pendingFollowIds.includes(item.actorId)) return;
    setPendingFollowIds((current) => [...current, item.actorId]);
    try {
      await toggleProfileFollow(item.actorId, alreadyFollowing);
      setFollowingIds((current) => alreadyFollowing
        ? current.filter((id) => id !== item.actorId)
        : [...current, item.actorId]);
      markRead(item.id);
    } catch (error) {
      showNotice(error instanceof Error ? error.message : 'Could not update follow status.');
    } finally {
      setPendingFollowIds((current) => current.filter((id) => id !== item.actorId));
    }
  }

  async function markAllAsRead() {
    updateNotifications((current) => current.map((item) => ({ ...item, unread: false })));
    try {
      await markAllNotificationsRead();
    } catch (error) {
      showNotice(error instanceof Error ? error.message : 'Could not mark notifications as read.');
      void loadNotifications(true);
    }
  }

  function showNotice(message: string) {
    setNotice(message);
    setTimeout(() => setNotice(''), 2200);
  }

  function renderNotification(item: AppNotification) {
    const isFollowing = followingIds.includes(item.actorId);
    const isPendingFollow = pendingFollowIds.includes(item.actorId);
    return (
      <View
        key={item.id}
        style={[styles.notificationRow, item.unread && styles.notificationRowUnread]}>
        <Pressable
          accessibilityLabel={`${item.name} ${item.message}`}
          accessibilityRole="button"
          onPress={() => openNotification(item)}
          style={styles.notificationMain}>
          <View style={styles.avatarWrap}>
            <ExpoImage
              source={{ uri: item.avatar }}
              style={styles.avatar}
              contentFit="cover"
            />
            <View style={[styles.kindBadge, styles[`kindBadge_${item.kind}`]]}>
              <SymbolView
                name={getNotificationIcon(item.kind)}
                size={11}
                tintColor={colors.white}
              />
            </View>
          </View>
          <View style={styles.notificationCopy}>
            <Text style={styles.notificationText}>
              <Text style={styles.notificationName}>{item.name}</Text>
              {' '}{item.message}
            </Text>
            {item.quote && (
              <Text numberOfLines={2} style={styles.notificationQuote}>
                “{item.quote}”
              </Text>
            )}
            <View style={styles.notificationMeta}>
              <Text style={styles.notificationTime}>{item.time}</Text>
              {item.unread && <View style={styles.unreadDot} />}
            </View>
          </View>
          {item.thumbnail && (
            <ExpoImage
              source={{ uri: item.thumbnail }}
              style={styles.postThumbnail}
              contentFit="cover"
            />
          )}
        </Pressable>
        {item.kind === 'follow' && item.actorId && (
          <Pressable
            accessibilityLabel={isFollowing ? `Following ${item.name}` : `Follow ${item.name} back`}
            accessibilityRole="button"
            disabled={isPendingFollow}
            onPress={() => void toggleFollow(item)}
            style={[styles.followButton, isFollowing && styles.followButtonActive, isPendingFollow && styles.followButtonPending]}>
            <Text style={[styles.followButtonText, isFollowing && styles.followButtonTextActive]}>
              {isFollowing ? 'Following' : 'Follow back'}
            </Text>
          </Pressable>
        )}
      </View>
    );
  }

  function renderEmptyState() {
    return (
      <View style={styles.emptyState}>
        <View style={styles.emptyIcon}>
          <SymbolView
            name={{ ios: 'bell', android: 'notifications_none', web: 'notifications_none' }}
            size={24}
            tintColor={colors.blue}
          />
        </View>
        <Text style={styles.emptyTitle}>You’re all caught up</Text>
        <Text style={styles.emptySubtitle}>
          Real likes, comments, mentions, and follows will show up here.
        </Text>
      </View>
    );
  }

  return (
    <SafeAreaView edges={['top', 'bottom']} style={styles.safeArea}>
      <StatusBar barStyle={colorScheme === 'dark' ? 'light-content' : 'dark-content'} />
      <View style={styles.header}>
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
        <View style={styles.headerCopy}>
          <Text style={styles.title}>Notifications</Text>
          <Text style={styles.subtitle}>
            {unreadCount > 0 ? `${unreadCount} new updates for you` : 'You’re all caught up'}
          </Text>
        </View>
        <Pressable
          accessibilityLabel="Mark all notifications as read"
          accessibilityRole="button"
          disabled={unreadCount === 0}
          onPress={markAllAsRead}
          style={styles.markAllButton}>
          <Text style={[styles.markAllText, unreadCount === 0 && styles.markAllTextDisabled]}>
            Mark all
          </Text>
        </Pressable>
      </View>

      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}>
        <ScrollView
          contentContainerStyle={styles.filterList}
          horizontal
          showsHorizontalScrollIndicator={false}>
          {filters.map((filter) => (
            <Pressable
              accessibilityRole="button"
              key={filter}
              onPress={() => setActiveFilter(filter)}
              style={[styles.filterChip, activeFilter === filter && styles.filterChipActive]}>
              <Text style={[styles.filterText, activeFilter === filter && styles.filterTextActive]}>
                {filter}
              </Text>
              {filter === 'Unread' && unreadCount > 0 && (
                <View style={[styles.filterCount, activeFilter === filter && styles.filterCountActive]}>
                  <Text style={[styles.filterCountText, activeFilter === filter && styles.filterCountTextActive]}>
                    {unreadCount}
                  </Text>
                </View>
              )}
            </Pressable>
          ))}
        </ScrollView>

        {isLoading && notifications.length === 0 ? (
          <View style={styles.emptyState}>
            <ActivityIndicator color={colors.blue} />
            <Text style={styles.emptySubtitle}>Loading notifications…</Text>
          </View>
        ) : loadError && notifications.length === 0 ? (
          <View style={styles.emptyState}>
            <Text accessibilityLiveRegion="polite" style={styles.emptySubtitle}>{loadError}</Text>
            <Pressable
              accessibilityRole="button"
              onPress={() => void loadNotifications()}
              style={styles.emptyRetryButton}>
              <Text style={styles.emptyRetryText}>Try again</Text>
            </Pressable>
          </View>
        ) : visibleNotifications.length === 0 ? (
          renderEmptyState()
        ) : (
          <>
            {todayNotifications.length > 0 && (
              <>
                <Text style={styles.sectionTitle}>Today</Text>
                <View style={styles.notificationGroup}>
                  {todayNotifications.map(renderNotification)}
                </View>
              </>
            )}
            {earlierNotifications.length > 0 && (
              <>
                <Text style={[styles.sectionTitle, styles.earlierTitle]}>Earlier</Text>
                <View style={styles.notificationGroup}>
                  {earlierNotifications.map(renderNotification)}
                </View>
              </>
            )}
          </>
        )}
      </ScrollView>

      <PostViewer
        initialPostId={selectedPostId}
        onClose={() => {
          setSelectedPostId(null);
          setSelectedPosts([]);
        }}
        posts={selectedPosts}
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

function getNotificationIcon(kind: NotificationKind) {
  if (kind === 'like') return { ios: 'heart.fill', android: 'favorite', web: 'favorite' } as const;
  if (kind === 'comment') return { ios: 'bubble.right.fill', android: 'chat', web: 'chat' } as const;
  if (kind === 'follow') return { ios: 'person.fill', android: 'person', web: 'person' } as const;
  return { ios: 'at', android: 'alternate_email', web: 'alternate_email' } as const;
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
    minHeight: 76,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    paddingHorizontal: 19,
    paddingVertical: 10,
  },
  backButton: {
    width: 38,
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 19,
    backgroundColor: colors.white,
  },
  headerCopy: {
    flex: 1,
  },
  title: {
    color: colors.ink,
    fontSize: 21,
    fontWeight: '800',
    letterSpacing: -0.4,
  },
  subtitle: {
    marginTop: 3,
    color: colors.muted,
    fontSize: 10,
  },
  markAllButton: {
    minHeight: 34,
    justifyContent: 'center',
    paddingHorizontal: 5,
  },
  markAllText: {
    color: colors.blue,
    fontSize: 10,
    fontWeight: '700',
  },
  markAllTextDisabled: {
    color: '#A8B1BF',
  },
  content: {
    paddingHorizontal: 18,
    paddingBottom: 105,
  },
  filterList: {
    gap: 7,
    paddingVertical: 10,
  },
  filterChip: {
    minHeight: 31,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 16,
    backgroundColor: colors.white,
  },
  filterChipActive: {
    borderColor: colors.blue,
    backgroundColor: colors.blue,
  },
  filterText: {
    color: colors.muted,
    fontSize: 9,
    fontWeight: '700',
  },
  filterTextActive: {
    color: colors.white,
  },
  filterCount: {
    minWidth: 16,
    height: 16,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
    borderRadius: 8,
    backgroundColor: colors.paleBlue,
  },
  filterCountActive: {
    backgroundColor: 'rgba(255,255,255,0.2)',
  },
  filterCountText: {
    color: colors.blue,
    fontSize: 8,
    fontWeight: '800',
  },
  filterCountTextActive: {
    color: colors.white,
  },
  sectionTitle: {
    marginTop: 12,
    marginBottom: 9,
    color: colors.ink,
    fontSize: 13,
    fontWeight: '800',
  },
  earlierTitle: {
    marginTop: 20,
  },
  notificationGroup: {
    overflow: 'hidden',
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 17,
    backgroundColor: colors.white,
  },
  notificationRow: {
    minHeight: 87,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 11,
  },
  notificationRowUnread: {
    backgroundColor: '#FBFCFF',
  },
  notificationMain: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minWidth: 0,
  },
  avatarWrap: {
    width: 46,
    height: 46,
    position: 'relative',
  },
  avatar: {
    width: 46,
    height: 46,
    borderRadius: 23,
  },
  kindBadge: {
    width: 19,
    height: 19,
    position: 'absolute',
    right: -2,
    bottom: -1,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: colors.white,
    borderRadius: 10,
  },
  kindBadge_like: {
    backgroundColor: '#F04F68',
  },
  kindBadge_comment: {
    backgroundColor: colors.blue,
  },
  kindBadge_follow: {
    backgroundColor: '#25A875',
  },
  kindBadge_mention: {
    backgroundColor: '#805AD5',
  },
  notificationCopy: {
    flex: 1,
    minWidth: 0,
  },
  notificationText: {
    color: '#536177',
    fontSize: 10,
    lineHeight: 15,
  },
  notificationName: {
    color: colors.ink,
    fontWeight: '800',
  },
  notificationQuote: {
    marginTop: 4,
    color: '#77849A',
    fontSize: 9,
    lineHeight: 13,
  },
  notificationMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 5,
  },
  notificationTime: {
    color: '#97A2B3',
    fontSize: 8,
    fontWeight: '600',
  },
  unreadDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.blue,
  },
  postThumbnail: {
    width: 43,
    height: 52,
    borderRadius: 9,
    backgroundColor: '#DDE4EE',
  },
  followButton: {
    minWidth: 73,
    height: 30,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
    borderRadius: 15,
    backgroundColor: colors.blue,
  },
  followButtonActive: {
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
  },
  followButtonPending: {
    opacity: 0.6,
  },
  followButtonText: {
    color: colors.white,
    fontSize: 8,
    fontWeight: '700',
  },
  followButtonTextActive: {
    color: colors.ink,
  },
  emptyState: {
    minHeight: 360,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 30,
  },
  emptyIcon: {
    width: 56,
    height: 56,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 28,
    backgroundColor: colors.paleBlue,
  },
  emptyTitle: {
    marginTop: 14,
    color: colors.ink,
    fontSize: 15,
    fontWeight: '800',
  },
  emptySubtitle: {
    marginTop: 6,
    color: colors.muted,
    fontSize: 10,
    lineHeight: 16,
    textAlign: 'center',
  },
  emptyRetryButton: {
    minHeight: 36,
    justifyContent: 'center',
    marginTop: 10,
    paddingHorizontal: 16,
    borderRadius: 18,
    backgroundColor: colors.blue,
  },
  emptyRetryText: {
    color: colors.white,
    fontSize: 10,
    fontWeight: '700',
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
