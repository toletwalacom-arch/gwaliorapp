import { useEffect, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { FlashList } from '@shopify/flash-list';
import { SymbolView } from 'expo-symbols';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAppColorScheme } from '@/hooks/app-theme';
import {
  addPostComment,
  fetchPostComments,
  fetchPostLikers,
  type PostComment,
  type PostLiker,
} from '@/lib/post-engagement';
import { supabase } from '@/lib/supabase';

type PostEngagementSheetProps = {
  postId: string;
  mode: 'comments' | 'likes';
  visible: boolean;
  onClose: () => void;
  onChanged?: () => void;
};

function formatCommentTime(createdAt: string) {
  const minutes = Math.max(0, Math.floor((Date.now() - new Date(createdAt).getTime()) / 60_000));
  if (!Number.isFinite(minutes)) return '';
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

export function PostEngagementSheet({
  postId,
  mode,
  visible,
  onClose,
  onChanged,
}: PostEngagementSheetProps) {
  const insets = useSafeAreaInsets();
  const isDark = useAppColorScheme() === 'dark';
  const [comments, setComments] = useState<PostComment[]>([]);
  const [likers, setLikers] = useState<PostLiker[]>([]);
  const [draft, setDraft] = useState('');
  const [error, setError] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const textColor = isDark ? '#FFFFFF' : '#17243A';
  const mutedColor = isDark ? '#A6A6A6' : '#77849A';

  useEffect(() => {
    if (!visible) return;
    let active = true;
    setIsLoading(true);
    setError('');

    async function loadEngagement() {
      try {
        if (mode === 'comments') {
          const loadedComments = await fetchPostComments(postId);
          if (active) setComments(loadedComments);
        } else {
          const loadedLikers = await fetchPostLikers(postId);
          if (active) setLikers(loadedLikers);
        }
      } catch (loadError) {
        if (active) {
          setError(loadError instanceof Error ? loadError.message : 'Could not load post activity.');
        }
      } finally {
        if (active) setIsLoading(false);
      }
    }

    void loadEngagement();
    return () => {
      active = false;
    };
  }, [mode, postId, reloadKey, visible]);

  useEffect(() => {
    if (!visible || mode !== 'comments') return;
    const channel = supabase
      .channel(`post-comments:${postId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'post_comments',
          filter: `post_id=eq.${postId}`,
        },
        () => setReloadKey((current) => current + 1),
      )
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [mode, postId, visible]);

  async function submitComment() {
    const body = draft.trim();
    if (!body || isSubmitting) return;

    setIsSubmitting(true);
    setError('');
    try {
      await addPostComment(postId, body);
      setDraft('');
      onChanged?.();
      setReloadKey((current) => current + 1);
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : 'Could not add your comment.');
    } finally {
      setIsSubmitting(false);
    }
  }

  if (!visible) return null;

  return (
    <View style={styles.overlay}>
      <Pressable
        accessibilityLabel="Close post activity"
        onPress={onClose}
        style={styles.backdrop}
      />
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={styles.keyboard}>
        <View
          style={[
            styles.sheet,
            {
              backgroundColor: isDark ? '#1C1C1C' : '#FFFFFF',
              paddingBottom: Math.max(14, insets.bottom),
            },
          ]}>
          <View style={styles.header}>
            <View>
              <Text style={[styles.title, { color: textColor }]}>
                {mode === 'comments' ? 'Comments' : 'Likes'}
              </Text>
              <Text style={[styles.subtitle, { color: mutedColor }]}>
                {mode === 'comments' ? comments.length : likers.length}
              </Text>
            </View>
            <Pressable
              accessibilityLabel="Close"
              accessibilityRole="button"
              onPress={onClose}
              style={[styles.closeButton, { backgroundColor: isDark ? '#292929' : '#EEF2F8' }]}>
              <SymbolView
                name={{ ios: 'xmark', android: 'close', web: 'close' }}
                size={17}
                tintColor={textColor}
              />
            </Pressable>
          </View>

          {error ? <Text accessibilityLiveRegion="polite" style={styles.error}>{error}</Text> : null}
          {mode === 'comments' ? (
            <>
              <FlashList
                data={comments}
                estimatedItemSize={88}
                keyExtractor={(comment) => comment.id}
                keyboardShouldPersistTaps="handled"
                ListEmptyComponent={
                  <Text style={[styles.empty, { color: mutedColor }]}>
                    {isLoading ? 'Loading comments...' : 'No comments yet. Start the conversation.'}
                  </Text>
                }
                renderItem={({ item }) => (
                  <View style={styles.row}>
                    <View style={[styles.avatar, { backgroundColor: isDark ? '#353535' : '#E5ECF5' }]}>
                      <Text style={[styles.avatarText, { color: textColor }]}>
                        {item.author.slice(0, 1).toUpperCase()}
                      </Text>
                    </View>
                    <View style={styles.copy}>
                      <Text style={[styles.meta, { color: mutedColor }]}>
                        <Text style={[styles.name, { color: textColor }]}>{item.author}</Text>
                        {'  '}{item.handle} · {formatCommentTime(item.createdAt)}
                      </Text>
                      <Text style={[styles.comment, { color: textColor }]}>{item.body}</Text>
                    </View>
                  </View>
                )}
                showsVerticalScrollIndicator={false}
                style={styles.list}
              />
              <View style={[styles.inputRow, { borderColor: isDark ? '#353535' : '#E5ECF5' }]}>
                <TextInput
                  accessibilityLabel="Write a comment"
                  editable={!isSubmitting}
                  maxLength={2000}
                  multiline
                  onChangeText={setDraft}
                  onSubmitEditing={() => void submitComment()}
                  placeholder="Write a comment..."
                  placeholderTextColor={mutedColor}
                  returnKeyType="send"
                  style={[styles.input, { color: textColor }]}
                  value={draft}
                />
                <Pressable
                  accessibilityLabel="Send comment"
                  accessibilityRole="button"
                  disabled={!draft.trim() || isSubmitting}
                  onPress={() => void submitComment()}
                  style={styles.sendButton}>
                  <SymbolView
                    name={{ ios: 'paperplane.fill', android: 'send', web: 'send' }}
                    size={18}
                    tintColor={!draft.trim() || isSubmitting ? mutedColor : '#246BDE'}
                  />
                </Pressable>
              </View>
            </>
          ) : (
            <FlashList
              data={likers}
              estimatedItemSize={72}
              keyExtractor={(liker) => liker.userId}
              ListEmptyComponent={
                <Text style={[styles.empty, { color: mutedColor }]}>
                  {isLoading ? 'Loading likes...' : 'No likes yet.'}
                </Text>
              }
              renderItem={({ item }) => (
                <View style={styles.row}>
                  <View style={[styles.avatar, { backgroundColor: isDark ? '#353535' : '#E5ECF5' }]}>
                    <Text style={[styles.avatarText, { color: textColor }]}>
                      {item.name.slice(0, 1).toUpperCase()}
                    </Text>
                  </View>
                  <View style={styles.copy}>
                    <Text style={[styles.name, { color: textColor }]}>{item.name}</Text>
                    <Text style={[styles.meta, { color: mutedColor }]}>{item.handle}</Text>
                  </View>
                  <SymbolView
                    name={{ ios: 'heart.fill', android: 'favorite', web: 'favorite' }}
                    size={18}
                    tintColor="#FF4568"
                  />
                </View>
              )}
              showsVerticalScrollIndicator={false}
              style={styles.list}
            />
          )}
        </View>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 100,
    justifyContent: 'flex-end',
  },
  backdrop: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(0,0,0,0.5)',
  },
  keyboard: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  sheet: {
    maxHeight: '72%',
    minHeight: 300,
    paddingTop: 16,
    paddingHorizontal: 18,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: 13,
  },
  title: {
    fontSize: 17,
    fontWeight: '700',
  },
  subtitle: {
    marginTop: 2,
    fontSize: 12,
  },
  closeButton: {
    width: 34,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 18,
  },
  list: {
    flex: 1,
    marginBottom: 10,
  },
  empty: {
    paddingVertical: 28,
    textAlign: 'center',
    fontSize: 13,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    paddingVertical: 9,
  },
  avatar: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 18,
  },
  avatarText: {
    fontSize: 14,
    fontWeight: '700',
  },
  copy: {
    flex: 1,
  },
  meta: {
    fontSize: 11,
  },
  name: {
    fontSize: 13,
    fontWeight: '700',
  },
  comment: {
    marginTop: 4,
    fontSize: 13,
    lineHeight: 18,
  },
  inputRow: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 16,
    paddingLeft: 12,
  },
  input: {
    flex: 1,
    maxHeight: 90,
    paddingVertical: 10,
    fontSize: 14,
  },
  sendButton: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  error: {
    paddingBottom: 8,
    color: '#D94F4F',
    fontSize: 12,
  },
});
