import { useEffect, useState } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  ActivityIndicator,
  Linking,
  Modal,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import { ArrowLeft, BriefcaseBusiness, Bookmark, Check, ChevronDown, Clock3, MapPin, MessageCircle, Phone, Send, ShieldCheck, Store } from 'lucide-react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { FeedBottomNav } from '@/components/feed-bottom-nav';
import {
  formatMarketplaceJobType,
  formatMarketplacePrice,
  marketplaceAccent,
  marketplaceBackground,
  marketplaceBorder,
  marketplaceSurface,
} from '@/components/marketplace-ui';
import { supabase } from '@/lib/supabase';
import { getMarketplaceDemoListing } from '@/lib/marketplace-demo-data';
import {
  fetchMarketplaceListing,
  recordMarketplaceListingView,
  setMarketplaceListingSaved,
  submitMarketplaceApplication,
  submitMarketplaceEnquiry,
  type MarketplaceKind,
  type MarketplaceListing,
} from '@/lib/marketplace';
import { useAppColorScheme } from '@/hooks/app-theme';
import { useMarketplaceCreateSheet } from '@/components/marketplace-create-sheet';
import { getCachedData, isCachedDataFresh, setCachedData } from '@/lib/data-cache';

const listingCacheMaxAgeMs = 5 * 60 * 1000;

function marketplaceListingCacheKey(id: string) {
  return `marketplace:listing:${id}`;
}

function findCachedMarketplaceListing(id: string) {
  const cachedListing = getCachedData<MarketplaceListing>(marketplaceListingCacheKey(id));
  if (cachedListing) return cachedListing;

  const kinds: (MarketplaceKind | undefined)[] = [undefined, 'product', 'job', 'service'];
  for (const kind of kinds) {
    const listings = getCachedData<MarketplaceListing[]>(
      `marketplace:listings:${kind ?? 'recommended'}`,
    );
    const listing = listings?.find((item) => item.id === id);
    if (listing) return listing;
  }
  return undefined;
}

export default function MarketplaceListingScreen() {
  const router = useRouter();
  const { openCreateSheet } = useMarketplaceCreateSheet();
  const params = useLocalSearchParams<{ id?: string }>();
  const listingId = Array.isArray(params.id) ? params.id[0] : params.id;
  const dark = useAppColorScheme() === 'dark';
  const { width: windowWidth } = useWindowDimensions();
  const [photoIndex, setPhotoIndex] = useState(0);
  const [listing, setListing] = useState<MarketplaceListing | null>(null);
  const [isPreview, setIsPreview] = useState(false);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [loading, setLoading] = useState(() => !listingId || !findCachedMarketplaceListing(listingId));
  const [saving, setSaving] = useState(false);
  const [messageVisible, setMessageVisible] = useState(false);
  const [applicationVisible, setApplicationVisible] = useState(false);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    let active = true;
    const cacheKey = listingId ? marketplaceListingCacheKey(listingId) : '';
    const cachedDetail = listingId
      ? getCachedData<MarketplaceListing>(marketplaceListingCacheKey(listingId))
      : undefined;
    const cachedListing = listingId ? findCachedMarketplaceListing(listingId) : undefined;
    const cachedDetailIsFresh = Boolean(
      cachedDetail && isCachedDataFresh(cacheKey, listingCacheMaxAgeMs),
    );
    if (cachedListing) {
      setListing(cachedListing);
      if (!getCachedData<MarketplaceListing>(cacheKey)) {
        setCachedData(cacheKey, cachedListing);
      }
    } else {
      setListing(null);
    }
    setLoading(!cachedListing);
    setError('');
    setSaved(false);
    setPhotoIndex(0);
    if (!listingId) {
      setIsPreview(false);
      setLoading(false);
      setError('This listing link is incomplete.');
      return;
    }
    const previewListing = getMarketplaceDemoListing(listingId);
    if (previewListing) {
      setListing(previewListing);
      setCurrentUserId(null);
      setSaved(false);
      setIsPreview(true);
      setLoading(false);
      return () => {
        active = false;
      };
    }
    setIsPreview(false);
    void Promise.all([
      !cachedListing || (cachedDetail && !cachedDetailIsFresh)
        ? fetchMarketplaceListing(listingId)
        : Promise.resolve(cachedListing),
      supabase.auth.getUser(),
    ]).then(([loaded, { data, error: userError }]) => {
      if (!active) return;
      if (userError) {
        setError(`Could not verify your account: ${userError.message}`);
        return;
      }
      setCurrentUserId(data.user?.id ?? null);
      if (!loaded) {
        setError('This listing is no longer available.');
        return;
      }
      setListing(loaded);
      setCachedData(cacheKey, loaded);
      void recordMarketplaceListingView(loaded.id).catch((viewError: unknown) => {
        showNotice(viewError instanceof Error ? viewError.message : 'Could not record listing view.');
      });
    }).catch((loadError: unknown) => {
      if (active) setError(loadError instanceof Error ? loadError.message : 'Could not load this listing.');
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [listingId]);

  function showNotice(message: string) {
    setNotice(message);
    setTimeout(() => setNotice(''), 2400);
  }

  async function toggleSaved() {
    if (!listing || saving) return;
    if (isPreview) {
      showNotice('Preview listings cannot be saved.');
      return;
    }
    const nextSaved = !saved;
    setSaved(nextSaved);
    setSaving(true);
    try {
      await setMarketplaceListingSaved(listing.id, nextSaved);
    } catch (saveError) {
      setSaved(!nextSaved);
      showNotice(saveError instanceof Error ? saveError.message : 'Could not update saved listing.');
    } finally {
      setSaving(false);
    }
  }

  async function openChat() {
    if (!listing || busy) return;
    if (isPreview) {
      setMessageVisible(false);
      showNotice('This preview listing cannot receive enquiries.');
      return;
    }
    setBusy(true);
    try {
      await submitMarketplaceEnquiry(listing, draft.trim() || `Hi, I’m interested in “${listing.title}”. Is it still available?`);
      setMessageVisible(false);
      setDraft('');
      router.push({ pathname: '/inbox', params: { handle: listing.sellerUsername } });
    } catch (contactError) {
      showNotice(contactError instanceof Error ? contactError.message : 'Could not contact the seller.');
    } finally {
      setBusy(false);
    }
  }

  async function applyToJob() {
    if (!listing || busy) return;
    if (isPreview) {
      setApplicationVisible(false);
      showNotice('Preview jobs cannot receive applications.');
      return;
    }
    setBusy(true);
    try {
      await submitMarketplaceApplication(listing, draft);
      setApplicationVisible(false);
      setDraft('');
      showNotice('Application submitted to the employer.');
    } catch (applicationError) {
      showNotice(applicationError instanceof Error ? applicationError.message : 'Could not submit application.');
    } finally {
      setBusy(false);
    }
  }

  const textColor = dark ? '#F5F5F5' : '#17243A';
  const mutedColor = dark ? '#A3A3A3' : '#77849A';
  const surface = dark ? marketplaceSurface : '#FFFFFF';
  const separator = dark ? marketplaceBorder : '#E5EAF2';
  const isMine = Boolean(listing && listing.sellerId === currentUserId);
  const heroWidth = Math.min(windowWidth, 560) - 32;
  const price = listing?.kind === 'job'
    ? formatSalary(listing.salaryMin, listing.salaryMax)
    : formatMarketplacePrice(listing?.price ?? null);

  if (loading) {
    return (
      <SafeAreaView style={[styles.loading, { backgroundColor: dark ? marketplaceBackground : '#F6F8FC' }]}>
        <ActivityIndicator color={marketplaceAccent} />
      </SafeAreaView>
    );
  }

  if (!listing) {
    return (
      <SafeAreaView style={[styles.loading, { backgroundColor: dark ? marketplaceBackground : '#F6F8FC' }]}>
        <StatusBar barStyle={dark ? 'light-content' : 'dark-content'} />
        <Text style={[styles.errorMessage, { color: mutedColor }]}>{error || 'Listing unavailable.'}</Text>
        <Pressable onPress={() => router.back()} style={styles.primaryButton}>
          <Text style={styles.primaryButtonText}>Go back</Text>
        </Pressable>
      </SafeAreaView>
    );
  }

  const condition = listing.condition === 'like_new' ? 'Like New' : listing.condition
    ? listing.condition[0].toUpperCase() + listing.condition.slice(1)
    : '';

  return (
    <SafeAreaView edges={['top', 'bottom']} style={[styles.safeArea, { backgroundColor: dark ? marketplaceBackground : '#F6F8FC' }]}>
      <StatusBar barStyle={dark ? 'light-content' : 'dark-content'} />
      <View style={styles.topBar}>
        {isPreview ? (
          <View style={styles.previewMarketplaceHeader}>
            <View>
              <Text style={[styles.marketplaceHeaderTitle, { color: textColor }]}>Marketplace</Text>
              <View style={styles.marketplaceHeaderLocation}>
                <MapPin color={marketplaceAccent} fill={marketplaceAccent} size={13} />
                <Text style={[styles.marketplaceHeaderLocationText, { color: textColor }]}>Gwalior</Text>
                <ChevronDown color="#A3A3A3" size={13} />
              </View>
            </View>
            <Pressable
              accessibilityLabel="My Marketplace dashboard"
              onPress={() => router.push('/marketplace-dashboard')}
              style={styles.roundButton}>
              <Store color={textColor} size={20} />
            </Pressable>
          </View>
        ) : (
          <>
            <Pressable accessibilityLabel="Back to Marketplace" onPress={() => router.back()} style={styles.roundButton}>
              <ArrowLeft color={textColor} size={19} />
            </Pressable>
            <View style={styles.topActions}>
              <Pressable accessibilityLabel={saved ? 'Remove from saved' : 'Save listing'} onPress={() => void toggleSaved()} style={styles.roundButton}>
                <Bookmark color={saved ? marketplaceAccent : textColor} fill={saved ? marketplaceAccent : 'transparent'} size={18} />
              </Pressable>
              <Pressable
                accessibilityLabel="Contact seller"
                onPress={() => {
                  if (isPreview) {
                    showNotice('This preview listing cannot receive enquiries.');
                    return;
                  }
                  setMessageVisible(true);
                }}
                style={styles.roundButton}>
                <MessageCircle color={textColor} size={18} />
              </Pressable>
            </View>
          </>
        )}
      </View>

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {isPreview ? (
          <View style={styles.previewBanner}>
            <Text style={styles.previewLabel}>SAMPLE PREVIEW</Text>
            <Text style={styles.previewCopy}>Example only - this is not a live listing.</Text>
          </View>
        ) : null}
        <View style={[styles.heroWrap, { backgroundColor: surface }]}>
          {listing.photos.length ? (
            <ScrollView
              horizontal
              onMomentumScrollEnd={({ nativeEvent }) => {
                if (heroWidth > 0) setPhotoIndex(Math.round(nativeEvent.contentOffset.x / heroWidth));
              }}
              pagingEnabled
              showsHorizontalScrollIndicator={false}>
              {listing.photos.map((photo) => (
                <ExpoImage
                  key={photo.url}
                  source={{ uri: photo.url }}
                  style={{ width: heroWidth, height: 330 }}
                  contentFit="cover"
                />
              ))}
            </ScrollView>
          ) : (
            <View style={[styles.heroPlaceholder, { backgroundColor: dark ? '#211C15' : '#E8ECF2' }]}>
              {listing.kind === 'job'
                ? <BriefcaseBusiness color={marketplaceAccent} size={42} />
                : <ShieldCheck color={marketplaceAccent} size={42} />}
            </View>
          )}
          {listing.photos.length > 1 ? (
            <View style={styles.photoCount}><Text style={styles.photoCountText}>{photoIndex + 1}/{listing.photos.length}</Text></View>
          ) : null}
        </View>

        <View style={styles.titleRow}>
          <View style={styles.titleCopy}>
            <Text style={[styles.listingTitle, { color: textColor }]}>{listing.title}</Text>
            <Text style={[styles.categoryText, { color: mutedColor }]}>{listing.category}</Text>
          </View>
          {condition ? (
            <View style={[styles.conditionBadge, { backgroundColor: dark ? '#262626' : '#E9EDF3' }]}>
              <Text style={[styles.conditionText, { color: textColor }]}>{condition}</Text>
            </View>
          ) : null}
        </View>
        <Text style={styles.price}>{price}</Text>
        <View style={styles.locationRow}>
          <MapPin color={mutedColor} size={14} />
          <Text style={[styles.locationText, { color: mutedColor }]}>{listing.locality}, Gwalior</Text>
          <Text style={[styles.dot, { color: mutedColor }]}>·</Text>
          <Clock3 color={mutedColor} size={13} />
          <Text style={[styles.locationText, { color: mutedColor }]}>{formatPostedDate(listing.createdAt)}</Text>
        </View>

        {listing.kind === 'job' ? (
          <View style={[styles.jobDetails, { backgroundColor: surface, borderColor: separator }]}>
            <DetailItem label="Company" value={listing.companyName || listing.sellerName} dark={dark} />
            <DetailItem label="Job type" value={formatMarketplaceJobType(listing.jobType)} dark={dark} />
            <DetailItem label="Experience" value={listing.experience || 'Not specified'} dark={dark} />
            <DetailItem label="Location" value={`${listing.locality}, Gwalior`} dark={dark} />
          </View>
        ) : null}

        <Pressable
          accessibilityRole="button"
          onPress={() => {
            if (isPreview) {
              showNotice('This sample seller profile is for preview only.');
              return;
            }
            router.push({ pathname: '/profile', params: { username: listing.sellerUsername } });
          }}
          style={[styles.sellerCard, { backgroundColor: surface, borderColor: separator }]}>
          <ExpoImage source={{ uri: listing.sellerAvatar }} style={styles.sellerAvatar} contentFit="cover" />
          <View style={styles.sellerCopy}>
            <Text style={[styles.sellerName, { color: textColor }]}>{listing.kind === 'job' ? listing.companyName || listing.sellerName : listing.sellerName}</Text>
            <Text style={[styles.sellerHandle, { color: mutedColor }]}>@{listing.sellerUsername}</Text>
          </View>
          <Text style={styles.profileLink}>{isPreview ? 'Sample profile' : 'View profile'}</Text>
        </Pressable>

        <View style={[styles.descriptionCard, { backgroundColor: surface, borderColor: separator }]}>
          <Text style={[styles.sectionTitle, { color: textColor }]}>{listing.kind === 'job' ? 'Job description' : 'Description'}</Text>
          <Text style={[styles.description, { color: mutedColor }]}>{listing.description}</Text>
        </View>
        {listing.kind === 'job' && listing.companyAbout ? (
          <View style={[styles.descriptionCard, { backgroundColor: surface, borderColor: separator }]}>
            <Text style={[styles.sectionTitle, { color: textColor }]}>About the company</Text>
            <Text style={[styles.description, { color: mutedColor }]}>{listing.companyAbout}</Text>
          </View>
        ) : null}

        {isMine ? (
          <Pressable
            onPress={() => router.push({ pathname: '/marketplace-create', params: { id: listing.id } })}
            style={styles.primaryButton}>
            <Check color="#17120B" size={16} />
            <Text style={styles.primaryButtonText}>Manage your listing</Text>
          </Pressable>
        ) : null}
        {!isMine && listing.contactPhone ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              if (isPreview) {
                showNotice('Preview listings have no contact number.');
                return;
              }
              void Linking.openURL(`tel:${listing.contactPhone}`).catch((linkError: unknown) => showNotice(linkError instanceof Error ? linkError.message : 'Could not open phone dialer.'));
            }}
            style={[styles.phoneButton, { borderColor: separator }]}>
            <Phone color={marketplaceAccent} size={16} />
            <Text style={[styles.phoneText, { color: textColor }]}>Call {listing.contactPhone}</Text>
          </Pressable>
        ) : null}
        {!isMine && listing.kind === 'job' ? (
          <>
            <Pressable
              onPress={() => {
                if (isPreview) {
                  showNotice('Preview jobs cannot receive applications.');
                  return;
                }
                setDraft('');
                setApplicationVisible(true);
              }}
              style={styles.primaryButton}>
              <Send color="#17120B" size={16} />
              <Text style={styles.primaryButtonText}>Apply Now</Text>
            </Pressable>
            <Pressable
              onPress={() => {
                if (isPreview) {
                  showNotice('This preview listing cannot receive enquiries.');
                  return;
                }
                setMessageVisible(true);
              }}
              style={[styles.phoneButton, { borderColor: separator }]}>
              <MessageCircle color={marketplaceAccent} size={16} />
              <Text style={[styles.phoneText, { color: textColor }]}>Contact employer</Text>
            </Pressable>
          </>
        ) : !isMine ? (
          <Pressable
            onPress={() => {
              if (isPreview) {
                showNotice('This preview listing cannot receive enquiries.');
                return;
              }
              setDraft('');
              setMessageVisible(true);
            }}
            style={styles.primaryButton}>
            <MessageCircle color="#17120B" size={16} />
            <Text style={styles.primaryButtonText}>{listing.kind === 'service' ? 'Contact Service Provider' : 'Chat with Seller'}</Text>
          </Pressable>
        ) : null}
      </ScrollView>

      {notice ? <View style={styles.notice}><Text style={styles.noticeText}>{notice}</Text></View> : null}
      <FeedBottomNav
        activeTab="Market"
        onCreate={openCreateSheet}
        onNotice={showNotice}
      />

      <ActionModal
        visible={messageVisible}
        dark={dark}
        title={listing.kind === 'job' ? 'Contact employer' : listing.kind === 'service' ? 'Contact provider' : 'Chat with seller'}
        subtitle="Send a quick enquiry, then continue the conversation in Inbox."
        value={draft}
        onChangeText={setDraft}
        onClose={() => setMessageVisible(false)}
        onSubmit={() => void openChat()}
        busy={busy}
        submitLabel="Send enquiry"
      />
      <ActionModal
        visible={applicationVisible}
        dark={dark}
        title="Apply for this job"
        subtitle="Introduce yourself to the employer."
        value={draft}
        onChangeText={setDraft}
        onClose={() => setApplicationVisible(false)}
        onSubmit={() => void applyToJob()}
        busy={busy}
        submitLabel="Submit application"
        placeholder="Write a short note about your experience..."
      />
    </SafeAreaView>
  );
}

function DetailItem({ label, value, dark }: { label: string; value: string; dark: boolean }) {
  return (
    <View style={styles.detailItem}>
      <Text style={[styles.detailLabel, { color: dark ? '#929292' : '#77849A' }]}>{label}</Text>
      <Text style={[styles.detailValue, { color: dark ? '#F5F5F5' : '#17243A' }]}>{value}</Text>
    </View>
  );
}

function ActionModal({
  visible,
  dark,
  title,
  subtitle,
  value,
  onChangeText,
  onClose,
  onSubmit,
  busy,
  submitLabel,
  placeholder = 'I’m interested. Could you share more details?',
}: {
  visible: boolean;
  dark: boolean;
  title: string;
  subtitle: string;
  value: string;
  onChangeText: (value: string) => void;
  onClose: () => void;
  onSubmit: () => void;
  busy: boolean;
  submitLabel: string;
  placeholder?: string;
}) {
  return (
    <Modal animationType="slide" onRequestClose={onClose} transparent visible={visible}>
      <View style={styles.modalOverlay}>
        <Pressable onPress={onClose} style={StyleSheet.absoluteFill} />
        <View style={[styles.actionSheet, { backgroundColor: dark ? '#171717' : '#FFFFFF' }]}>
          <Text style={[styles.actionTitle, { color: dark ? '#F5F5F5' : '#17243A' }]}>{title}</Text>
          <Text style={styles.actionSubtitle}>{subtitle}</Text>
          <TextInput
            maxLength={2000}
            multiline
            onChangeText={onChangeText}
            placeholder={placeholder}
            placeholderTextColor={dark ? '#858585' : '#8993A2'}
            style={[styles.actionInput, { backgroundColor: dark ? '#242424' : '#F6F8FC', color: dark ? '#F5F5F5' : '#17243A' }]}
            textAlignVertical="top"
            value={value}
          />
          <View style={styles.actionButtons}>
            <Pressable onPress={onClose} style={[styles.cancelButton, { borderColor: dark ? marketplaceBorder : '#E5EAF2' }]}>
              <Text style={[styles.cancelButtonText, { color: dark ? '#E6E6E6' : '#596579' }]}>Cancel</Text>
            </Pressable>
            <Pressable disabled={busy} onPress={onSubmit} style={[styles.primaryButton, styles.modalSubmit, busy && styles.disabledButton]}>
              {busy ? <ActivityIndicator color="#17120B" /> : <Check color="#17120B" size={16} />}
              <Text style={styles.primaryButtonText}>{submitLabel}</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

function formatSalary(min: number | null, max: number | null) {
  if (min === null && max === null) return 'Salary not specified';
  const minimum = min === null ? '' : new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 }).format(min);
  const maximum = max === null ? '' : new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 }).format(max);
  return `${minimum && maximum ? `₹${minimum}–₹${maximum}` : `₹${minimum || maximum}`}/month`;
}

function formatPostedDate(createdAt: string) {
  const days = Math.max(0, Math.floor((Date.now() - new Date(createdAt).getTime()) / 86_400_000));
  if (days === 0) return 'Today';
  if (days === 1) return 'Yesterday';
  return `${days} days ago`;
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    width: '100%',
    maxWidth: 560,
    alignSelf: 'center',
  },
  loading: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    padding: 22,
  },
  errorMessage: {
    fontSize: 12,
    textAlign: 'center',
  },
  topBar: {
    minHeight: 52,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 15,
  },
  previewMarketplaceHeader: {
    minHeight: 58,
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  marketplaceHeaderTitle: {
    fontSize: 24,
    fontWeight: '800',
    letterSpacing: -0.5,
  },
  marketplaceHeaderLocation: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginTop: 3,
  },
  marketplaceHeaderLocationText: {
    fontSize: 12,
    fontWeight: '600',
  },
  topActions: {
    flexDirection: 'row',
    gap: 9,
  },
  roundButton: {
    width: 38,
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 19,
  },
  content: {
    gap: 14,
    paddingHorizontal: 16,
    paddingBottom: 112,
  },
  previewBanner: {
    gap: 4,
    paddingHorizontal: 13,
    paddingVertical: 11,
    borderWidth: 1,
    borderColor: 'rgba(246, 164, 75, 0.35)',
    borderRadius: 14,
    backgroundColor: 'rgba(246, 164, 75, 0.1)',
  },
  previewLabel: {
    color: marketplaceAccent,
    fontSize: 9,
    fontWeight: '900',
    letterSpacing: 0.8,
  },
  previewCopy: {
    color: '#C4B9A8',
    fontSize: 10,
  },
  heroWrap: {
    height: 330,
    overflow: 'hidden',
    position: 'relative',
    borderRadius: 19,
  },
  heroPlaceholder: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  photoCount: {
    position: 'absolute',
    right: 12,
    bottom: 12,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 12,
    backgroundColor: 'rgba(0,0,0,0.65)',
  },
  photoCountText: {
    color: '#FFFFFF',
    fontSize: 9,
    fontWeight: '700',
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  titleCopy: {
    flex: 1,
    gap: 4,
  },
  listingTitle: {
    fontSize: 21,
    fontWeight: '800',
  },
  categoryText: {
    fontSize: 10,
  },
  conditionBadge: {
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 11,
  },
  conditionText: {
    fontSize: 9,
    fontWeight: '700',
  },
  price: {
    marginTop: -7,
    color: marketplaceAccent,
    fontSize: 21,
    fontWeight: '900',
  },
  locationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  locationText: {
    fontSize: 10,
  },
  dot: {
    marginHorizontal: 1,
  },
  jobDetails: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
    padding: 13,
    borderWidth: 1,
    borderRadius: 15,
  },
  detailItem: {
    width: '46%',
    gap: 4,
  },
  detailLabel: {
    fontSize: 9,
  },
  detailValue: {
    fontSize: 11,
    fontWeight: '700',
  },
  sellerCard: {
    minHeight: 69,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 10,
    borderWidth: 1,
    borderRadius: 15,
  },
  sellerAvatar: {
    width: 43,
    height: 43,
    borderRadius: 22,
  },
  sellerCopy: {
    flex: 1,
    gap: 4,
  },
  sellerName: {
    fontSize: 11,
    fontWeight: '800',
  },
  sellerHandle: {
    fontSize: 9,
  },
  profileLink: {
    color: marketplaceAccent,
    fontSize: 9,
    fontWeight: '700',
  },
  descriptionCard: {
    gap: 9,
    padding: 13,
    borderWidth: 1,
    borderRadius: 15,
  },
  sectionTitle: {
    fontSize: 12,
    fontWeight: '800',
  },
  description: {
    fontSize: 11,
    lineHeight: 17,
  },
  phoneButton: {
    minHeight: 42,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderWidth: 1,
    borderRadius: 14,
  },
  phoneText: {
    fontSize: 10,
    fontWeight: '700',
  },
  primaryButton: {
    minHeight: 47,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 16,
    borderRadius: 15,
    backgroundColor: marketplaceAccent,
  },
  primaryButtonText: {
    color: '#17120B',
    fontSize: 11,
    fontWeight: '800',
  },
  disabledButton: {
    opacity: 0.6,
  },
  notice: {
    position: 'absolute',
    bottom: 89,
    alignSelf: 'center',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 18,
    backgroundColor: '#282828',
  },
  noticeText: {
    color: '#FFFFFF',
    fontSize: 10,
  },
  modalOverlay: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(0,0,0,0.6)',
  },
  actionSheet: {
    gap: 9,
    paddingHorizontal: 18,
    paddingTop: 22,
    paddingBottom: 28,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
  },
  actionTitle: {
    fontSize: 19,
    fontWeight: '800',
  },
  actionSubtitle: {
    color: '#929292',
    fontSize: 10,
  },
  actionInput: {
    minHeight: 100,
    marginTop: 5,
    padding: 12,
    borderRadius: 13,
    fontSize: 11,
  },
  actionButtons: {
    flexDirection: 'row',
    gap: 9,
  },
  cancelButton: {
    minHeight: 45,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 17,
    borderWidth: 1,
    borderRadius: 14,
  },
  cancelButtonText: {
    fontSize: 10,
    fontWeight: '700',
  },
  modalSubmit: {
    flex: 1,
  },
});
