import { useCallback, useEffect, useRef, useState } from 'react';
import {
  BackHandler,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import { File } from 'expo-file-system';
import * as DocumentPicker from 'expo-document-picker';
import * as Location from 'expo-location';
import { SymbolView } from 'expo-symbols';
import { ImageCropSheet } from '@/components/image-crop-sheet';
import { PostVideo } from '@/components/post-video';
import { publishPost as savePost, type PostMediaFile, type PostVisibility } from '@/lib/posts';
import { supabase } from '@/lib/supabase';

type PostComposerProps = {
  visible: boolean;
  onClose: () => void;
  onPublished: () => void;
  topOffset: number;
};

type AudienceUser = {
  id: string;
  full_name: string;
  username: string;
};

type LocationPoint = {
  latitude: number;
  longitude: number;
} | null;

type Audience = PostVisibility;
type ComposerStep = 'select' | 'preview' | 'details';

const maxMedia = 10;

const audienceOptions: { value: Audience; title: string; description: string }[] = [
  { value: 'all', title: 'For all', description: 'Anyone can see this post' },
  { value: 'friends', title: 'Friends only', description: 'Share with your friends' },
  { value: 'private', title: 'For me', description: 'Only you can see this post' },
  { value: 'selected', title: 'Specify users', description: 'Choose up to 10 people' },
];

export function PostComposer({ visible, onClose, onPublished, topOffset }: PostComposerProps) {
  const [caption, setCaption] = useState('');
  const [media, setMedia] = useState<PostMediaFile[]>([]);
  const [previewIndex, setPreviewIndex] = useState(0);
  const [step, setStep] = useState<ComposerStep>('select');
  const [editingImage, setEditingImage] = useState<PostMediaFile | null>(null);
  const [audience, setAudience] = useState<Audience>('all');
  const [selectedUsers, setSelectedUsers] = useState<string[]>([]);
  const [audienceUsers, setAudienceUsers] = useState<AudienceUser[]>([]);
  const [isLoadingUsers, setIsLoadingUsers] = useState(false);
  const [audienceLoadError, setAudienceLoadError] = useState('');
  const [userSearch, setUserSearch] = useState('');
  const [isUserPickerVisible, setIsUserPickerVisible] = useState(false);
  const [includeLocation, setIncludeLocation] = useState(false);
  const [location, setLocation] = useState<LocationPoint>(null);
  const [allowBookmarks, setAllowBookmarks] = useState(true);
  const [message, setMessage] = useState('');
  const [isPublishing, setIsPublishing] = useState(false);
  const pickerAttemptedRef = useRef(false);

  const chooseMedia = useCallback(async () => {
    setMessage('');
    try {
      let selectedAssets: { uri: string; name: string; mimeType?: string; size?: number }[];
      if (Platform.OS === 'web') {
        const result = await DocumentPicker.getDocumentAsync({
          type: ['image/*', 'video/*'],
          multiple: true,
          copyToCacheDirectory: true,
        });
        if (result.canceled) return;
        selectedAssets = result.assets.map((asset) => ({
          uri: asset.uri,
          name: asset.name,
          mimeType: asset.mimeType,
          size: asset.size,
        }));
      } else {
        const result = await File.pickFileAsync({
          mimeTypes: ['image/*', 'video/*'],
          multipleFiles: true,
        });
        if (result.canceled) return;
        selectedAssets = result.result.map((file) => ({
          uri: file.uri,
          name: file.name,
          mimeType: file.type,
          size: file.size,
        }));
      }

      const availableSlots = maxMedia - media.length;
      const supportedMedia = selectedAssets.filter(
        (asset): asset is typeof asset & { mimeType: string } =>
          typeof asset.mimeType === 'string' && /^(image|video)\//.test(asset.mimeType),
      );
      const additions: PostMediaFile[] = supportedMedia
        .filter((asset) => !media.some((existing) => existing.uri === asset.uri))
        .slice(0, availableSlots)
        .map((asset) => ({
          uri: asset.uri,
          name: asset.name,
          mimeType: asset.mimeType,
          size: asset.size,
        }));
      if (additions.length) {
        setMedia((current) => [...current, ...additions]);
        const nextPreviewIndex = media.length;
        setPreviewIndex(nextPreviewIndex);
        setStep('preview');
        setEditingImage(additions.find((item) => item.mimeType.startsWith('image/')) ?? null);
      }
      if (supportedMedia.length < selectedAssets.length) {
        setMessage('Some selected files are not supported.');
      } else if (supportedMedia.length > availableSlots) {
        setMessage(`You can add up to ${maxMedia} media files.`);
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Unable to open your media files.');
    }
  }, [media]);

  function removeMedia(uri: string) {
    const removedIndex = media.findIndex((item) => item.uri === uri);
    const remaining = media.filter((item) => item.uri !== uri);
    setMedia(remaining);
    if (!remaining.length) {
      setPreviewIndex(0);
      setStep('select');
    } else if (previewIndex > removedIndex) {
      setPreviewIndex(previewIndex - 1);
    } else if (previewIndex === removedIndex) {
      setPreviewIndex(Math.min(removedIndex, remaining.length - 1));
    }
  }

  function applyImageCrop(uri: string) {
    if (!editingImage) return;
    const baseName = editingImage.name.replace(/\.[^/.]+$/, '') || 'image';
    const croppedFile = new File(uri);
    setMedia((current) =>
      current.map((item) =>
        item.uri === editingImage.uri
          ? {
              ...item,
              uri,
              name: `${baseName}-cropped.jpg`,
              mimeType: 'image/jpeg',
              size: croppedFile.size ?? undefined,
            }
          : item,
      ),
    );
    setEditingImage(null);
    setMessage('Image framing adjusted.');
  }

  function toggleUser(userId: string) {
    setSelectedUsers((current) => {
      if (current.includes(userId)) return current.filter((id) => id !== userId);
      if (current.length >= 10) {
        setMessage('You can select up to 10 people.');
        return current;
      }
      return [...current, userId];
    });
  }

  function closeComposer() {
    setCaption('');
    setMedia([]);
    setPreviewIndex(0);
    setStep('select');
    setAudience('all');
    setSelectedUsers([]);
    setAudienceUsers([]);
    setAudienceLoadError('');
    setUserSearch('');
    setIsUserPickerVisible(false);
    setIncludeLocation(false);
    setLocation(null);
    setAllowBookmarks(true);
    setMessage('');
    pickerAttemptedRef.current = false;
    onClose();
  }

  useEffect(() => {
    if (!visible || pickerAttemptedRef.current) return;
    pickerAttemptedRef.current = true;
    void chooseMedia();
  }, [chooseMedia, visible]);

  useEffect(() => {
    if (!visible) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (isPublishing) return true;
      closeComposer();
      return true;
    });
    return () => subscription.remove();
  }, [visible, isPublishing]);

  useEffect(() => {
    if (!isUserPickerVisible) return;
    let isMounted = true;

    async function loadAudienceUsers() {
      setIsLoadingUsers(true);
      setAudienceLoadError('');
      try {
        const { data: { user }, error: userError } = await supabase.auth.getUser();
        if (userError) throw userError;
        if (!user) throw new Error('Sign in to choose post viewers.');

        const { data, error } = await supabase
          .from('profiles')
          .select('id, full_name, username')
          .neq('id', user.id)
          .order('full_name', { ascending: true })
          .limit(100);
        if (error) throw error;
        if (isMounted) setAudienceUsers(data ?? []);
      } catch (error) {
        if (isMounted) {
          setAudienceLoadError(error instanceof Error ? error.message : 'Unable to load users.');
        }
      } finally {
        if (isMounted) setIsLoadingUsers(false);
      }
    }

    void loadAudienceUsers();
    return () => {
      isMounted = false;
    };
  }, [isUserPickerVisible]);

  async function toggleLocation(enabled: boolean) {
    setMessage('');
    if (!enabled) {
      setIncludeLocation(false);
      setLocation(null);
      return;
    }

    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (permission.status !== 'granted') {
        setMessage('Location permission is needed to add your location.');
        return;
      }
      const position = await Location.getCurrentPositionAsync({});
      setLocation({
        latitude: position.coords.latitude,
        longitude: position.coords.longitude,
      });
      setIncludeLocation(true);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Unable to get your location.');
    }
  }

  async function publishPost() {
    if (isPublishing) return;
    if (!caption.trim() && media.length === 0) {
      setMessage('Add a caption or media before publishing.');
      return;
    }
    if (audience === 'selected' && selectedUsers.length === 0) {
      setMessage('Choose at least one person for this post.');
      return;
    }
    setMessage('');
    setIsPublishing(true);
    try {
      await savePost({
        body: caption.trim(),
        media,
        visibility: audience,
        audienceUserIds: selectedUsers,
        latitude: location?.latitude ?? null,
        longitude: location?.longitude ?? null,
        allowBookmarks,
      });
      closeComposer();
      onPublished();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Unable to publish your post.');
    } finally {
      setIsPublishing(false);
    }
  }

  const canPublish = !isPublishing && Boolean(caption.trim() || media.length);
  const visibleUsers = audienceUsers.filter((user) =>
    `${user.full_name} ${user.username}`.toLowerCase().includes(userSearch.trim().toLowerCase()),
  );

  if (!visible || topOffset <= 0) return null;

  return (
    <View style={[styles.overlay, { top: topOffset }]}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={styles.flex}>
        <View style={styles.sheet}>
          <ScrollView
            contentContainerStyle={styles.content}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            style={styles.contentScroll}>
            {step === 'details' ? (
              <>
            <TextInput
              accessibilityLabel="Text of the post"
              maxLength={500}
              multiline
              onChangeText={(text) => {
                setCaption(text);
                setMessage('');
              }}
              placeholder="Write a caption... Add hashtags here"
              placeholderTextColor={colors.muted}
              style={styles.captionInput}
              textAlignVertical="top"
              value={caption}
            />

            <View style={styles.sectionHeading}>
              <View>
                <Text style={styles.sectionTitle}>Add media</Text>
                <Text style={styles.sectionDescription}>Add photos or videos to your post.</Text>
              </View>
              <Text style={styles.mediaCount}>{media.length}/{maxMedia}</Text>
            </View>
            <ScrollView horizontal contentContainerStyle={styles.mediaRow} showsHorizontalScrollIndicator={false}>
              <Pressable
                accessibilityLabel="Add media"
                accessibilityRole="button"
                disabled={media.length >= maxMedia}
                onPress={() => void chooseMedia()}
                style={[styles.addMediaButton, media.length >= maxMedia && styles.disabled]}>
                <Text style={styles.addMediaPlus}>+</Text>
              </Pressable>
              {media.map((item) => {
                const kind = item.mimeType?.split('/')[0];
                return (
                  <View key={item.uri} style={styles.mediaThumbnailWrap}>
                    {kind === 'image' ? (
                      <>
                        <ExpoImage contentFit="cover" source={{ uri: item.uri }} style={styles.mediaThumbnail} />
                        <Pressable
                          accessibilityLabel={`Adjust framing for ${item.name}`}
                          accessibilityRole="button"
                          onPress={() => setEditingImage(item)}
                          style={styles.adjustMediaButton}>
                          <SymbolView
                            name={{ ios: 'crop', android: 'crop', web: 'crop' }}
                            size={13}
                            tintColor="#FFFFFF"
                          />
                        </Pressable>
                      </>
                    ) : (
                      <View style={[styles.mediaThumbnail, styles.mediaFileThumbnail]}>
                        <SymbolView
                          name={kind === 'video'
                            ? { ios: 'video', android: 'videocam', web: 'videocam' }
                            : { ios: 'music.note', android: 'music_note', web: 'music_note' }}
                          size={22}
                          tintColor={colors.blue}
                        />
                        <Text numberOfLines={1} style={styles.mediaFileName}>{item.name}</Text>
                      </View>
                    )}
                    <Pressable
                      accessibilityLabel={`Remove ${item.name}`}
                      accessibilityRole="button"
                      onPress={() => removeMedia(item.uri)}
                      style={styles.removeMediaButton}>
                      <Text style={styles.removeMediaText}>×</Text>
                    </Pressable>
                  </View>
                );
              })}
            </ScrollView>

            <View style={styles.sectionHeading}>
              <View>
                <Text style={styles.sectionTitle}>Visibility</Text>
                <Text style={styles.sectionDescription}>Choose who can see your post</Text>
              </View>
            </View>
            <View style={styles.audienceCard}>
              {audienceOptions.map((option) => (
                <View key={option.value}>
                  <Pressable
                    accessibilityRole="radio"
                    accessibilityState={{ selected: audience === option.value }}
                    onPress={() => {
                      setAudience(option.value);
                      if (option.value === 'selected') setIsUserPickerVisible(true);
                    }}
                    style={styles.audienceOption}>
                    <View style={[styles.radio, audience === option.value && styles.radioSelected]}>
                      {audience === option.value ? <View style={styles.radioDot} /> : null}
                    </View>
                    <View style={styles.audienceCopy}>
                      <Text style={styles.audienceTitle}>{option.title}</Text>
                      <Text style={styles.audienceDescription}>
                        {option.value === 'selected' && selectedUsers.length
                          ? `${selectedUsers.length} people selected`
                          : option.description}
                      </Text>
                    </View>
                    {option.value === 'selected' ? (
                      <Pressable
                        accessibilityLabel="Select people for this post"
                        accessibilityRole="button"
                        onPress={() => {
                          setAudience('selected');
                          setIsUserPickerVisible(true);
                        }}>
                        <Text style={styles.setUsers}>Set users ›</Text>
                      </Pressable>
                    ) : null}
                  </Pressable>
                  {option.value !== 'selected' ? <View style={styles.audienceDivider} /> : null}
                </View>
              ))}
            </View>

            <View style={styles.toggleCard}>
              <View style={styles.toggleRow}>
                <View style={styles.toggleIcon}>
                  <SymbolView name={{ ios: 'location', android: 'location_on', web: 'location_on' }} size={15} tintColor={colors.muted} />
                </View>
                <Text style={styles.toggleLabel}>Use geolocation</Text>
                <Switch
                  disabled={isPublishing}
                  onValueChange={(enabled) => void toggleLocation(enabled)}
                  thumbColor={colors.panel}
                  trackColor={{ false: '#D8DEE8', true: colors.purple }}
                  value={includeLocation}
                />
              </View>
              <View style={styles.toggleDivider} />
              <View style={styles.toggleRow}>
                <View style={styles.toggleIcon}>
                  <SymbolView name={{ ios: 'bookmark', android: 'bookmark_border', web: 'bookmark_border' }} size={15} tintColor={colors.muted} />
                </View>
                <Text style={styles.toggleLabel}>Allow adding to bookmarks</Text>
                <Switch
                  disabled={isPublishing}
                  onValueChange={setAllowBookmarks}
                  thumbColor={colors.panel}
                  trackColor={{ false: '#D8DEE8', true: colors.purple }}
                  value={allowBookmarks}
                />
              </View>
            </View>

            {message ? (
              <Text accessibilityLiveRegion="polite" style={styles.message}>{message}</Text>
            ) : null}
              </>
            ) : step === 'preview' ? (
              <>
                <View style={styles.previewHeader}>
                  <Text style={styles.previewTitle}>Preview your post</Text>
                  <Text style={styles.sectionDescription}>Select a photo or video to preview it.</Text>
                </View>
                {media[previewIndex] ? (
                  <View style={styles.previewFrame}>
                    {media[previewIndex].mimeType.startsWith('video/') ? (
                      <PostVideo
                        active
                        muted
                        uri={media[previewIndex].uri}
                        style={styles.previewMedia}
                      />
                    ) : (
                      <ExpoImage
                        contentFit="contain"
                        source={{ uri: media[previewIndex].uri }}
                        style={styles.previewMedia}
                      />
                    )}
                    {media[previewIndex].mimeType.startsWith('image/') ? (
                      <Pressable
                        accessibilityLabel="Adjust photo preview"
                        accessibilityRole="button"
                        onPress={() => setEditingImage(media[previewIndex])}
                        style={styles.previewAdjustButton}>
                        <SymbolView name={{ ios: 'crop', android: 'crop', web: 'crop' }} size={16} tintColor="#FFFFFF" />
                        <Text style={styles.previewAdjustText}>Adjust</Text>
                      </Pressable>
                    ) : null}
                  </View>
                ) : (
                  <View style={[styles.previewFrame, styles.emptyPreview]}>
                    <Text style={styles.emptyPreviewText}>Choose photos or videos to continue.</Text>
                  </View>
                )}
                <View style={styles.previewControls}>
                  <Text style={styles.mediaCount}>{media.length}/{maxMedia} selected</Text>
                  <Pressable
                    accessibilityRole="button"
                    disabled={media.length >= maxMedia}
                    onPress={() => void chooseMedia()}
                    style={[styles.secondaryButton, media.length >= maxMedia && styles.disabled]}>
                    <Text style={styles.secondaryButtonText}>Add more</Text>
                  </Pressable>
                </View>
                <ScrollView horizontal contentContainerStyle={styles.mediaRow} showsHorizontalScrollIndicator={false}>
                  {media.map((item, index) => (
                    <Pressable
                      accessibilityLabel={`Preview ${item.name}`}
                      accessibilityRole="button"
                      key={item.uri}
                      onPress={() => setPreviewIndex(index)}
                      style={[styles.mediaThumbnailWrap, previewIndex === index && styles.selectedThumbnail]}>
                      {item.mimeType.startsWith('image/') ? (
                        <ExpoImage contentFit="cover" source={{ uri: item.uri }} style={styles.mediaThumbnail} />
                      ) : (
                        <View style={[styles.mediaThumbnail, styles.mediaFileThumbnail]}>
                          <SymbolView name={{ ios: 'video', android: 'videocam', web: 'videocam' }} size={22} tintColor={colors.blue} />
                        </View>
                      )}
                    </Pressable>
                  ))}
                </ScrollView>
                {message ? (
                  <Text accessibilityLiveRegion="polite" style={styles.message}>{message}</Text>
                ) : null}
              </>
            ) : (
              <View style={styles.selectMedia}>
                <View style={styles.selectMediaIcon}>
                  <SymbolView name={{ ios: 'photo.on.rectangle.angled', android: 'perm_media', web: 'perm_media' }} size={42} tintColor={colors.blue} />
                </View>
                <Text style={styles.previewTitle}>Select photos or videos</Text>
                <Text style={styles.sectionDescription}>Choose media from your device to start creating a post.</Text>
                <Pressable accessibilityRole="button" onPress={() => void chooseMedia()} style={styles.selectMediaButton}>
                  <Text style={styles.publishText}>Choose media</Text>
                </Pressable>
                {message ? (
                  <Text accessibilityLiveRegion="polite" style={styles.message}>{message}</Text>
                ) : null}
              </View>
            )}
          </ScrollView>

          <View style={styles.footer}>
            <Text style={styles.footerHint}>
              {step === 'details' ? 'Your post will appear in the community feed.' : 'Photos and videos are ready to preview before publishing.'}
            </Text>
            <View style={styles.footerActions}>
              {step === 'details' ? (
                <>
                  <Pressable
                    accessibilityLabel="Back to media preview"
                    accessibilityRole="button"
                    disabled={isPublishing}
                    onPress={() => setStep(media.length ? 'preview' : 'select')}
                    style={styles.cancelButton}>
                    <Text style={styles.cancelText}>Back</Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    disabled={!canPublish}
                    onPress={() => void publishPost()}
                    style={[styles.publishButton, !canPublish && styles.disabled]}>
                    <Text style={styles.publishText}>{isPublishing ? 'Publishing...' : 'Publish'}</Text>
                    <SymbolView name={{ ios: 'checkmark', android: 'check', web: 'check' }} size={16} tintColor={colors.panel} />
                  </Pressable>
                </>
              ) : (
                <>
                  <Pressable
                    accessibilityLabel="Discard post draft"
                    accessibilityRole="button"
                    disabled={isPublishing}
                    onPress={closeComposer}
                    style={styles.cancelButton}>
                    <Text style={styles.cancelText}>Cancel</Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    disabled={!media.length}
                    onPress={() => setStep('details')}
                    style={[styles.publishButton, !media.length && styles.disabled]}>
                    <Text style={styles.publishText}>Next</Text>
                    <SymbolView name={{ ios: 'arrow.right', android: 'arrow_forward', web: 'arrow_forward' }} size={16} tintColor={colors.panel} />
                  </Pressable>
                </>
              )}
            </View>
          </View>

          {isUserPickerVisible ? (
            <View style={styles.userPickerOverlay}>
              <Pressable
                accessibilityLabel="Close user selection"
                onPress={() => setIsUserPickerVisible(false)}
                style={styles.userPickerBackdrop}
              />
              <View style={styles.userPickerSheet}>
                <View style={styles.userPickerHeader}>
                  <View>
                    <Text style={styles.userPickerTitle}>Specify users</Text>
                    <Text style={styles.userPickerSubtitle}>
                      Select up to 10 users · {selectedUsers.length} selected
                    </Text>
                  </View>
                  <Pressable
                    accessibilityLabel="Close user selection"
                    accessibilityRole="button"
                    onPress={() => setIsUserPickerVisible(false)}
                    style={styles.closePickerButton}>
                    <SymbolView name={{ ios: 'xmark', android: 'close', web: 'close' }} size={17} tintColor={colors.ink} />
                  </Pressable>
                </View>
                <TextInput
                  accessibilityLabel="Search users"
                  onChangeText={setUserSearch}
                  placeholder="Search"
                  placeholderTextColor={colors.muted}
                  style={styles.searchInput}
                  value={userSearch}
                />
                <ScrollView>
                  {isLoadingUsers ? (
                    <Text style={styles.userListMessage}>Loading users...</Text>
                  ) : audienceLoadError ? (
                    <Text accessibilityLiveRegion="polite" style={styles.userListError}>
                      {audienceLoadError}
                    </Text>
                  ) : visibleUsers.length === 0 ? (
                    <Text style={styles.userListMessage}>No users found.</Text>
                  ) : visibleUsers.map((user) => {
                    const selected = selectedUsers.includes(user.id);
                    return (
                      <Pressable
                        accessibilityRole="checkbox"
                        accessibilityState={{ checked: selected }}
                        key={user.id}
                        onPress={() => toggleUser(user.id)}
                        style={styles.userRow}>
                        <View style={styles.userAvatar}>
                          <Text style={styles.userAvatarText}>
                            {(user.full_name || user.username).slice(0, 1).toUpperCase()}
                          </Text>
                        </View>
                        <View style={styles.userDetails}>
                          <Text style={styles.userName}>{user.full_name || user.username}</Text>
                          <Text style={styles.userHandle}>@{user.username}</Text>
                        </View>
                        <View style={[styles.checkbox, selected && styles.checkboxSelected]}>
                          {selected ? <Text style={styles.checkboxCheck}>✓</Text> : null}
                        </View>
                      </Pressable>
                    );
                  })}
                </ScrollView>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setIsUserPickerVisible(false)}
                  style={styles.confirmUsersButton}>
                  <Text style={styles.publishText}>Select</Text>
                  <SymbolView name={{ ios: 'checkmark', android: 'check', web: 'check' }} size={16} tintColor={colors.panel} />
                </Pressable>
              </View>
            </View>
          ) : null}
        </View>
      </KeyboardAvoidingView>
      <ImageCropSheet
        imageUri={editingImage?.uri ?? ''}
        onClose={() => setEditingImage(null)}
        onComplete={applyImageCrop}
        visible={editingImage !== null}
      />
    </View>
  );
}

const colors = {
  background: '#FFFFFF',
  panel: '#FFFFFF',
  ink: '#202B3C',
  muted: '#7C8798',
  blue: '#246BDE',
  purple: '#7778E8',
  border: '#E5E9F0',
};

const styles = StyleSheet.create({
  overlay: {
    position: 'absolute',
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 5,
    backgroundColor: colors.background,
  },
  flex: {
    flex: 1,
  },
  sheet: {
    flex: 1,
    backgroundColor: colors.background,
  },
  contentScroll: {
    flex: 1,
  },
  content: {
    paddingHorizontal: 18,
    paddingTop: 18,
    paddingBottom: 22,
  },
  captionInput: {
    minHeight: 112,
    paddingHorizontal: 16,
    paddingVertical: 15,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 18,
    color: colors.ink,
    backgroundColor: colors.panel,
    fontSize: 15,
    lineHeight: 23,
    textAlignVertical: 'top',
    shadowColor: '#223451',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.035,
    shadowRadius: 10,
    elevation: 1,
  },
  previewHeader: {
    marginBottom: 16,
    gap: 4,
  },
  previewTitle: {
    color: colors.ink,
    fontSize: 20,
    fontWeight: '700',
  },
  previewFrame: {
    width: '100%',
    height: 360,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 22,
    backgroundColor: '#111827',
  },
  previewMedia: {
    width: '100%',
    height: '100%',
  },
  previewAdjustButton: {
    position: 'absolute',
    right: 12,
    bottom: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 18,
    backgroundColor: 'rgba(20,32,49,0.82)',
  },
  previewAdjustText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '600',
  },
  emptyPreview: {
    padding: 24,
    backgroundColor: '#E9EEFA',
  },
  emptyPreviewText: {
    color: colors.muted,
    fontSize: 14,
    textAlign: 'center',
  },
  previewControls: {
    marginTop: 14,
    marginBottom: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  secondaryButton: {
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 18,
    backgroundColor: colors.panel,
  },
  secondaryButtonText: {
    color: colors.blue,
    fontSize: 12,
    fontWeight: '600',
  },
  selectedThumbnail: {
    borderWidth: 2,
    borderColor: colors.blue,
    borderRadius: 17,
  },
  selectMedia: {
    flex: 1,
    minHeight: 360,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
    gap: 12,
  },
  selectMediaIcon: {
    width: 84,
    height: 84,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 42,
    backgroundColor: '#E9EEFA',
  },
  selectMediaButton: {
    minWidth: 180,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 8,
    borderRadius: 24,
    backgroundColor: colors.purple,
  },
  sectionHeading: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 20,
    marginBottom: 10,
  },
  sectionTitle: {
    color: colors.ink,
    fontSize: 14,
    fontWeight: '700',
  },
  sectionDescription: {
    marginTop: 3,
    color: colors.muted,
    fontSize: 11,
  },
  mediaRow: {
    alignItems: 'center',
    gap: 10,
    paddingVertical: 3,
    paddingRight: 4,
  },
  addMediaButton: {
    width: 72,
    height: 72,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: '#BBC7DA',
    borderRadius: 16,
    backgroundColor: colors.panel,
  },
  addMediaPlus: {
    color: colors.blue,
    fontSize: 30,
    fontWeight: '400',
  },
  mediaThumbnailWrap: {
    width: 72,
    height: 72,
  },
  mediaThumbnail: {
    width: 72,
    height: 72,
    borderRadius: 15,
  },
  mediaFileThumbnail: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    backgroundColor: '#E9EEFA',
  },
  mediaFileName: {
    maxWidth: 55,
    color: colors.muted,
    fontSize: 8,
  },
  removeMediaButton: {
    position: 'absolute',
    top: -4,
    right: -4,
    width: 19,
    height: 19,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 10,
    backgroundColor: '#555E6B',
  },
  adjustMediaButton: {
    position: 'absolute',
    right: 4,
    bottom: 4,
    width: 25,
    height: 25,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 13,
    backgroundColor: 'rgba(20,32,49,0.82)',
  },
  removeMediaText: {
    color: colors.panel,
    fontSize: 15,
    lineHeight: 17,
  },
  mediaCount: {
    paddingHorizontal: 9,
    paddingVertical: 5,
    overflow: 'hidden',
    borderRadius: 12,
    color: colors.muted,
    backgroundColor: '#ECEFF5',
    fontSize: 11,
    fontWeight: '600',
  },
  audienceCard: {
    paddingHorizontal: 14,
    paddingVertical: 3,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 17,
    backgroundColor: colors.panel,
    shadowColor: '#223451',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.035,
    shadowRadius: 10,
    elevation: 1,
  },
  audienceOption: {
    minHeight: 52,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
  },
  audienceCopy: {
    flex: 1,
  },
  audienceTitle: {
    color: colors.ink,
    fontSize: 12,
    fontWeight: '600',
  },
  audienceDescription: {
    marginTop: 2,
    color: colors.muted,
    fontSize: 10,
  },
  audienceDivider: {
    height: 1,
    marginLeft: 26,
    backgroundColor: '#F0F1F4',
  },
  radio: {
    width: 15,
    height: 15,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#C9D0DA',
    borderRadius: 8,
  },
  radioSelected: {
    borderColor: colors.purple,
  },
  radioDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: colors.purple,
  },
  setUsers: {
    color: colors.blue,
    fontSize: 10,
    fontWeight: '600',
  },
  toggleCard: {
    marginTop: 16,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 17,
    backgroundColor: colors.panel,
    shadowColor: '#223451',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.035,
    shadowRadius: 10,
    elevation: 1,
  },
  toggleRow: {
    minHeight: 50,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  toggleIcon: {
    width: 19,
    alignItems: 'center',
  },
  toggleLabel: {
    flex: 1,
    color: colors.ink,
    fontSize: 11,
  },
  toggleDivider: {
    height: 1,
    backgroundColor: '#F0F1F4',
  },
  message: {
    marginTop: 14,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
    color: '#B6535A',
    backgroundColor: '#FFF0F0',
    fontSize: 12,
    lineHeight: 17,
    textAlign: 'center',
  },
  footer: {
    paddingHorizontal: 18,
    paddingTop: 12,
    paddingBottom: 10,
    backgroundColor: colors.background,
  },
  footerHint: {
    marginBottom: 9,
    color: colors.muted,
    fontSize: 11,
    textAlign: 'center',
  },
  footerActions: {
    flexDirection: 'row',
    gap: 10,
  },
  cancelButton: {
    minWidth: 86,
    minHeight: 50,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 25,
    backgroundColor: colors.panel,
  },
  cancelText: {
    color: colors.ink,
    fontSize: 12,
    fontWeight: '600',
  },
  publishButton: {
    flex: 1,
    minHeight: 50,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderRadius: 25,
    backgroundColor: colors.purple,
  },
  disabled: {
    opacity: 0.5,
  },
  publishText: {
    color: colors.panel,
    fontSize: 11,
    fontWeight: '700',
  },
  userPickerOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    justifyContent: 'flex-end',
    zIndex: 2,
  },
  userPickerBackdrop: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(24,32,48,0.42)',
  },
  userPickerSheet: {
    maxHeight: '78%',
    paddingHorizontal: 18,
    paddingTop: 14,
    paddingBottom: 14,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    backgroundColor: colors.background,
  },
  userPickerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  userPickerTitle: {
    color: colors.ink,
    fontSize: 15,
    fontWeight: '700',
  },
  userPickerSubtitle: {
    marginTop: 4,
    color: colors.muted,
    fontSize: 11,
  },
  closePickerButton: {
    width: 34,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchInput: {
    height: 38,
    marginBottom: 7,
    paddingHorizontal: 12,
    borderRadius: 19,
    color: colors.ink,
    backgroundColor: colors.panel,
    fontSize: 12,
  },
  userRow: {
    minHeight: 52,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  userAvatar: {
    width: 34,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 17,
    backgroundColor: '#E8EEFA',
  },
  userAvatarText: {
    color: colors.blue,
    fontSize: 13,
    fontWeight: '700',
  },
  userDetails: {
    flex: 1,
  },
  userName: {
    color: colors.ink,
    fontSize: 12,
    fontWeight: '600',
  },
  userHandle: {
    marginTop: 2,
    color: colors.muted,
    fontSize: 10,
  },
  userListMessage: {
    paddingVertical: 20,
    color: colors.muted,
    fontSize: 12,
    textAlign: 'center',
  },
  userListError: {
    paddingVertical: 14,
    color: '#B6535A',
    fontSize: 12,
    textAlign: 'center',
  },
  checkbox: {
    width: 17,
    height: 17,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#CBD2DC',
    borderRadius: 9,
  },
  checkboxSelected: {
    borderColor: colors.purple,
    backgroundColor: colors.purple,
  },
  checkboxCheck: {
    color: colors.panel,
    fontSize: 11,
    fontWeight: '700',
  },
  confirmUsersButton: {
    minHeight: 42,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    marginTop: 8,
    borderRadius: 22,
    backgroundColor: colors.purple,
  },
});
