import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocalSearchParams } from 'expo-router';
import {
  AppState,
  BackHandler,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  View,
  type ScrollViewInstance,
} from 'react-native';
import { FlashList } from '@shopify/flash-list';
import { Image as ExpoImage } from 'expo-image';
import * as DocumentPicker from 'expo-document-picker';
import { SymbolView } from 'expo-symbols';
import { SafeAreaView } from 'react-native-safe-area-context';

import { FeedBottomNav } from '@/components/feed-bottom-nav';
import { FeedbackState } from '@/components/ui/feedback-state';
import { createThemeAwareStyles, useAppColorScheme } from '@/hooks/app-theme';
import { getCachedData, isCachedDataFresh, setCachedData } from '@/lib/data-cache';
import {
  fetchConversationMessages,
  fetchDirectConversations,
  markDirectConversationRead,
  sendDirectMessage,
  type DirectConversation,
  type DirectMessage,
  type LocalMessageAttachment,
} from '@/lib/messages';
import { fetchProfileByUsername, searchProfiles } from '@/lib/profiles';
import { supabase } from '@/lib/supabase';

type Conversation = DirectConversation;
type MessageAttachment = LocalMessageAttachment;
type InboxCache = {
  userId: string;
  conversations: Conversation[];
  nextCursor: string | null;
  latestCursor: string | null;
};

function mergeConversationMessages(...groups: DirectMessage[][]) {
  const messages = new Map(groups.flat().map((message) => [message.id, message]));
  return [...messages.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

function mergeConversationLists(
  current: Conversation[],
  incoming: Conversation[],
  options: { olderPage?: boolean; delta?: boolean } = {},
) {
  const currentById = new Map(current.map((conversation) => [conversation.id, conversation]));
  const merged = incoming.map((conversation) => {
    const previous = currentById.get(conversation.id);
    if (!previous) return conversation;
    return {
      ...previous,
      ...conversation,
      preview: options.olderPage ? previous.preview : conversation.preview,
      time: options.olderPage ? previous.time : conversation.time,
      unread: options.olderPage
        ? previous.unread
        : options.delta ? previous.unread + conversation.unread : conversation.unread,
      messages: mergeConversationMessages(previous.messages, conversation.messages),
    };
  });
  const incomingIds = new Set(incoming.map((conversation) => conversation.id));
  const existing = current.filter((conversation) => !incomingIds.has(conversation.id));
  if (options.olderPage) {
    const mergedById = new Map(merged.map((conversation) => [conversation.id, conversation]));
    return [
      ...current.map((conversation) => mergedById.get(conversation.id) ?? conversation),
      ...merged.filter((conversation) => !currentById.has(conversation.id)),
    ];
  }
  return [...merged, ...existing];
}

const filters = ['All', 'Unread'] as const;
const threadPageSize = 15;
type InboxFilter = (typeof filters)[number];
let inboxRealtimeChannelSequence = 0;

const emojis = [
  '😀', '😃', '😄', '😁', '😆', '😅', '😂', '🥰',
  '😍', '🤩', '😊', '😉', '😎', '🥳', '😭', '😮',
  '👍', '👎', '👏', '🙌', '🙏', '💙', '❤️', '🔥',
  '✨', '🎉', '💯', '🤝', '☀️', '🌸', '🌿', '💫',
];

const colors = {
  background: '#F6F8FC',
  white: '#FFFFFF',
  ink: '#17243A',
  muted: '#77849A',
  blue: '#246BDE',
  border: '#E5ECF5',
  paleBlue: '#F2F7FF',
  green: '#32B878',
};

export default function InboxScreen() {
  const colorScheme = useAppColorScheme();
  const routeParams = useLocalSearchParams<{ handle?: string }>();
  const cachedInbox = getCachedData<InboxCache>('inbox');
  const [conversations, setConversations] = useState<Conversation[]>(cachedInbox?.conversations ?? []);
  const [currentUserId, setCurrentUserId] = useState(cachedInbox?.userId ?? '');
  const [isLoadingConversations, setIsLoadingConversations] = useState(
    !(cachedInbox?.conversations.length),
  );
  const [inboxLoadError, setInboxLoadError] = useState('');
  const [inboxReloadKey, setInboxReloadKey] = useState(0);
  const [isRefreshingInbox, setIsRefreshingInbox] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [filter, setFilter] = useState<InboxFilter>('All');
  const [search, setSearch] = useState('');
  const [selectedConversationId, setSelectedConversationId] = useState<string | null>(null);
  const selectedConversationIdRef = useRef<string | null>(null);
  const [composing, setComposing] = useState(false);
  const [suggestedPeople, setSuggestedPeople] = useState<Conversation[]>([]);
  const [isSearchingPeople, setIsSearchingPeople] = useState(false);
  const [draft, setDraft] = useState('');
  const [pendingAttachments, setPendingAttachments] = useState<MessageAttachment[]>([]);
  const [emojiPickerOpen, setEmojiPickerOpen] = useState(false);
  const [selectedImageUri, setSelectedImageUri] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const isLoadingMoreConversationsRef = useRef(false);
  const [isLoadingMoreConversations, setIsLoadingMoreConversations] = useState(false);
  const [hasMoreConversations, setHasMoreConversations] = useState(Boolean(cachedInbox?.nextCursor));
  const isLoadingOlderMessagesRef = useRef(false);
  const [hasMoreOlderMessages, setHasMoreOlderMessages] = useState(true);
  const conversationsRef = useRef(conversations);
  const nextCursorRef = useRef(cachedInbox?.nextCursor ?? null);
  const latestCursorRef = useRef(cachedInbox?.latestCursor ?? null);
  const threadUserScrolledRef = useRef(false);
  const lastThreadScrollYRef = useRef(0);
  const messageScrollRef = useRef<ScrollViewInstance>(null);
  conversationsRef.current = conversations;
  const requestedHandle = (
    Array.isArray(routeParams.handle) ? routeParams.handle[0] : routeParams.handle
  )?.replace(/^@+/, '').toLowerCase();

  const selectedConversation =
    conversations.find((conversation) => conversation.id === selectedConversationId) ?? null;
  const onlineFriends = conversations.filter((conversation) => conversation.online);
  const visibleConversations = conversations.filter((conversation) => {
    const matchesSearch = `${conversation.name} ${conversation.handle}`
      .toLowerCase()
      .includes(search.trim().toLowerCase());
    const matchesFilter =
      filter === 'All' ||
      (filter === 'Unread' && conversation.unread > 0);
    return matchesSearch && matchesFilter;
  });

  const refreshInbox = useCallback(async () => {
    const latestCursor = latestCursorRef.current;
    const result = await fetchDirectConversations(latestCursor ? { after: latestCursor } : {});
    const merged = mergeConversationLists(conversationsRef.current, result.conversations, {
      delta: Boolean(latestCursor),
    });
    setCurrentUserId(result.userId);
    if (result.latestCursor) latestCursorRef.current = result.latestCursor;
    if (!latestCursor && result.nextCursor) nextCursorRef.current = result.nextCursor;
    const selectedId = selectedConversationIdRef.current;
    const selectedDraft = selectedId
      ? conversationsRef.current.find((conversation) => conversation.id === selectedId)
        : undefined;
    const nextConversations = selectedDraft && !merged.some((conversation) => conversation.id === selectedId)
      ? [selectedDraft, ...merged]
      : merged;
    conversationsRef.current = nextConversations;
    setConversations(nextConversations);
    setHasMoreConversations(Boolean(nextCursorRef.current));
    setCachedData<InboxCache>('inbox', {
      userId: result.userId,
      conversations: nextConversations,
      nextCursor: nextCursorRef.current,
      latestCursor: latestCursorRef.current,
    });
    return result;
  }, []);

  function showNotice(message: string) {
    setNotice(message);
    setTimeout(() => setNotice(''), 2200);
  }

  function toConversation(profile: {
    id: string;
    name: string;
    username: string;
    avatar: string;
  }): Conversation {
    return {
      id: profile.id,
      name: profile.name,
      handle: `@${profile.username}`,
      avatar: profile.avatar,
      preview: 'Start a conversation',
      time: '',
      unread: 0,
      online: false,
      messages: [],
    };
  }

  function openConversation(conversationId: string, forceRefresh = false) {
    selectedConversationIdRef.current = conversationId;
    setSelectedConversationId(conversationId);
    setComposing(false);
    setSearch('');
    setPendingAttachments([]);
    setEmojiPickerOpen(false);
    const readConversations = conversationsRef.current.map((conversation) =>
      conversation.id === conversationId ? { ...conversation, unread: 0 } : conversation,
    );
    conversationsRef.current = readConversations;
    setConversations(readConversations);
    const inbox = getCachedData<InboxCache>('inbox');
    if (inbox) setCachedData('inbox', { ...inbox, conversations: readConversations });
    const warmedConversation = conversationsRef.current.find((conversation) => conversation.id === conversationId);
    setHasMoreOlderMessages((warmedConversation?.messages.length ?? 0) === threadPageSize);
    threadUserScrolledRef.current = false;
    lastThreadScrollYRef.current = 0;
    if (forceRefresh || !isCachedDataFresh(`inbox:thread:${conversationId}`, 30_000)) {
      void fetchConversationMessages(conversationId)
        .then((messages) => {
          const nextConversations = conversationsRef.current.map((conversation) =>
            conversation.id === conversationId
              ? { ...conversation, messages }
              : conversation,
          );
          conversationsRef.current = nextConversations;
          setConversations(nextConversations);
          setCachedData(`inbox:thread:${conversationId}`, true);
          if (selectedConversationIdRef.current === conversationId) {
            setHasMoreOlderMessages(messages.length === threadPageSize);
          }
          const inbox = getCachedData<InboxCache>('inbox');
          if (inbox) setCachedData('inbox', { ...inbox, conversations: nextConversations });
        })
        .catch((error: unknown) =>
          showNotice(error instanceof Error ? error.message : 'Could not load conversation history.'),
        );
    }
    void markDirectConversationRead(conversationId)
      .then(() => refreshInbox())
      .catch((error: unknown) => showNotice(error instanceof Error ? error.message : 'Could not mark messages as read.'));
  }

  async function loadMoreConversations() {
    const cursor = nextCursorRef.current;
    if (!cursor || isLoadingMoreConversationsRef.current) return;
    isLoadingMoreConversationsRef.current = true;
    setIsLoadingMoreConversations(true);
    try {
      const result = await fetchDirectConversations({ before: cursor });
      const merged = mergeConversationLists(conversationsRef.current, result.conversations, { olderPage: true });
      conversationsRef.current = merged;
      setConversations(merged);
      nextCursorRef.current = result.nextCursor;
      setHasMoreConversations(Boolean(result.nextCursor));
      const inbox = getCachedData<InboxCache>('inbox');
      setCachedData<InboxCache>('inbox', {
        userId: result.userId,
        conversations: merged,
        nextCursor: result.nextCursor,
        latestCursor: latestCursorRef.current ?? inbox?.latestCursor ?? null,
      });
    } catch (error) {
      showNotice(error instanceof Error ? error.message : 'Could not load older conversations.');
    } finally {
      isLoadingMoreConversationsRef.current = false;
      setIsLoadingMoreConversations(false);
    }
  }

  async function loadOlderMessages() {
    if (!selectedConversationId || isLoadingOlderMessagesRef.current || !hasMoreOlderMessages) return;
    const selected = conversationsRef.current.find((conversation) => conversation.id === selectedConversationId);
    const before = selected?.messages[0]?.createdAt;
    if (!before) {
      setHasMoreOlderMessages(false);
      return;
    }
    isLoadingOlderMessagesRef.current = true;
    try {
      const olderMessages = await fetchConversationMessages(selectedConversationId, {
        before,
        limit: threadPageSize,
      });
      const nextConversations = conversationsRef.current.map((conversation) =>
        conversation.id === selectedConversationId
          ? { ...conversation, messages: mergeConversationMessages(olderMessages, conversation.messages) }
          : conversation,
      );
      conversationsRef.current = nextConversations;
      setConversations(nextConversations);
      if (selectedConversationIdRef.current === selectedConversationId) {
        setHasMoreOlderMessages(olderMessages.length === threadPageSize);
      }
      const inbox = getCachedData<InboxCache>('inbox');
      if (inbox) setCachedData('inbox', { ...inbox, conversations: nextConversations });
    } catch (error) {
      showNotice(error instanceof Error ? error.message : 'Could not load older messages.');
    } finally {
      isLoadingOlderMessagesRef.current = false;
    }
  }

  useEffect(() => {
    let active = true;
    async function loadInbox() {
      if (!conversationsRef.current.length) setIsLoadingConversations(true);
      setInboxLoadError('');
      try {
        const [inbox, requestedProfile] = await Promise.all([
          refreshInbox(),
          requestedHandle ? fetchProfileByUsername(requestedHandle) : Promise.resolve(null),
        ]);
        if (requestedHandle) {
          if (!active) return;
          const profile = requestedProfile;
          if (!profile) {
            showNotice('This account could not be found.');
            return;
          }
          if (profile.id === inbox.userId) {
            showNotice('You cannot start a conversation with yourself.');
            return;
          }
          const nextConversations = conversationsRef.current.some((conversation) => conversation.id === profile.id)
            ? conversationsRef.current
            : [toConversation(profile), ...conversationsRef.current];
          conversationsRef.current = nextConversations;
          setConversations(nextConversations);
          openConversation(profile.id, true);
        }
      } catch (error) {
        if (active) {
          const message = error instanceof Error ? error.message : 'Could not load messages.';
          setInboxLoadError(message);
          showNotice(message);
        }
      } finally {
        if (active) setIsLoadingConversations(false);
      }
    }
    void loadInbox();
    const refreshVisibleInbox = async () => {
      await refreshInbox();
      const selectedId = selectedConversationIdRef.current;
      if (selectedId) {
        await markDirectConversationRead(selectedId);
        await refreshInbox();
      }
    };
    const messageChannel = supabase
      .channel(`direct-message-inbox:${Date.now()}:${++inboxRealtimeChannelSequence}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'direct_messages' },
        () => {
          if (active) void refreshVisibleInbox();
        },
      )
      .subscribe();
    const refreshTimer = setInterval(async () => {
      if (AppState.currentState !== 'active') return;
      try {
        await refreshVisibleInbox();
      } catch (error) {
        if (active) showNotice(error instanceof Error ? error.message : 'Could not refresh messages.');
      }
    }, 30000);
    let previousState = AppState.currentState ?? 'active';
    const appStateSubscription = AppState.addEventListener('change', (nextState) => {
      const returnedToForeground =
        previousState.match(/inactive|background/) && nextState === 'active';
      previousState = nextState;
      if (!returnedToForeground) return;
      void refreshVisibleInbox().catch((error: unknown) => {
        if (active) showNotice(error instanceof Error ? error.message : 'Could not refresh messages.');
      });
    });
    return () => {
      active = false;
      void supabase.removeChannel(messageChannel);
      clearInterval(refreshTimer);
      appStateSubscription.remove();
    };
  }, [inboxReloadKey, refreshInbox, requestedHandle]);

  useEffect(() => {
    if (!composing) return;
    let active = true;
    const timer = setTimeout(() => {
      setIsSearchingPeople(true);
      void searchProfiles(search, 24)
        .then((profiles) => {
          if (!active) return;
          setSuggestedPeople(profiles
            .filter((profile) => profile.id !== currentUserId)
            .map(toConversation));
        })
        .catch((error: unknown) => {
          if (active) showNotice(error instanceof Error ? error.message : 'Could not search accounts.');
        })
        .finally(() => {
          if (active) setIsSearchingPeople(false);
        });
    }, 250);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [composing, currentUserId, search]);

  function startConversation(conversation: Conversation) {
    const nextConversations = conversationsRef.current.some((item) => item.id === conversation.id)
      ? conversationsRef.current
      : [conversation, ...conversationsRef.current];
    conversationsRef.current = nextConversations;
    setConversations(nextConversations);
    openConversation(conversation.id);
  }

  async function sendMessage() {
    const text = draft.trim();
    if ((!text && pendingAttachments.length === 0) || !selectedConversationId || isSending) return;
    setIsSending(true);
    try {
      await sendDirectMessage(selectedConversationId, text, pendingAttachments);
      setDraft('');
      setPendingAttachments([]);
      setEmojiPickerOpen(false);
      await refreshInbox();
    } catch (error) {
      showNotice(error instanceof Error ? error.message : 'Could not send message.');
    } finally {
      setIsSending(false);
    }
  }

  async function chooseAttachments() {
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: '*/*',
        multiple: true,
        copyToCacheDirectory: true,
      });
      if (result.canceled) return;

      const attachments = result.assets.map((asset, index) => ({
        id: `attachment-${Date.now()}-${index}`,
        name: asset.name,
        uri: asset.uri,
        mimeType: asset.mimeType,
        size: asset.size,
      }));
      setPendingAttachments((current) => [...current, ...attachments]);
      setEmojiPickerOpen(false);
    } catch (error) {
      console.error('Unable to select message attachments', error);
      showNotice('Could not open files. Please try again.');
    }
  }

  const closeConversation = useCallback(() => {
    selectedConversationIdRef.current = null;
    setSelectedConversationId(null);
    setDraft('');
    setPendingAttachments([]);
    setEmojiPickerOpen(false);
  }, []);

  useEffect(() => {
    if (Platform.OS !== 'android' || !selectedConversationId) return;

    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      closeConversation();
      return true;
    });
    return () => subscription.remove();
  }, [closeConversation, selectedConversationId]);

  return (
    <SafeAreaView
      edges={['top', 'bottom']}
      style={[styles.safeArea, selectedConversation && styles.chatSafeArea]}>
      <StatusBar barStyle={colorScheme === 'dark' ? 'light-content' : 'dark-content'} />

      {selectedImageUri && (
        <Modal
          animationType="fade"
          onRequestClose={() => setSelectedImageUri(null)}
          transparent={false}
          visible>
          <View style={styles.fullScreenImageViewer}>
            <StatusBar barStyle={colorScheme === 'dark' ? 'light-content' : 'dark-content'} />
            <ExpoImage
              source={{ uri: selectedImageUri }}
              style={styles.fullScreenImage}
              contentFit="contain"
              transition={150}
            />
            <Pressable
              accessibilityLabel="Close image"
              accessibilityRole="button"
              onPress={() => setSelectedImageUri(null)}
              style={styles.imageViewerClose}>
              <SymbolView
                name={{ ios: 'xmark', android: 'close', web: 'close' }}
                size={18}
                tintColor={colors.white}
              />
            </Pressable>
          </View>
        </Modal>
      )}

      {selectedConversation ? (
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={styles.chatScreen}>
          <View style={styles.chatHeader}>
            <Pressable
              accessibilityLabel="Back to messages"
              accessibilityRole="button"
              onPress={closeConversation}
              style={styles.iconButton}>
              <SymbolView
                name={{ ios: 'chevron.left', android: 'arrow_back', web: 'arrow_back' }}
                size={21}
                tintColor={colors.ink}
              />
            </Pressable>
            <ExpoImage
              source={{ uri: selectedConversation.avatar }}
              style={styles.chatHeaderAvatar}
              contentFit="cover"
            />
            <View style={styles.chatHeaderDetails}>
              <Text numberOfLines={1} style={styles.chatHeaderName}>
                {selectedConversation.name}
              </Text>
              <Text style={styles.chatHeaderStatus}>
                {selectedConversation.online ? 'Active now' : selectedConversation.handle}
              </Text>
            </View>
            <Pressable
              accessibilityLabel="Start voice call"
              accessibilityRole="button"
              onPress={() => showNotice('Voice calls are coming soon')}
              style={styles.iconButton}>
              <SymbolView
                name={{ ios: 'phone', android: 'call', web: 'call' }}
                size={20}
                tintColor={colors.blue}
              />
            </Pressable>
            <Pressable
              accessibilityLabel="Start video call"
              accessibilityRole="button"
              onPress={() => showNotice('Video calls are coming soon')}
              style={styles.iconButton}>
              <SymbolView
                name={{ ios: 'video', android: 'videocam', web: 'videocam' }}
                size={21}
                tintColor={colors.blue}
              />
            </Pressable>
          </View>

          <ScrollView
            ref={messageScrollRef}
            onContentSizeChange={() => {
              if (!threadUserScrolledRef.current) messageScrollRef.current?.scrollToEnd({ animated: false });
            }}
            onScroll={({ nativeEvent }) => {
              const scrollY = nativeEvent.contentOffset.y;
              const reachedTop = lastThreadScrollYRef.current > 30 && scrollY <= 30;
              lastThreadScrollYRef.current = scrollY;
              if (threadUserScrolledRef.current && reachedTop) {
                void loadOlderMessages();
              }
            }}
            onScrollBeginDrag={() => {
              threadUserScrolledRef.current = true;
            }}
            scrollEventThrottle={150}
            style={styles.messageScroll}
            contentContainerStyle={styles.messageThread}
            showsVerticalScrollIndicator={false}>
            <View style={styles.todayDivider}>
              <View style={styles.todayDividerLine} />
              <Text style={styles.todayLabel}>TODAY</Text>
              <View style={styles.todayDividerLine} />
            </View>
            {selectedConversation.messages.map((message) => (
              <View
                key={message.id}
                style={[
                  styles.messageRow,
                  message.fromMe ? styles.messageRowMine : styles.messageRowTheirs,
                ]}>
                {!message.fromMe && (
                  <ExpoImage
                    source={{ uri: selectedConversation.avatar }}
                    style={styles.messageAvatar}
                    contentFit="cover"
                  />
                )}
                <View
                  style={[
                    styles.messageBubble,
                    message.fromMe ? styles.messageBubbleMine : styles.messageBubbleTheirs,
                  ]}>
                  {message.attachments?.map((attachment) => (
                    <MessageAttachmentPreview
                      attachment={attachment}
                      key={attachment.id}
                      onOpenImage={setSelectedImageUri}
                    />
                  ))}
                  {message.text.length > 0 && (
                    <Text
                      style={[
                        styles.messageText,
                        message.fromMe && styles.messageTextMine,
                        message.attachments?.length ? styles.messageTextAfterAttachment : undefined,
                      ]}>
                      {message.text}
                    </Text>
                  )}
                  <View style={styles.messageMeta}>
                    <Text style={[styles.messageTime, message.fromMe && styles.messageTimeMine]}>
                      {message.time}
                    </Text>
                    {message.fromMe && (
                      <SymbolView
                        name={{ ios: 'checkmark', android: 'done', web: 'done' }}
                        size={12}
                        tintColor="#D7E5FF"
                      />
                    )}
                  </View>
                </View>
              </View>
            ))}
          </ScrollView>

          {emojiPickerOpen && (
            <View style={styles.emojiPicker}>
              <View style={styles.emojiPickerHeader}>
                <Text style={styles.emojiPickerTitle}>Choose an emoji</Text>
                <Pressable
                  accessibilityLabel="Close emoji picker"
                  accessibilityRole="button"
                  onPress={() => setEmojiPickerOpen(false)}
                  style={styles.emojiPickerClose}>
                  <SymbolView
                    name={{ ios: 'xmark', android: 'close', web: 'close' }}
                    size={15}
                    tintColor={colors.muted}
                  />
                </Pressable>
              </View>
              <View style={styles.emojiGrid}>
                {emojis.map((emoji) => (
                  <Pressable
                    accessibilityLabel={`Insert ${emoji}`}
                    accessibilityRole="button"
                    key={emoji}
                    onPress={() => setDraft((current) => `${current}${emoji}`)}
                    style={styles.emojiButton}>
                    <Text style={styles.emojiText}>{emoji}</Text>
                  </Pressable>
                ))}
              </View>
            </View>
          )}

          <View style={styles.composer}>
            <Pressable
              accessibilityLabel="Attach images, videos, or documents"
              accessibilityRole="button"
              onPress={chooseAttachments}
              style={styles.composerIcon}>
              <SymbolView
                name={{ ios: 'plus', android: 'add', web: 'add' }}
                size={22}
                tintColor={colors.blue}
              />
            </Pressable>
            <View style={styles.composerInputWrap}>
              <View style={styles.composerInputRow}>
                {pendingAttachments.length > 0 && (
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={styles.composerAttachmentStripContent}
                    style={[
                      styles.composerAttachmentStrip,
                      { width: Math.min(pendingAttachments.length * 40 + 6, 86) },
                    ]}>
                    {pendingAttachments.map((attachment) => {
                      const category = getAttachmentCategory(attachment);
                      return (
                        <View key={attachment.id} style={styles.composerAttachmentPreview}>
                          {category === 'image' ? (
                            <ExpoImage
                              source={{ uri: attachment.uri }}
                              style={styles.composerAttachmentThumbnail}
                              contentFit="cover"
                            />
                          ) : (
                            <View
                              style={[
                                styles.composerAttachmentDocument,
                                category === 'video' && styles.composerVideoIcon,
                              ]}>
                              <SymbolView
                                name={category === 'video'
                                  ? { ios: 'play.fill', android: 'play_arrow', web: 'play_arrow' }
                                  : { ios: 'doc.text.fill', android: 'description', web: 'description' }}
                                size={17}
                                tintColor={category === 'video' ? colors.white : colors.blue}
                              />
                            </View>
                          )}
                          <Pressable
                            accessibilityLabel={`Remove ${attachment.name}`}
                            accessibilityRole="button"
                            onPress={() =>
                              setPendingAttachments((current) =>
                                current.filter((item) => item.id !== attachment.id),
                              )
                            }
                            style={styles.composerRemovePreview}>
                            <SymbolView
                              name={{ ios: 'xmark', android: 'close', web: 'close' }}
                              size={8}
                              tintColor={colors.ink}
                            />
                          </Pressable>
                        </View>
                      );
                    })}
                  </ScrollView>
                )}
                <TextInput
                  accessibilityLabel="Write a message"
                  maxLength={5000}
                  onChangeText={setDraft}
                  onSubmitEditing={sendMessage}
                  placeholder="Message..."
                  placeholderTextColor="#9AA5B5"
                  returnKeyType="send"
                  style={styles.composerInput}
                  value={draft}
                />
                <Pressable
                  accessibilityLabel={emojiPickerOpen ? 'Close emoji picker' : 'Open emoji picker'}
                  accessibilityRole="button"
                  onPress={() => setEmojiPickerOpen((current) => !current)}
                  style={styles.composerEmoji}>
                  <SymbolView
                    name={{ ios: 'face.smiling', android: 'sentiment_satisfied', web: 'sentiment_satisfied' }}
                    size={20}
                    tintColor={colors.muted}
                  />
                </Pressable>
              </View>
            </View>
            <Pressable
              accessibilityLabel="Send message"
              accessibilityRole="button"
              disabled={isSending || (!draft.trim() && pendingAttachments.length === 0)}
              onPress={() => void sendMessage()}
              style={[
                styles.sendButton,
                (isSending || (!draft.trim() && pendingAttachments.length === 0)) && styles.sendButtonDisabled,
              ]}>
              <SymbolView
                name={{ ios: 'paperplane.fill', android: 'send', web: 'send' }}
                size={17}
                tintColor={colors.white}
              />
            </Pressable>
          </View>
        </KeyboardAvoidingView>
      ) : composing ? (
        <View style={styles.screen}>
          <View style={styles.composeHeader}>
            <Pressable
              accessibilityLabel="Cancel new message"
              accessibilityRole="button"
              onPress={() => {
                setComposing(false);
                setSearch('');
              }}
              style={styles.iconButton}>
              <SymbolView
                name={{ ios: 'chevron.left', android: 'arrow_back', web: 'arrow_back' }}
                size={21}
                tintColor={colors.ink}
              />
            </Pressable>
            <Text style={styles.composeTitle}>New message</Text>
          </View>
          <View style={styles.searchBox}>
            <SymbolView
              name={{ ios: 'magnifyingglass', android: 'search', web: 'search' }}
              size={17}
              tintColor={colors.muted}
            />
            <TextInput
              accessibilityLabel="Search people"
              autoFocus
              onChangeText={setSearch}
              placeholder="To:"
              placeholderTextColor="#9AA5B5"
              style={styles.searchInput}
              value={search}
            />
          </View>
          <Text style={styles.composeSectionTitle}>ACCOUNTS</Text>
          <ScrollView showsVerticalScrollIndicator={false}>
            {isSearchingPeople ? (
              <Text style={styles.searchingPeople}>Searching accounts...</Text>
            ) : suggestedPeople.length === 0 ? (
              <Text style={styles.searchingPeople}>No accounts found.</Text>
            ) : suggestedPeople.map((conversation) => (
                <ConversationRow
                  conversation={conversation}
                  key={conversation.id}
                  onPress={() => startConversation(conversation)}
                />
              ))}
          </ScrollView>
        </View>
      ) : (
        <View style={styles.screen}>
          <View style={styles.inboxHeader}>
            <View>
              <Text style={styles.screenTitle}>Messages</Text>
              <Text style={styles.screenSubtitle}>Your conversations, all in one place</Text>
            </View>
            <Pressable
              accessibilityLabel="Compose a message"
              accessibilityRole="button"
              onPress={() => {
                setSearch('');
                setComposing(true);
              }}
              style={styles.composeButton}>
              <SymbolView
                name={{ ios: 'square.and.pencil', android: 'edit', web: 'edit' }}
                size={19}
                tintColor={colors.white}
              />
            </Pressable>
          </View>

          <View style={styles.searchBox}>
            <SymbolView
              name={{ ios: 'magnifyingglass', android: 'search', web: 'search' }}
              size={17}
              tintColor={colors.muted}
            />
            <TextInput
              accessibilityLabel="Search messages"
              onChangeText={setSearch}
              placeholder="Search conversations"
              placeholderTextColor="#9AA5B5"
              style={styles.searchInput}
              value={search}
            />
            {search.length > 0 && (
              <Pressable
                accessibilityLabel="Clear search"
                onPress={() => setSearch('')}
                style={styles.clearSearch}>
                <SymbolView
                  name={{ ios: 'xmark.circle.fill', android: 'cancel', web: 'cancel' }}
                  size={17}
                  tintColor="#A6B0C0"
                />
              </Pressable>
            )}
          </View>

          <View style={styles.filterRow}>
            {filters.map((item) => {
              const isSelected = filter === item;
              return (
                <Pressable
                  accessibilityRole="button"
                  key={item}
                  onPress={() => setFilter(item)}
                  style={[styles.filterChip, isSelected && styles.filterChipSelected]}>
                  <Text style={[styles.filterText, isSelected && styles.filterTextSelected]}>
                    {item}
                  </Text>
                  {item === 'Unread' && (
                    <Text style={[styles.filterCount, isSelected && styles.filterCountSelected]}>
                      {conversations.filter((conversation) => conversation.unread > 0).length}
                    </Text>
                  )}
                </Pressable>
              );
            })}
          </View>

          <FlashList
            data={visibleConversations}
            estimatedItemSize={82}
            refreshControl={
              <RefreshControl
                refreshing={isRefreshingInbox}
                onRefresh={() => {
                  setIsRefreshingInbox(true);
                  void refreshInbox()
                    .catch((error: unknown) => {
                      showNotice(error instanceof Error ? error.message : 'Could not refresh messages.');
                    })
                    .finally(() => setIsRefreshingInbox(false));
                }}
              />
            }
            keyExtractor={(conversation) => conversation.id}
            onEndReached={() => void loadMoreConversations()}
            onEndReachedThreshold={0.5}
            ListEmptyComponent={
              <FeedbackState
                loading={isLoadingConversations}
                title={
                  isLoadingConversations
                    ? 'Loading messages...'
                    : inboxLoadError
                      ? 'Could not load messages'
                      : 'No conversations yet'
                }
                description={
                  inboxLoadError
                    ? 'Check your connection and try again.'
                    : 'Start a conversation with someone you know.'
                }
                actionLabel={!isLoadingConversations && inboxLoadError ? 'Try again' : undefined}
                onAction={() => {
                  setIsLoadingConversations(true);
                  setInboxLoadError('');
                  setInboxReloadKey((current) => current + 1);
                }}
              />
            }
            ListFooterComponent={isLoadingMoreConversations ? (
              <FeedbackState compact loading title="Loading more conversations..." />
            ) : undefined}
            ListHeaderComponent={
              <>
                {onlineFriends.length > 0 ? (
                  <>
                    <View style={styles.sectionHeader}>
                      <Text style={styles.sectionTitle}>Active now</Text>
                      <Text style={styles.sectionHint}>See who’s around</Text>
                    </View>
                    <ScrollView
                      contentContainerStyle={styles.activeNowList}
                      horizontal
                      showsHorizontalScrollIndicator={false}>
                      {onlineFriends.map((conversation) => (
                        <Pressable
                          accessibilityLabel={`Message ${conversation.name}`}
                          accessibilityRole="button"
                          key={conversation.id}
                          onPress={() => openConversation(conversation.id)}
                          style={styles.activeNowItem}>
                          <View style={styles.activeAvatarWrap}>
                            <ExpoImage
                              source={{ uri: conversation.avatar }}
                              style={styles.activeAvatar}
                              contentFit="cover"
                            />
                            <View style={styles.onlineDot} />
                          </View>
                          <Text numberOfLines={1} style={styles.activeNowName}>
                            {conversation.name.split(' ')[0]}
                          </Text>
                        </Pressable>
                      ))}
                    </ScrollView>
                  </>
                ) : null}
                <View style={styles.sectionHeader}>
                  <Text style={styles.sectionTitle}>Recent chats</Text>
                  <Text style={styles.sectionHint}>{visibleConversations.length}</Text>
                </View>
              </>
            }
            renderItem={({ item }) => (
              <ConversationRow
                conversation={item}
                onPress={() => openConversation(item.id)}
              />
            )}
            showsVerticalScrollIndicator={false}
            style={styles.conversationList}
            contentContainerStyle={styles.conversationListContent}
          />
        </View>
      )}

      {notice ? (
        <View accessibilityLiveRegion="polite" style={styles.notice}>
          <Text style={styles.noticeText}>{notice}</Text>
        </View>
      ) : null}

      {!selectedConversation && !composing && (
        <FeedBottomNav activeTab="Inbox" onNotice={showNotice} />
      )}
    </SafeAreaView>
  );
}

function ConversationRow({
  conversation,
  onPress,
}: {
  conversation: Conversation;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityLabel={`Open conversation with ${conversation.name}`}
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.conversationRow, pressed && styles.rowPressed]}>
      <View style={styles.conversationAvatarWrap}>
        <ExpoImage
          source={{ uri: conversation.avatar }}
          style={styles.conversationAvatar}
          contentFit="cover"
        />
        {conversation.online && <View style={styles.conversationOnlineDot} />}
      </View>
      <View style={styles.conversationCopy}>
        <View style={styles.conversationTitleRow}>
          <Text numberOfLines={1} style={styles.conversationName}>
            {conversation.name}
          </Text>
          <Text style={styles.conversationTime}>{conversation.time}</Text>
        </View>
        <View style={styles.conversationPreviewRow}>
          <Text
            numberOfLines={1}
            style={[
              styles.conversationPreview,
              conversation.unread > 0 && styles.conversationPreviewUnread,
            ]}>
            {conversation.preview}
          </Text>
          {conversation.unread > 0 && (
            <View style={styles.unreadBadge}>
              <Text style={styles.unreadBadgeText}>{conversation.unread}</Text>
            </View>
          )}
          {conversation.request && (
            <View style={styles.requestBadge}>
              <Text style={styles.requestBadgeText}>Request</Text>
            </View>
          )}
        </View>
      </View>
    </Pressable>
  );
}

function MessageAttachmentPreview({
  attachment,
  onOpenImage,
}: {
  attachment: MessageAttachment;
  onOpenImage: (uri: string) => void;
}) {
  const category = getAttachmentCategory(attachment);
  if (category === 'image') {
    return (
      <Pressable
        accessibilityLabel={`View image ${attachment.name} full screen`}
        accessibilityRole="button"
        onPress={() => onOpenImage(attachment.uri)}
        style={styles.attachmentImageContainer}>
        <ExpoImage
          source={{ uri: attachment.uri }}
          style={styles.attachmentImage}
          contentFit="cover"
        />
        <View pointerEvents="none" style={styles.mediaAttachmentBadge}>
          <SymbolView
            name={{ ios: 'photo', android: 'image', web: 'image' }}
            size={13}
            tintColor={colors.white}
          />
          <Text style={styles.mediaAttachmentBadgeText}>
            {formatAttachmentMetadata(attachment)}
          </Text>
        </View>
      </Pressable>
    );
  }

  if (category === 'video') {
    return (
      <View style={styles.videoAttachment}>
        <View style={styles.videoDecorationLarge} />
        <View style={styles.videoDecorationSmall} />
        <View style={styles.videoAttachmentBadge}>
          <Text style={styles.videoAttachmentBadgeText}>VIDEO</Text>
        </View>
        <View style={styles.videoPlayButton}>
          <SymbolView
            name={{ ios: 'play.fill', android: 'play_arrow', web: 'play_arrow' }}
            size={22}
            tintColor={colors.blue}
          />
        </View>
        <View style={styles.videoAttachmentCaption}>
          <Text numberOfLines={1} style={styles.videoAttachmentName}>
            {attachment.name}
          </Text>
          <Text style={styles.videoAttachmentMeta}>
            {formatAttachmentMetadata(attachment)}
          </Text>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.fileAttachment}>
      <View style={styles.fileAttachmentIcon}>
        <SymbolView
          name={{ ios: 'doc.text.fill', android: 'description', web: 'description' }}
          size={21}
          tintColor={colors.blue}
        />
      </View>
      <View style={styles.fileAttachmentDetails}>
        <Text numberOfLines={1} style={styles.fileAttachmentName}>
          {attachment.name}
        </Text>
        <Text style={styles.fileAttachmentType}>
          {formatAttachmentMetadata(attachment)}
        </Text>
      </View>
    </View>
  );
}

function getAttachmentCategory(attachment: MessageAttachment) {
  const mimeType = attachment.mimeType ?? '';
  const extension = attachment.name.split('.').pop()?.toLowerCase();
  const imageExtensions = ['jpg', 'jpeg', 'png', 'gif', 'webp', 'heic', 'avif'];
  const videoExtensions = ['mp4', 'mov', 'm4v', 'webm', '3gp', 'mkv'];

  if (mimeType.startsWith('image/') || imageExtensions.includes(extension ?? '')) return 'image';
  if (mimeType.startsWith('video/') || videoExtensions.includes(extension ?? '')) return 'video';
  return 'document';
}

function formatAttachmentMetadata(attachment: MessageAttachment) {
  const mimeType = attachment.mimeType ?? '';
  const extension = attachment.name.split('.').pop()?.toLowerCase();
  let kind = 'Document';
  if (getAttachmentCategory(attachment) === 'image') {
    kind = 'Photo';
  } else if (getAttachmentCategory(attachment) === 'video') {
    kind = 'Video';
  } else if (mimeType === 'application/pdf' || extension === 'pdf') {
    kind = 'PDF';
  } else {
    const fileExtension = attachment.name.match(/\.([a-z0-9]{1,6})$/i)?.[1];
    if (fileExtension) kind = `${fileExtension.toUpperCase()} file`;
  }

  const size = formatFileSize(attachment.size);
  return size ? `${kind} · ${size}` : kind;
}

function formatFileSize(size?: number) {
  if (size === undefined) return '';
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

const styles = createThemeAwareStyles(StyleSheet.create({
  safeArea: {
    flex: 1,
    width: '100%',
    maxWidth: 560,
    alignSelf: 'center',
    backgroundColor: colors.background,
  },
  chatSafeArea: {
    backgroundColor: colors.white,
  },
  screen: {
    flex: 1,
    paddingHorizontal: 20,
  },
  inboxHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 16,
    paddingBottom: 18,
  },
  screenTitle: {
    color: colors.ink,
    fontSize: 26,
    fontWeight: '800',
    letterSpacing: -0.5,
  },
  screenSubtitle: {
    marginTop: 4,
    color: colors.muted,
    fontSize: 12,
  },
  composeButton: {
    width: 43,
    height: 43,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 22,
    backgroundColor: colors.blue,
    shadowColor: '#153F86',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.18,
    shadowRadius: 8,
    elevation: 3,
  },
  searchBox: {
    minHeight: 46,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 15,
    backgroundColor: colors.white,
  },
  searchInput: {
    flex: 1,
    minHeight: 42,
    paddingVertical: 0,
    color: colors.ink,
    fontSize: 13,
  },
  clearSearch: {
    padding: 4,
  },
  filterRow: {
    flexDirection: 'row',
    gap: 9,
    paddingTop: 16,
    paddingBottom: 6,
  },
  filterChip: {
    minHeight: 33,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    borderRadius: 18,
    backgroundColor: '#E9EEF6',
  },
  filterChipSelected: {
    backgroundColor: colors.blue,
  },
  filterText: {
    color: '#66758D',
    fontSize: 11,
    fontWeight: '600',
  },
  filterTextSelected: {
    color: colors.white,
  },
  filterCount: {
    color: '#66758D',
    fontSize: 10,
    fontWeight: '700',
  },
  filterCountSelected: {
    color: colors.white,
  },
  conversationList: {
    flex: 1,
  },
  conversationListContent: {
    paddingBottom: 112,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 18,
    marginBottom: 11,
  },
  sectionTitle: {
    color: colors.ink,
    fontSize: 14,
    fontWeight: '700',
  },
  sectionHint: {
    color: colors.muted,
    fontSize: 10,
  },
  activeNowList: {
    gap: 17,
    paddingBottom: 3,
  },
  activeNowItem: {
    width: 58,
    alignItems: 'center',
  },
  activeAvatarWrap: {
    position: 'relative',
    width: 54,
    height: 54,
  },
  activeAvatar: {
    width: 54,
    height: 54,
    borderWidth: 2,
    borderColor: colors.white,
    borderRadius: 27,
  },
  onlineDot: {
    position: 'absolute',
    right: 0,
    bottom: 1,
    width: 13,
    height: 13,
    borderWidth: 2,
    borderColor: colors.background,
    borderRadius: 7,
    backgroundColor: colors.green,
  },
  activeNowName: {
    maxWidth: 58,
    marginTop: 6,
    color: '#5D6A80',
    fontSize: 10,
  },
  conversationRow: {
    minHeight: 78,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#E9EEF5',
  },
  rowPressed: {
    opacity: 0.76,
  },
  conversationAvatarWrap: {
    position: 'relative',
  },
  conversationAvatar: {
    width: 54,
    height: 54,
    borderRadius: 27,
    backgroundColor: '#E6EBF2',
  },
  conversationOnlineDot: {
    position: 'absolute',
    right: 0,
    bottom: 0,
    width: 13,
    height: 13,
    borderWidth: 2,
    borderColor: colors.background,
    borderRadius: 7,
    backgroundColor: colors.green,
  },
  conversationCopy: {
    flex: 1,
    gap: 6,
  },
  conversationTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  conversationName: {
    flex: 1,
    color: colors.ink,
    fontSize: 13,
    fontWeight: '700',
  },
  conversationTime: {
    color: '#98A3B4',
    fontSize: 10,
  },
  conversationPreviewRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  conversationPreview: {
    flex: 1,
    color: colors.muted,
    fontSize: 11,
  },
  conversationPreviewUnread: {
    color: '#43516A',
    fontWeight: '600',
  },
  unreadBadge: {
    minWidth: 19,
    height: 19,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 5,
    borderRadius: 10,
    backgroundColor: colors.blue,
  },
  unreadBadgeText: {
    color: colors.white,
    fontSize: 9,
    fontWeight: '700',
  },
  requestBadge: {
    paddingHorizontal: 7,
    paddingVertical: 4,
    borderRadius: 9,
    backgroundColor: '#FFF4E7',
  },
  requestBadgeText: {
    color: '#AD6A19',
    fontSize: 9,
    fontWeight: '600',
  },
  composeHeader: {
    minHeight: 58,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 12,
  },
  composeTitle: {
    color: colors.ink,
    fontSize: 18,
    fontWeight: '700',
  },
  composeSectionTitle: {
    marginTop: 24,
    marginBottom: 7,
    color: '#8997AD',
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.7,
  },
  searchingPeople: {
    paddingVertical: 18,
    color: colors.muted,
    fontSize: 12,
    textAlign: 'center',
  },
  chatScreen: {
    flex: 1,
    backgroundColor: colors.background,
  },
  chatHeader: {
    minHeight: 64,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    backgroundColor: colors.white,
  },
  iconButton: {
    width: 38,
    height: 42,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chatHeaderAvatar: {
    width: 40,
    height: 40,
    marginLeft: 1,
    borderRadius: 20,
  },
  chatHeaderDetails: {
    flex: 1,
    marginLeft: 3,
  },
  chatHeaderName: {
    color: colors.ink,
    fontSize: 13,
    fontWeight: '700',
  },
  chatHeaderStatus: {
    marginTop: 3,
    color: colors.green,
    fontSize: 10,
  },
  messageThread: {
    flexGrow: 1,
    justifyContent: 'flex-end',
    gap: 12,
    paddingHorizontal: 16,
    paddingTop: 24,
    paddingBottom: 18,
  },
  messageScroll: {
    flex: 1,
  },
  todayDivider: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    marginBottom: 12,
  },
  todayDividerLine: {
    flex: 1,
    height: 1,
    backgroundColor: '#E5EAF1',
  },
  todayLabel: {
    color: '#9AA5B5',
    fontSize: 9,
    fontWeight: '700',
    letterSpacing: 0.8,
  },
  messageRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 7,
  },
  messageRowMine: {
    justifyContent: 'flex-end',
  },
  messageRowTheirs: {
    justifyContent: 'flex-start',
  },
  messageAvatar: {
    width: 25,
    height: 25,
    marginBottom: 2,
    borderRadius: 13,
  },
  messageBubble: {
    maxWidth: '82%',
    paddingHorizontal: 13,
    paddingTop: 10,
    paddingBottom: 7,
    borderRadius: 17,
  },
  messageBubbleMine: {
    borderBottomRightRadius: 5,
    backgroundColor: colors.blue,
  },
  messageBubbleTheirs: {
    borderBottomLeftRadius: 5,
    backgroundColor: colors.white,
  },
  messageText: {
    color: colors.ink,
    fontSize: 12,
    lineHeight: 18,
  },
  messageTextMine: {
    color: colors.white,
  },
  messageTextAfterAttachment: {
    marginTop: 8,
  },
  attachmentImageContainer: {
    width: 220,
    marginTop: 8,
    height: 150,
    position: 'relative',
    overflow: 'hidden',
    borderRadius: 14,
    backgroundColor: '#DDE4EE',
  },
  attachmentImage: {
    width: '100%',
    height: '100%',
    backgroundColor: '#DDE4EE',
  },
  mediaAttachmentBadge: {
    position: 'absolute',
    left: 9,
    bottom: 9,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 6,
    borderRadius: 14,
    backgroundColor: 'rgba(12, 24, 42, 0.72)',
  },
  mediaAttachmentBadgeText: {
    color: colors.white,
    fontSize: 9,
    fontWeight: '700',
  },
  fileAttachment: {
    width: 220,
    minHeight: 72,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 8,
    padding: 10,
    borderWidth: 1,
    borderColor: '#E5EAF1',
    borderRadius: 14,
    backgroundColor: '#F7F9FC',
  },
  fileAttachmentIcon: {
    width: 42,
    height: 42,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 12,
    backgroundColor: '#EEF4FF',
  },
  fileAttachmentDetails: {
    flex: 1,
    minWidth: 0,
  },
  fileAttachmentName: {
    color: colors.ink,
    fontSize: 11,
    fontWeight: '700',
  },
  fileAttachmentType: {
    marginTop: 4,
    color: colors.muted,
    fontSize: 9.5,
  },
  videoAttachment: {
    width: 220,
    height: 150,
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 8,
    overflow: 'hidden',
    borderRadius: 14,
    backgroundColor: '#172B4A',
  },
  videoDecorationLarge: {
    width: 150,
    height: 150,
    position: 'absolute',
    top: -43,
    right: -25,
    borderRadius: 75,
    backgroundColor: '#294A77',
  },
  videoDecorationSmall: {
    width: 102,
    height: 102,
    position: 'absolute',
    bottom: -50,
    left: -18,
    borderRadius: 51,
    backgroundColor: '#223F68',
  },
  videoAttachmentBadge: {
    position: 'absolute',
    top: 9,
    left: 10,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 10,
    backgroundColor: 'rgba(255,255,255,0.16)',
  },
  videoAttachmentBadgeText: {
    color: colors.white,
    fontSize: 8,
    fontWeight: '800',
    letterSpacing: 0.7,
  },
  videoPlayButton: {
    width: 44,
    height: 44,
    position: 'absolute',
    top: 45,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 22,
    backgroundColor: colors.white,
  },
  videoAttachmentCaption: {
    position: 'absolute',
    right: 0,
    bottom: 0,
    left: 0,
    paddingHorizontal: 10,
    paddingTop: 18,
    paddingBottom: 8,
    backgroundColor: 'rgba(7, 17, 32, 0.58)',
  },
  videoAttachmentName: {
    color: colors.white,
    fontSize: 10,
    fontWeight: '700',
  },
  videoAttachmentMeta: {
    marginTop: 3,
    color: '#D3DFEF',
    fontSize: 8.5,
  },
  fullScreenImageViewer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#05070B',
  },
  fullScreenImage: {
    width: '100%',
    height: '100%',
  },
  imageViewerClose: {
    width: 42,
    height: 42,
    position: 'absolute',
    top: 50,
    right: 18,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 21,
    backgroundColor: 'rgba(27, 38, 56, 0.88)',
  },
  messageMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 3,
    marginTop: 4,
  },
  messageTime: {
    color: '#9AA5B5',
    fontSize: 9,
  },
  messageTimeMine: {
    color: '#D7E5FF',
  },
  composer: {
    minHeight: 68,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    backgroundColor: colors.white,
  },
  emojiPicker: {
    paddingHorizontal: 15,
    paddingTop: 8,
    paddingBottom: 10,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    backgroundColor: colors.white,
  },
  emojiPickerHeader: {
    minHeight: 30,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 3,
  },
  emojiPickerTitle: {
    color: colors.ink,
    fontSize: 11,
    fontWeight: '700',
  },
  emojiPickerClose: {
    width: 30,
    height: 30,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emojiGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
  },
  emojiButton: {
    width: 36,
    height: 35,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emojiText: {
    fontSize: 22,
  },
  composerIcon: {
    width: 34,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  composerInputWrap: {
    minHeight: 42,
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: 8,
    paddingRight: 4,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: '#E6EBF2',
    backgroundColor: '#F1F4F8',
  },
  composerInputRow: {
    minHeight: 38,
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  composerAttachmentStrip: {
    height: 38,
    flexGrow: 0,
    flexShrink: 0,
  },
  composerAttachmentStripContent: {
    alignItems: 'center',
    gap: 6,
  },
  composerAttachmentPreview: {
    width: 32,
    height: 32,
    position: 'relative',
  },
  composerAttachmentThumbnail: {
    width: 32,
    height: 32,
    borderRadius: 8,
  },
  composerAttachmentDocument: {
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 8,
    backgroundColor: '#E6EEFC',
  },
  composerVideoIcon: {
    backgroundColor: '#294A77',
  },
  composerRemovePreview: {
    width: 15,
    height: 15,
    position: 'absolute',
    top: -4,
    right: -4,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#E6EBF2',
    backgroundColor: colors.white,
  },
  composerInput: {
    flex: 1,
    minWidth: 0,
    minHeight: 40,
    paddingVertical: 0,
    color: colors.ink,
    fontSize: 12,
  },
  composerEmoji: {
    width: 34,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendButton: {
    width: 38,
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 20,
    backgroundColor: colors.blue,
  },
  sendButtonDisabled: {
    backgroundColor: '#A8BCE0',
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
