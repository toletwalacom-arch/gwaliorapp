import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
// Expo Router is supplied by the app runtime; this also keeps editor type resolution from requiring a separate package declaration.
// @ts-ignore expo-router module types
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import {
  BriefcaseBusiness,
  ChevronDown,
  MapPin,
  Search,
  ShoppingBag,
  SlidersHorizontal,
  Sparkles,
  Store,
  Wrench,
} from 'lucide-react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { FeedBottomNav } from '@/components/feed-bottom-nav';
import { useMarketplaceCreateSheet } from '@/components/marketplace-create-sheet';
import {
  MarketplaceListingCard,
  MarketplaceSectionHeading,
  gwaliorLocalities,
  marketplaceAccent,
  marketplaceBackground,
  marketplaceBorder,
  marketplaceSurface,
} from '@/components/marketplace-ui';
import {
  fetchMarketplaceListings,
  fetchSavedMarketplaceListingIds,
  setMarketplaceListingSaved,
  type MarketplaceKind,
  type MarketplaceListing,
} from '@/lib/marketplace';
import { useAppColorScheme } from '@/hooks/app-theme';
import { getMarketplaceDemoListings } from '@/lib/marketplace-demo-data';
import { getCachedData, setCachedData } from '@/lib/data-cache';
import {
  readPersistedMarketplaceListings,
  writePersistedMarketplaceListings,
} from '@/lib/persisted-marketplace-cache';
import { supabase } from '@/lib/supabase';

type MarketplaceTab = 'Recommended' | 'Buy & Sell' | 'Jobs' | 'Services';
let marketplaceRealtimeChannelSequence = 0;

function marketplaceCacheKey(kind?: MarketplaceKind) {
  return `marketplace:listings:${kind ?? 'recommended'}`;
}

export default function MarketplaceScreen() {
  const router = useRouter();
  const routeParams = useLocalSearchParams<{ kind?: string }>();
  const { openCreateSheet } = useMarketplaceCreateSheet();
  const dark = useAppColorScheme() === 'dark';
  const [activeTab, setActiveTab] = useState<MarketplaceTab>('Recommended');
  const [locality, setLocality] = useState('');
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [localityPickerVisible, setLocalityPickerVisible] = useState(false);

  const kind: MarketplaceKind | undefined = activeTab === 'Buy & Sell'
    ? 'product'
    : activeTab === 'Jobs' ? 'job' : activeTab === 'Services' ? 'service' : undefined;
  const marketCacheKey = useMemo(
    () => marketplaceCacheKey(kind),
    [kind],
  );
  const [listings, setListings] = useState<MarketplaceListing[]>(() =>
    getCachedData<MarketplaceListing[]>(marketCacheKey) ?? [],
  );
  const [savedIds, setSavedIds] = useState<string[]>(() =>
    getCachedData<string[]>('marketplace:saved-listing-ids') ?? [],
  );

  useEffect(() => {
    let active = true;
    void readPersistedMarketplaceListings(kind).then((cachedListings) => {
      if (!active) return;
      const currentListings = getCachedData<MarketplaceListing[]>(marketCacheKey);
      if (currentListings?.length) {
        setListings(currentListings);
        setLoading(false);
        return;
      }
      if (!cachedListings.length) return;
      setListings(cachedListings);
      setLoading(false);
      setCachedData(marketCacheKey, cachedListings);
    });
    return () => {
      active = false;
    };
  }, [kind, marketCacheKey]);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search.trim()), 250);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    if (routeParams.kind === 'job') chooseTab('Jobs');
    else if (routeParams.kind === 'product') chooseTab('Buy & Sell');
    else if (routeParams.kind === 'service') chooseTab('Services');
  }, [routeParams.kind]);

  const loadListings = useCallback(async (background = false) => {
    const isDefaultView = !locality && !debouncedSearch;
    if (isDefaultView) {
      const cachedListings = getCachedData<MarketplaceListing[]>(marketCacheKey);
      if (cachedListings?.length) {
        setListings(cachedListings);
        setLoading(false);
      } else if (!background) {
        setLoading(true);
      }
    } else if (!background) {
      setLoading(true);
    }
    try {
      const [nextListings, nextSavedIds] = await Promise.all([
        fetchMarketplaceListings({
          kind,
          locality: locality || undefined,
          query: debouncedSearch || undefined,
          limit: 60,
        }),
        fetchSavedMarketplaceListingIds(),
      ]);
      setListings((current) => {
        const byId = new Map([...current, ...nextListings].map((listing) => [listing.id, listing]));
        for (const listing of nextListings) byId.set(listing.id, listing);
        const merged = [...byId.values()].sort((a, b) =>
          (b.updatedAt || b.createdAt).localeCompare(a.updatedAt || a.createdAt),
        );
        if (isDefaultView) {
          setCachedData(marketCacheKey, nextListings);
          void writePersistedMarketplaceListings(nextListings, kind);
          return nextListings;
        }
        return merged;
      });
      setSavedIds(nextSavedIds);
      setCachedData('marketplace:saved-listing-ids', nextSavedIds);
      setError('');
    } catch (loadError) {
      const message = loadError instanceof Error ? loadError.message : 'Could not load Marketplace.';
      setError(message);
      if (background) setNotice(message);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [debouncedSearch, kind, locality, marketCacheKey]);

  useEffect(() => {
    let active = true;
    const channel = supabase
      .channel(`marketplace:${kind ?? 'recommended'}:${Date.now()}:${++marketplaceRealtimeChannelSequence}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'marketplace_listings',
          ...(kind ? { filter: `kind=eq.${kind}` } : {}),
        },
        () => {
          if (active) void loadListings(true);
        },
      )
      .subscribe();
    return () => {
      active = false;
      void supabase.removeChannel(channel);
    };
  }, [kind, loadListings]);

  useFocusEffect(
    useCallback(() => {
      void loadListings();
    }, [loadListings]),
  );

  function chooseTab(tab: MarketplaceTab) {
    setActiveTab(tab);
    setError('');
    const nextKind: MarketplaceKind | undefined =
      tab === 'Buy & Sell' ? 'product' : tab === 'Jobs' ? 'job' : tab === 'Services' ? 'service' : undefined;
    const cached = getCachedData<MarketplaceListing[]>(marketplaceCacheKey(nextKind)) ?? [];
    setListings(cached);
    setLoading(!cached.length);
  }

  function toggleCategory(tab: Exclude<MarketplaceTab, 'Recommended'>) {
    chooseTab(activeTab === tab ? 'Recommended' : tab);
  }

  async function toggleSaved(listing: MarketplaceListing) {
    const wasSaved = savedIds.includes(listing.id);
    setSavedIds((current) => wasSaved
      ? current.filter((id) => id !== listing.id)
      : [...current, listing.id]);
    try {
      await setMarketplaceListingSaved(listing.id, !wasSaved);
    } catch (saveError) {
      setSavedIds((current) => wasSaved
        ? [...current, listing.id]
        : current.filter((id) => id !== listing.id));
      setNotice(saveError instanceof Error ? saveError.message : 'Could not update saved listing.');
    }
  }

  function showNotice(message: string) {
    setNotice(message);
    setTimeout(() => setNotice(''), 2400);
  }

  const foreground = dark ? '#F5F5F5' : '#17243A';
  const muted = dark ? '#A3A3A3' : '#77849A';
  const surface = dark ? marketplaceSurface : '#FFFFFF';
  const separator = dark ? marketplaceBorder : '#E5EAF2';
  const pageBackground = dark ? marketplaceBackground : '#F6F7FB';
  const demoListings = getMarketplaceDemoListings(kind).filter((listing) =>
    (!locality || listing.locality === locality) && !search.trim(),
  );
  const demoIds = new Set(demoListings.map((listing) => listing.id));
  const visibleListings = [...listings, ...demoListings];

  return (
    <SafeAreaView edges={['top', 'bottom']} style={[styles.safeArea, { backgroundColor: pageBackground }]}>
      <StatusBar barStyle={dark ? 'light-content' : 'dark-content'} />
      <View style={styles.fixedTop}>
        <View style={styles.header}>
          <View style={styles.heading}>
            <View style={styles.titleStack}>
              <Text style={[styles.eyebrow, { color: marketplaceAccent }]}>YOUR LOCAL MARKET</Text>
              <Text style={[styles.title, { color: foreground }]}>Marketplace</Text>
            </View>
            <View style={styles.headerActions}>
              <Pressable
                accessibilityLabel="My Marketplace dashboard"
                accessibilityRole="button"
                onPress={() => router.push('/marketplace-dashboard')}
                style={({ pressed }) => [
                  styles.dashboardButton,
                  { backgroundColor: surface, borderColor: separator },
                  pressed && styles.pressed,
                ]}>
                <Store color={foreground} size={19} strokeWidth={1.9} />
              </Pressable>
            </View>
          </View>
          <Pressable
            accessibilityRole="button"
            onPress={() => setLocalityPickerVisible(true)}
            style={({ pressed }) => [
              styles.location,
              { backgroundColor: dark ? '#17191F' : '#FFFFFF', borderColor: separator },
              pressed && styles.pressed,
            ]}>
            <MapPin color={marketplaceAccent} size={15} strokeWidth={2.2} />
            <Text style={[styles.locationText, { color: foreground }]}>
              {locality || 'Gwalior'}
            </Text>
            <Text style={[styles.locationHint, { color: muted }]}>· Madhya Pradesh</Text>
            <ChevronDown color={muted} size={14} />
          </Pressable>
          <View style={[styles.searchBox, { backgroundColor: surface, borderColor: separator }]}>
            <Search color={muted} size={18} strokeWidth={2} />
            <TextInput
              accessibilityLabel="Search products, jobs and services"
              onChangeText={setSearch}
              placeholder="Search products, jobs, services..."
              placeholderTextColor={muted}
              returnKeyType="search"
              style={[styles.searchInput, { color: foreground }]}
              value={search}
            />
            <Pressable
              accessibilityLabel="Filter by locality"
              accessibilityRole="button"
              onPress={() => setLocalityPickerVisible(true)}
              style={({ pressed }) => [
                styles.filterButton,
                { backgroundColor: dark ? '#272A31' : '#F3F5F8' },
                pressed && styles.pressed,
              ]}>
              <SlidersHorizontal color={foreground} size={17} strokeWidth={1.9} />
            </Pressable>
          </View>
        </View>

        <Text style={[styles.categoryEyebrow, { color: muted }]}>EXPLORE BY CATEGORY</Text>
        <View style={styles.categoryGrid}>
          <CategoryTile
            title="Buy & Sell"
            subtitle="Find great deals"
            accent="#3478E5"
            iconBackground="#EAF1FF"
            dark={dark}
            selected={activeTab === 'Buy & Sell'}
            icon={<ShoppingBag color="#3478E5" size={21} strokeWidth={2} />}
            onPress={() => toggleCategory('Buy & Sell')}
          />
          <CategoryTile
            title="Jobs"
            subtitle="Local openings"
            accent="#229879"
            iconBackground="#E6F6F0"
            dark={dark}
            selected={activeTab === 'Jobs'}
            icon={<BriefcaseBusiness color="#229879" size={21} strokeWidth={2} />}
            onPress={() => toggleCategory('Jobs')}
          />
          <CategoryTile
            title="Services"
            subtitle="Trusted experts"
            accent="#D98535"
            iconBackground="#FFF1E3"
            dark={dark}
            selected={activeTab === 'Services'}
            icon={<Wrench color="#D98535" size={21} strokeWidth={2} />}
            onPress={() => toggleCategory('Services')}
          />
        </View>
      </View>

      <View style={styles.pinnedSectionHeading}>
        <MarketplaceSectionHeading
          title={listingHeading(activeTab)}
          action={activeTab === 'Recommended' ? 'See all' : undefined}
          actionColor={dark ? '#FFC777' : '#A86111'}
          dark={dark}
          onAction={() => chooseTab('Buy & Sell')}
        />
        {demoListings.length > 0 ? (
          <Text style={[styles.sampleNote, { color: muted }]}>
            Preview picks are marked SAMPLE · live listings appear first
          </Text>
        ) : null}
      </View>

      <ScrollView
        contentContainerStyle={styles.listScrollContent}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            tintColor={marketplaceAccent}
            onRefresh={() => {
              setRefreshing(true);
              void loadListings(true);
            }}
          />
        }
        showsVerticalScrollIndicator={false}>
        {visibleListings.length === 0 ? (
          loading ? (
            <View style={styles.stateWrap}>
              <ActivityIndicator color={marketplaceAccent} />
              <Text style={[styles.stateText, { color: muted }]}>Finding local listings…</Text>
            </View>
          ) : (
            <View style={styles.stateWrap}>
              <View style={[styles.emptyIcon, { backgroundColor: surface }]}>
                <Sparkles color={marketplaceAccent} size={24} />
              </View>
              <Text style={[styles.stateTitle, { color: foreground }]}>{emptyTitle(activeTab)}</Text>
              <Text style={[styles.stateText, { color: muted }]}>{emptyDescription(activeTab)}</Text>
              <Pressable onPress={openCreateSheet} style={styles.retryButton}>
                <Text style={styles.retryText}>Create a listing</Text>
              </Pressable>
            </View>
          )
        ) : (
          <View style={styles.listingGrid}>
            {visibleListings.map((listing) => {
              const isSample = demoIds.has(listing.id);
              return (
              <MarketplaceListingCard
                key={listing.id}
                dark={dark}
                listing={listing}
                variant="trending"
                sample={isSample}
                onPress={() => router.push({ pathname: '/marketplace-listing', params: { id: listing.id } })}
                saved={!isSample && savedIds.includes(listing.id)}
                onSave={() => {
                  if (isSample) {
                    showNotice('Preview listings cannot be saved.');
                    return;
                  }
                  void toggleSaved(listing);
                }}
              />
              );
            })}
          </View>
        )}
        {error ? (
          <View style={styles.errorBanner}>
            <Text style={styles.errorText}>{`Live listings could not load: ${error}`}</Text>
            <Pressable onPress={() => void loadListings()} style={styles.retryButton}>
              <Text style={styles.retryText}>Retry</Text>
            </Pressable>
          </View>
        ) : loading && listings.length === 0 && visibleListings.length > 0 ? (
          <View style={styles.loadingHint}>
            <ActivityIndicator color={marketplaceAccent} size="small" />
            <Text style={[styles.loadingHintText, { color: muted }]}>Loading local listings…</Text>
          </View>
        ) : null}
      </ScrollView>

      {notice ? (
        <View style={styles.notice}><Text style={styles.noticeText}>{notice}</Text></View>
      ) : null}
      <FeedBottomNav
        activeTab="Market"
        onCreate={openCreateSheet}
        onNotice={showNotice}
      />
      <Modal
        animationType="slide"
        onRequestClose={() => setLocalityPickerVisible(false)}
        transparent
        visible={localityPickerVisible}>
        <View style={styles.locationModal}>
          <Pressable onPress={() => setLocalityPickerVisible(false)} style={StyleSheet.absoluteFill} />
          <View style={[styles.locationSheet, { backgroundColor: dark ? '#171717' : '#FFFFFF' }]}>
            <Text style={[styles.locationSheetTitle, { color: foreground }]}>Choose locality</Text>
            {['All Gwalior', ...gwaliorLocalities].map((place) => (
              <Pressable
                key={place}
                onPress={() => {
                  setLocality(place === 'All Gwalior' ? '' : place);
                  setLocalityPickerVisible(false);
                }}
                style={[styles.locationOption, { borderBottomColor: separator }]}>
                <Text style={[styles.locationOptionText, { color: (locality || 'All Gwalior') === place ? marketplaceAccent : foreground }]}>
                  {place}
                </Text>
              </Pressable>
            ))}
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

function CategoryTile({
  title,
  subtitle,
  accent,
  iconBackground,
  dark,
  selected,
  icon,
  onPress,
}: {
  title: string;
  subtitle: string;
  accent: string;
  iconBackground: string;
  dark: boolean;
  selected: boolean;
  icon: ReactNode;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={({ pressed }) => {
        const backgroundColor = dark
          ? selected ? '#28221A' : '#17191F'
          : selected ? '#FFF8EF' : '#FFFFFF';
        const borderColor = selected
          ? dark ? '#9E682B' : '#F0C58E'
          : dark ? '#2B2F38' : '#E9ECF2';
        return [
          styles.categoryTile,
          { backgroundColor, borderColor },
          pressed && styles.pressed,
        ];
      }}>
      <View style={[
        styles.categoryIcon,
        { backgroundColor: dark ? `${accent}24` : iconBackground },
      ]}>
        {icon}
      </View>
      <Text style={[styles.categoryTitle, { color: dark ? '#F5F5F5' : '#17243A' }]}>{title}</Text>
      <Text style={[styles.categorySubtitle, { color: dark ? '#A3A3A3' : '#77849A' }]}>{subtitle}</Text>
    </Pressable>
  );
}

function listingHeading(tab: MarketplaceTab) {
  if (tab === 'Buy & Sell') return 'Fresh finds near you';
  if (tab === 'Jobs') return 'Opportunities near you';
  if (tab === 'Services') return 'Local experts near you';
  return 'Trending near you';
}

function emptyTitle(tab: MarketplaceTab) {
  if (tab === 'Buy & Sell') return 'No products yet';
  if (tab === 'Jobs') return 'No job opportunities yet';
  if (tab === 'Services') return 'No local experts yet';
  return 'Be the first to list';
}

function emptyDescription(tab: MarketplaceTab) {
  if (tab === 'Buy & Sell') return 'New products and pre-loved finds will appear here.';
  if (tab === 'Jobs') return 'Local job opportunities will appear here.';
  if (tab === 'Services') return 'Local service providers will appear here.';
  return 'Great local finds and opportunities start here.';
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
  },
  fixedTop: {
    gap: 13,
    paddingHorizontal: 20,
    paddingTop: 12,
  },
  pinnedSectionHeading: {
    paddingHorizontal: 20,
    paddingBottom: 9,
  },
  listScrollContent: {
    gap: 15,
    paddingHorizontal: 20,
    paddingBottom: 122,
  },
  content: {
    gap: 15,
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 122,
  },
  header: {
    gap: 12,
  },
  heading: {
    minHeight: 55,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  titleStack: {
    gap: 2,
  },
  eyebrow: {
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 1.6,
  },
  title: {
    fontSize: 29,
    fontWeight: '800',
    letterSpacing: -0.8,
  },
  location: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 7,
    minHeight: 38,
    paddingHorizontal: 11,
    borderWidth: 1,
    borderRadius: 13,
  },
  locationHint: {
    fontSize: 11,
  },
  locationText: {
    fontSize: 12,
    fontWeight: '700',
  },
  headerActions: {
    flexDirection: 'row',
  },
  dashboardButton: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderRadius: 16,
  },
  searchBox: {
    height: 54,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 13,
    borderWidth: 1,
    borderRadius: 18,
  },
  searchInput: {
    flex: 1,
    paddingVertical: 0,
    fontSize: 13,
  },
  filterButton: {
    width: 34,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 12,
  },
  categoryEyebrow: {
    marginBottom: -4,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 1,
  },
  categoryGrid: {
    flexDirection: 'row',
    gap: 9,
  },
  categoryTile: {
    flex: 1,
    minHeight: 112,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    paddingHorizontal: 6,
    paddingVertical: 10,
    borderWidth: 1,
    borderRadius: 20,
  },
  categoryIcon: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 14,
  },
  categoryTitle: {
    fontSize: 11,
    fontWeight: '800',
  },
  categorySubtitle: {
    fontSize: 9,
  },
  localityRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  localityChip: {
    paddingHorizontal: 9,
    paddingVertical: 6,
    borderWidth: 1,
    borderRadius: 14,
  },
  localityChipText: {
    fontSize: 9,
    fontWeight: '600',
  },
  listingGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    paddingBottom: 8,
  },
  jobList: {
    gap: 9,
  },
  stateWrap: {
    minHeight: 250,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 11,
    paddingHorizontal: 22,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 11,
    borderWidth: 1,
    borderColor: 'rgba(228,94,105,0.35)',
    borderRadius: 13,
    backgroundColor: 'rgba(228,94,105,0.08)',
  },
  errorText: {
    flex: 1,
    color: '#F08A91',
    fontSize: 9,
    lineHeight: 14,
  },
  loadingHint: {
    minHeight: 28,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  loadingHintText: {
    fontSize: 10,
  },
  sampleNote: {
    marginTop: -2,
    fontSize: 10,
    lineHeight: 14,
  },
  emptyIcon: {
    width: 56,
    height: 56,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 18,
  },
  stateTitle: {
    fontSize: 16,
    fontWeight: '800',
  },
  stateText: {
    fontSize: 11,
    lineHeight: 16,
    textAlign: 'center',
  },
  retryButton: {
    minHeight: 38,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
    borderRadius: 20,
    backgroundColor: marketplaceAccent,
  },
  retryText: {
    color: '#17120B',
    fontSize: 10,
    fontWeight: '800',
  },
  notice: {
    position: 'absolute',
    bottom: 88,
    alignSelf: 'center',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 18,
    backgroundColor: '#252525',
  },
  noticeText: {
    color: '#FFFFFF',
    fontSize: 10,
  },
  locationModal: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(0,0,0,0.58)',
  },
  locationSheet: {
    gap: 2,
    paddingHorizontal: 18,
    paddingTop: 20,
    paddingBottom: 30,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
  },
  locationSheetTitle: {
    marginBottom: 8,
    fontSize: 16,
    fontWeight: '800',
  },
  locationOption: {
    minHeight: 43,
    justifyContent: 'center',
    borderBottomWidth: 1,
  },
  locationOptionText: {
    fontSize: 11,
    fontWeight: '600',
  },
  pressed: {
    opacity: 0.8,
  },
});
