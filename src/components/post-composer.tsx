import { useCallback, useEffect, useState } from 'react';
import {
  BackHandler,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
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
import { fetchProfileById } from '@/lib/profiles';
import * as ImagePicker from 'expo-image-picker';
import { useAppColorScheme } from '@/hooks/app-theme';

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

export function PostComposer({ visible, onClose, onPublished, topOffset }: PostComposerProps) {
  const isDark = useAppColorScheme() === 'dark';
  const themeColors = isDark
    ? {
        background: '#171717',
        surface: '#242424',
        surfaceRaised: '#2A2A2A',
        text: '#F2F2F2',
        muted: '#A8A8A8',
        border: '#292929',
        placeholder: '#777777',
      }
    : {
        background: '#FFFFFF',
        surface: '#F3F6FA',
        surfaceRaised: '#FFFFFF',
        text: '#202B3C',
        muted: '#7C8798',
        border: '#E5E9F0',
        placeholder: '#98A3B4',
      };
  const [caption, setCaption] = useState('');
  const [media, setMedia] = useState<PostMediaFile[]>([]);
  const [previewIndex, setPreviewIndex] = useState(0);
  const [step, setStep] = useState<ComposerStep>('details');
  const [editingImage, setEditingImage] = useState<PostMediaFile | null>(null);
  const [profileName, setProfileName] = useState('Your profile');
  const [profileAvatar, setProfileAvatar] = useState('');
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
        const result = await ImagePicker.launchImageLibraryAsync({
          mediaTypes: ['images', 'videos'],
          allowsMultipleSelection: true,
          selectionLimit: maxMedia,
          quality: 1,
        });
        if (result.canceled) return;
        selectedAssets = result.assets.map((asset) => ({
          uri: asset.uri,
          name: asset.fileName || `media-${Date.now()}`,
          mimeType: asset.mimeType,
          size: asset.fileSize,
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
        setStep((currentStep) => currentStep === 'preview' ? 'preview' : 'details');
        const firstImage = additions.find((item) => item.mimeType.startsWith('image/'));
        if (firstImage) setEditingImage(firstImage);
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
      setStep('details');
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
    setStep('details');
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
    onClose();
  }

  useEffect(() => {
    if (!visible) return;
    let isMounted = true;
    async function loadProfile() {
      try {
        const { data: { user } } = await supabase.auth.getUser();
        if (!user || !isMounted) return;
        const profile = await fetchProfileById(user.id);
        if (!isMounted) return;
        setProfileName(profile?.name || user.user_metadata.full_name || 'Your profile');
        setProfileAvatar(profile?.avatar || '');
      } catch {
        if (isMounted) setProfileName('Your profile');
      }
    }
    void loadProfile();
  }, [visible]);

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
    <View style={[styles.overlay, { top: topOffset, backgroundColor: themeColors.background }]}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={styles.flex}>
        <View style={[styles.sheet, { backgroundColor: themeColors.background }]}>
          {step === 'details' ? (
            <View style={[styles.postHeader, { borderBottomColor: themeColors.border }]}>
              <Pressable accessibilityLabel="Close post composer" accessibilityRole="button" onPress={closeComposer} style={styles.backButton}>
                <Text style={[styles.backButtonText, { color: themeColors.text }]}>‹</Text>
              </Pressable>
              <Text style={[styles.postHeaderTitle, { color: themeColors.text }]}>Create Post</Text>
              <Pressable
                accessibilityRole="button"
                disabled={!canPublish}
                onPress={() => void publishPost()}
                style={[styles.postHeaderButton, !canPublish && styles.disabled]}>
                <Text style={styles.postHeaderButtonText}>{isPublishing ? 'Posting' : 'Post'}</Text>
              </Pressable>
            </View>
          ) : null}
          <ScrollView
            contentContainerStyle={styles.content}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            style={styles.contentScroll}>
            {step === 'details' ? (
              <>
                <View style={styles.profileRow}>
                  {profileAvatar ? (
                    <ExpoImage
                      accessibilityLabel={`${profileName} profile photo`}
                      contentFit="cover"
                      source={{ uri: profileAvatar }}
                      style={styles.profileAvatar}
                    />
                  ) : (
                    <View style={styles.profileAvatar}>
                      <Text style={styles.profileAvatarText}>{profileName.slice(0, 1).toUpperCase()}</Text>
                    </View>
                  )}
                  <View style={styles.profileCopy}>
                    <Text style={[styles.profileName, { color: themeColors.text }]}>{profileName}</Text>
                    <View style={styles.visibilityPill}>
                      <SymbolView name={{ ios: 'globe', android: 'public', web: 'public' }} size={11} tintColor={themeColors.muted} />
                      <Text style={[styles.visibilityText, { color: themeColors.muted }]}>Public</Text>
                      <Text style={[styles.visibilityChevron, { color: themeColors.muted }]}>⌄</Text>
                    </View>
                  </View>
                </View>

                <View style={styles.captionWrap}>
                  <TextInput
                    accessibilityLabel="Text of the post"
                    maxLength={500}
                    multiline
                    onChangeText={(text) => {
                      setCaption(text);
                      setMessage('');
                    }}
                    placeholder="What's on your mind?"
                    placeholderTextColor={themeColors.placeholder}
                    style={[styles.darkCaptionInput, { color: themeColors.text }]}
                    textAlignVertical="top"
                    value={caption}
                  />
                  <Pressable accessibilityLabel="Add emoji" accessibilityRole="button" onPress={() => setCaption((current) => `${current}😊`)} style={styles.emojiButton}>
                    <SymbolView name={{ ios: 'face.smiling', android: 'sentiment_satisfied', web: 'sentiment_satisfied' }} size={18} tintColor={themeColors.muted} />
                  </Pressable>
                </View>

                <ScrollView horizontal contentContainerStyle={styles.darkMediaRow} showsHorizontalScrollIndicator={false}>
                  <Pressable
                    accessibilityLabel="Add photos"
                    accessibilityRole="button"
                    disabled={media.length >= maxMedia}
                    onPress={() => void chooseMedia()}
                    style={[styles.darkAddMedia, { backgroundColor: themeColors.surface }, media.length >= maxMedia && styles.disabled]}>
                    <Text style={[styles.darkAddMediaPlus, { color: themeColors.text }]}>+</Text>
                    <Text style={[styles.darkAddMediaText, { color: themeColors.muted }]}>Add Photos</Text>
                  </Pressable>
                  {media.map((item) => (
                    <View key={item.uri} style={styles.darkMediaThumbnailWrap}>
                      {item.mimeType.startsWith('image/') ? (
                        <ExpoImage contentFit="cover" source={{ uri: item.uri }} style={styles.darkMediaThumbnail} />
                      ) : (
                        <View style={[styles.darkMediaThumbnail, styles.darkMediaFile]}>
                          <SymbolView name={{ ios: 'video', android: 'videocam', web: 'videocam' }} size={22} tintColor="#E7E7E7" />
                        </View>
                      )}
                      <Pressable accessibilityLabel={`Remove ${item.name}`} accessibilityRole="button" onPress={() => removeMedia(item.uri)} style={styles.darkRemoveMedia}>
                        <Text style={styles.darkRemoveMediaText}>×</Text>
                      </Pressable>
                    </View>
                  ))}
                </ScrollView>
                {media[0]?.mimeType.startsWith('image/') ? (
                  <Pressable
                    accessibilityLabel="Edit attached photo"
                    accessibilityRole="button"
                    onPress={() => setEditingImage(media[0])}
                    style={styles.attachedPostImageWrap}>
                    <ExpoImage contentFit="cover" source={{ uri: media[0].uri }} style={styles.attachedPostImage} />
                    <View style={styles.attachedPostImageCaption}>
                      <Text numberOfLines={1} style={styles.attachedPostImageText}>{caption || 'Gwalior'}</Text>
                    </View>
                  </Pressable>
                ) : null}

                <View style={[styles.darkOptions, { borderTopColor: themeColors.border }]}>
                  <Pressable accessibilityRole="button" onPress={() => void toggleLocation(!includeLocation)} style={[styles.darkOptionRow, { borderTopColor: themeColors.border }]}>
                    <SymbolView name={{ ios: 'location', android: 'location_on', web: 'location_on' }} size={19} tintColor="#7E9FCD" />
                    <Text style={[styles.darkOptionText, { color: themeColors.text }]}>{includeLocation ? 'Location added' : 'Add Location'}</Text>
                    {includeLocation ? <Text style={[styles.darkOptionValue, { color: themeColors.muted }]}>Added</Text> : <Text style={[styles.darkOptionChevron, { color: themeColors.muted }]}>›</Text>}
                  </Pressable>
                  <Pressable accessibilityRole="button" onPress={() => { setAudience('selected'); setIsUserPickerVisible(true); }} style={[styles.darkOptionRow, { borderTopColor: themeColors.border }]}>
                    <SymbolView name={{ ios: 'person.2', android: 'group', web: 'group' }} size={19} tintColor="#BCA4FF" />
                    <Text style={[styles.darkOptionText, { color: themeColors.text }]}>Tag People</Text>
                    <Text style={[styles.darkOptionChevron, { color: themeColors.muted }]}>›</Text>
                  </Pressable>
                  <Pressable accessibilityRole="button" onPress={() => setCaption((current) => `${current}${current ? ' ' : ''}#`)} style={[styles.darkOptionRow, { borderTopColor: themeColors.border }]}>
                    <SymbolView name={{ ios: 'number', android: 'tag', web: 'tag' }} size={19} tintColor="#73AEEA" />
                    <Text style={[styles.darkOptionText, { color: themeColors.text }]}>Add Hashtags</Text>
                    <Text style={[styles.darkOptionChevron, { color: themeColors.muted }]}>›</Text>
                  </Pressable>
                  <Pressable accessibilityRole="button" onPress={() => setAudience((current) => current === 'all' ? 'friends' : current === 'friends' ? 'private' : 'all')} style={[styles.darkOptionRow, { borderTopColor: themeColors.border }]}>
                    <SymbolView name={{ ios: 'person.3', android: 'groups', web: 'groups' }} size={19} tintColor="#8FAFD9" />
                    <Text style={[styles.darkOptionText, { color: themeColors.text }]}>Audience</Text>
                    <Text style={[styles.darkOptionValue, { color: themeColors.muted }]}>{audience === 'all' ? 'Public' : audience === 'friends' ? 'Friends' : audience === 'private' ? 'Only me' : 'Selected'}</Text>
                    <Text style={[styles.darkOptionChevron, { color: themeColors.muted }]}>›</Text>
                  </Pressable>
                </View>

                {message ? (
                  <Text accessibilityLiveRegion="polite" style={styles.message}>{message}</Text>
                ) : null}
              </>
            ) : step === 'preview' ? (
              <>
                <View style={styles.previewHeader}>
                  <Text style={[styles.previewTitle, { color: themeColors.text }]}>Preview your post</Text>
                  <Text style={[styles.sectionDescription, { color: themeColors.muted }]}>Select a photo or video to preview it.</Text>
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
                <View style={[styles.selectMediaIcon, { backgroundColor: themeColors.surface }]}>
                  <SymbolView name={{ ios: 'photo.on.rectangle.angled', android: 'perm_media', web: 'perm_media' }} size={42} tintColor={colors.blue} />
                </View>
                <Text style={[styles.previewTitle, { color: themeColors.text }]}>Select photos or videos</Text>
                <Text style={[styles.sectionDescription, { color: themeColors.muted }]}>Choose media from your device to start creating a post.</Text>
                <Pressable accessibilityRole="button" onPress={() => void chooseMedia()} style={styles.selectMediaButton}>
                  <Text style={styles.publishText}>Choose media</Text>
                </Pressable>
                {message ? (
                  <Text accessibilityLiveRegion="polite" style={styles.message}>{message}</Text>
                ) : null}
              </View>
            )}
          </ScrollView>

          <View style={[styles.footer, { backgroundColor: themeColors.background, borderTopColor: themeColors.border }]}>
            {step === 'details' ? (
              <View style={styles.darkToolbar}>
                <Pressable accessibilityLabel="Add photos" accessibilityRole="button" onPress={() => void chooseMedia()} style={styles.darkToolButton}>
                  <Text style={[styles.darkToolIcon, { color: themeColors.muted }]}>＋</Text>
                </Pressable>
                <Pressable accessibilityLabel="Add location" accessibilityRole="button" onPress={() => void toggleLocation(!includeLocation)} style={styles.darkToolButton}>
                  <SymbolView name={{ ios: 'location', android: 'location_on', web: 'location_on' }} size={21} tintColor={themeColors.muted} />
                </Pressable>
                <Pressable accessibilityLabel="Add emoji" accessibilityRole="button" onPress={() => setCaption((current) => `${current}😊`)} style={styles.darkToolButton}>
                  <SymbolView name={{ ios: 'face.smiling', android: 'sentiment_satisfied', web: 'sentiment_satisfied' }} size={21} tintColor={themeColors.muted} />
                </Pressable>
                <Pressable accessibilityLabel="Post options" accessibilityRole="button" onPress={() => setAudience((current) => current === 'all' ? 'friends' : current === 'friends' ? 'private' : 'all')} style={styles.darkToolButton}>
                  <Text style={[styles.darkToolDots, { color: themeColors.muted }]}>•••</Text>
                </Pressable>
              </View>
            ) : (
              <View style={styles.footerActions}>
                <>
                  <Pressable
                    accessibilityLabel="Discard post draft"
                    accessibilityRole="button"
                    disabled={isPublishing}
                    onPress={closeComposer}
                    style={[styles.cancelButton, { backgroundColor: themeColors.surfaceRaised, borderColor: themeColors.border }]}>
                    <Text style={[styles.cancelText, { color: themeColors.text }]}>Cancel</Text>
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
              </View>
            )}
          </View>

          {isUserPickerVisible ? (
            <View style={styles.userPickerOverlay}>
              <Pressable
                accessibilityLabel="Close user selection"
                onPress={() => setIsUserPickerVisible(false)}
                style={styles.userPickerBackdrop}
              />
              <View style={[styles.userPickerSheet, { backgroundColor: themeColors.background, borderTopColor: themeColors.border }]}>
                <View style={styles.userPickerHeader}>
                  <View>
                    <Text style={[styles.userPickerTitle, { color: themeColors.text }]}>Specify users</Text>
                    <Text style={[styles.userPickerSubtitle, { color: themeColors.muted }]}>
                      Select up to 10 users · {selectedUsers.length} selected
                    </Text>
                  </View>
                  <Pressable
                    accessibilityLabel="Close user selection"
                    accessibilityRole="button"
                    onPress={() => setIsUserPickerVisible(false)}
                    style={styles.closePickerButton}>
                    <SymbolView name={{ ios: 'xmark', android: 'close', web: 'close' }} size={17} tintColor={themeColors.text} />
                  </Pressable>
                </View>
                <TextInput
                  accessibilityLabel="Search users"
                  onChangeText={setUserSearch}
                  placeholder="Search"
                  placeholderTextColor={themeColors.placeholder}
                  style={[styles.searchInput, { color: themeColors.text, backgroundColor: themeColors.surface, borderColor: themeColors.border }]}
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
    backgroundColor: '#171717',
  },
  flex: {
    flex: 1,
  },
  sheet: {
    flex: 1,
    backgroundColor: '#171717',
  },
  contentScroll: {
    flex: 1,
  },
  content: {
    paddingHorizontal: 18,
    paddingTop: 18,
    paddingBottom: 22,
  },
  attachedPostImageWrap: {
    height: 210,
    marginTop: 10,
    overflow: 'hidden',
    borderRadius: 10,
    backgroundColor: '#242424',
  },
  attachedPostImage: {
    width: '100%',
    height: '100%',
  },
  attachedPostImageCaption: {
    position: 'absolute',
    left: 10,
    right: 10,
    bottom: 8,
  },
  attachedPostImageText: {
    color: '#FFFFFF',
    fontSize: 12,
    textShadowColor: '#000000',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
  postHeader: {
    height: 64,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#292929',
  },
  backButton: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  backButtonText: {
    color: '#D5D5D5',
    fontSize: 34,
    lineHeight: 36,
  },
  postHeaderTitle: {
    color: '#F2F2F2',
    fontSize: 15,
    fontWeight: '700',
  },
  postHeaderButton: {
    minWidth: 58,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 17,
    backgroundColor: '#F5A13A',
  },
  postHeaderButtonText: {
    color: '#171717',
    fontSize: 12,
    fontWeight: '800',
  },
  profileRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  profileAvatar: {
    width: 38,
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 19,
    borderWidth: 1,
    borderColor: '#D69A52',
    backgroundColor: '#35435A',
  },
  profileAvatarText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '800',
  },
  profileCopy: {
    marginLeft: 9,
  },
  profileName: {
    color: '#F4F4F4',
    fontSize: 13,
    fontWeight: '700',
  },
  visibilityPill: {
    height: 18,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 3,
  },
  visibilityText: {
    color: '#BDBDBD',
    fontSize: 10,
  },
  visibilityChevron: {
    color: '#BDBDBD',
    fontSize: 10,
  },
  captionWrap: {
    position: 'relative',
    minHeight: 150,
  },
  darkCaptionInput: {
    minHeight: 150,
    paddingTop: 18,
    paddingRight: 38,
    color: '#EFEFEF',
    backgroundColor: 'transparent',
    fontSize: 14,
    lineHeight: 21,
  },
  emojiButton: {
    position: 'absolute',
    right: 2,
    top: 18,
    width: 30,
    height: 30,
    alignItems: 'center',
    justifyContent: 'center',
  },
  darkMediaRow: {
    alignItems: 'center',
    gap: 9,
    paddingVertical: 4,
  },
  darkAddMedia: {
    width: 86,
    height: 86,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    borderRadius: 8,
    backgroundColor: '#242424',
  },
  darkAddMediaPlus: {
    color: '#DADADA',
    fontSize: 25,
    lineHeight: 27,
  },
  darkAddMediaText: {
    color: '#BDBDBD',
    fontSize: 9,
  },
  darkMediaThumbnailWrap: {
    position: 'relative',
    width: 86,
    height: 86,
  },
  darkMediaThumbnail: {
    width: 86,
    height: 86,
    borderRadius: 8,
  },
  darkMediaFile: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#242424',
  },
  darkRemoveMedia: {
    position: 'absolute',
    top: 5,
    right: 5,
    width: 20,
    height: 20,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 10,
    backgroundColor: '#5A5A5A',
  },
  darkRemoveMediaText: {
    color: '#FFFFFF',
    fontSize: 16,
    lineHeight: 18,
  },
  darkOptions: {
    marginTop: 10,
  },
  darkOptionRow: {
    height: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    borderTopWidth: 1,
    borderTopColor: '#292929',
  },
  darkOptionText: {
    flex: 1,
    color: '#D8D8D8',
    fontSize: 12,
  },
  darkOptionValue: {
    color: '#A8A8A8',
    fontSize: 10,
  },
  darkOptionChevron: {
    color: '#A8A8A8',
    fontSize: 20,
  },
  darkToolbar: {
    height: 58,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
  },
  darkToolButton: {
    width: 48,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  darkToolIcon: {
    color: '#A9A9A9',
    fontSize: 24,
  },
  darkToolDots: {
    color: '#A9A9A9',
    fontSize: 14,
    letterSpacing: 2,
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
    paddingBottom: 8,
    backgroundColor: '#171717',
    borderTopWidth: 1,
    borderTopColor: '#292929',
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
  galleryOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 3,
    backgroundColor: '#0B0D16',
  },
  galleryHeader: {
    height: 64,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
  },
  galleryHeaderButton: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  galleryHeaderSpacer: {
    width: 44,
  },
  galleryCloseText: {
    color: '#FFFFFF',
    fontSize: 28,
    lineHeight: 30,
  },
  galleryTabs: {
    height: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 18,
  },
  galleryTab: {
    height: 44,
    minWidth: 58,
    alignItems: 'center',
    justifyContent: 'center',
  },
  galleryTabText: {
    color: '#B0B0B0',
    fontSize: 13,
  },
  galleryTabTextActive: {
    color: '#FFFFFF',
  },
  galleryTabIndicator: {
    position: 'absolute',
    bottom: 4,
    width: 34,
    height: 2,
    borderRadius: 1,
    backgroundColor: '#F5A13A',
  },
  galleryGrid: {
    paddingBottom: 72,
  },
  galleryScroll: {
    flex: 1,
  },
  galleryGridRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 3,
  },
  galleryTile: {
    position: 'relative',
  },
  galleryTileImage: {
    width: '100%',
    height: '100%',
  },
  gallerySelectedBadge: {
    position: 'absolute',
    top: 7,
    right: 7,
    width: 20,
    height: 20,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 10,
    backgroundColor: '#F5A13A',
  },
  gallerySelectedText: {
    color: '#171717',
    fontSize: 10,
    fontWeight: '800',
  },
  galleryUncheckedBadge: {
    position: 'absolute',
    top: 7,
    right: 7,
    width: 19,
    height: 19,
    borderWidth: 1.5,
    borderColor: '#FFFFFF',
    borderRadius: 10,
  },
  galleryVideoBadge: {
    position: 'absolute',
    left: 6,
    bottom: 6,
  },
  galleryVideoText: {
    color: '#FFFFFF',
    fontSize: 8,
    fontWeight: '700',
  },
  galleryState: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  galleryStateText: {
    color: '#C0C0C0',
    fontSize: 12,
  },
  galleryFooter: {
    position: 'absolute',
    right: 0,
    bottom: 0,
    left: 0,
    height: 68,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    borderTopWidth: 1,
    borderTopColor: '#292929',
    backgroundColor: '#0B0D16',
  },
  galleryCount: {
    color: '#FFFFFF',
    fontSize: 12,
  },
  galleryNextButton: {
    width: 84,
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 19,
    backgroundColor: '#F5A13A',
  },
  galleryNextText: {
    color: '#171717',
    fontSize: 12,
    fontWeight: '800',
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
