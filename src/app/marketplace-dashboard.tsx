import { useCallback, useState } from 'react';
import { Alert, Platform, Pressable, ScrollView, StatusBar, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { ArrowLeft, BriefcaseBusiness, Eye, Heart, MessageCircle, Plus, Store } from 'lucide-react-native';
import { Image as ExpoImage } from 'expo-image';
import { SafeAreaView } from 'react-native-safe-area-context';
import { FeedBottomNav } from '@/components/feed-bottom-nav';
import {
  formatMarketplacePrice,
  formatMarketplaceStatus,
  marketplaceAccent,
  marketplaceBackground,
  marketplaceBorder,
  marketplaceSurface,
} from '@/components/marketplace-ui';
import { useAppColorScheme } from '@/hooks/app-theme';
import { useMarketplaceCreateSheet } from '@/components/marketplace-create-sheet';
import {
  deleteMarketplaceListing,
  fetchMarketplaceDashboardStats,
  fetchMyMarketplaceListings,
  setMarketplaceListingStatus,
  type MarketplaceDashboardStats,
  type MarketplaceKind,
  type MarketplaceListing,
} from '@/lib/marketplace';

type DashboardTab = 'All' | 'Products' | 'Jobs' | 'Services';
const tabs: DashboardTab[] = ['All', 'Products', 'Jobs', 'Services'];

const emptyStats: MarketplaceDashboardStats = {
  activeListings: 0,
  totalViews: 0,
  enquiriesReceived: 0,
  savedListings: 0,
  applicationsReceived: 0,
};

export default function MarketplaceDashboardScreen() {
  const router = useRouter();
  const { openCreateSheet } = useMarketplaceCreateSheet();
  const dark = useAppColorScheme() === 'dark';
  const [listings, setListings] = useState<MarketplaceListing[]>([]);
  const [stats, setStats] = useState(emptyStats);
  const [tab, setTab] = useState<DashboardTab>('All');
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [nextListings, nextStats] = await Promise.all([
        fetchMyMarketplaceListings(),
        fetchMarketplaceDashboardStats(),
      ]);
      setListings(nextListings);
      setStats(nextStats);
      setError('');
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Could not load your Marketplace dashboard.');
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(useCallback(() => {
    void load();
  }, [load]));

  function showNotice(message: string) {
    setNotice(message);
    setTimeout(() => setNotice(''), 2400);
  }

  async function changeStatus(listing: MarketplaceListing, status: MarketplaceListing['status']) {
    setBusyId(listing.id);
    try {
      await setMarketplaceListingStatus(listing.id, status);
      await load();
    } catch (statusError) {
      showNotice(statusError instanceof Error ? statusError.message : 'Could not update listing.');
    } finally {
      setBusyId('');
    }
  }

  function confirmDelete(listing: MarketplaceListing) {
    const removeListing = () => {
      setBusyId(listing.id);
      void deleteMarketplaceListing(listing.id)
        .then(() => load())
        .catch((deleteError: unknown) => showNotice(deleteError instanceof Error ? deleteError.message : 'Could not delete listing.'))
        .finally(() => setBusyId(''));
    };
    if (Platform.OS === 'web') {
      if (typeof window !== 'undefined' && window.confirm('Delete this listing? This will permanently remove the listing and its photos.')) {
        removeListing();
      }
      return;
    }
    Alert.alert(
      'Delete listing?',
      'This will permanently remove the listing and its photos.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete', style: 'destructive', onPress: removeListing },
      ],
    );
  }

  const filteredListings = listings.filter((listing) => {
    if (tab === 'Products') return listing.kind === 'product';
    if (tab === 'Jobs') return listing.kind === 'job';
    if (tab === 'Services') return listing.kind === 'service';
    return true;
  });
  const surface = dark ? marketplaceSurface : '#FFFFFF';
  const foreground = dark ? '#F5F5F5' : '#17243A';
  const muted = dark ? '#A3A3A3' : '#77849A';
  const border = dark ? marketplaceBorder : '#E5EAF2';

  return (
    <SafeAreaView edges={['top', 'bottom']} style={[styles.safeArea, { backgroundColor: dark ? marketplaceBackground : '#F6F8FC' }]}>
      <StatusBar barStyle={dark ? 'light-content' : 'dark-content'} />
      <View style={styles.header}>
        <Pressable accessibilityLabel="Back to Marketplace" onPress={() => router.back()} style={styles.roundButton}>
          <ArrowLeft color={foreground} size={19} />
        </Pressable>
        <View style={styles.headerCopy}>
          <Text style={[styles.title, { color: foreground }]}>My Marketplace</Text>
          <Text style={[styles.subtitle, { color: muted }]}>Manage your listings and activity</Text>
        </View>
        <Pressable accessibilityLabel="Create a listing" onPress={() => router.push('/marketplace-create')} style={styles.addButton}>
          <Plus color="#17120B" size={20} />
        </Pressable>
      </View>

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.statsGrid}>
          <StatCard icon={<Store color={marketplaceAccent} size={17} />} label="Active listings" value={stats.activeListings} dark={dark} />
          <StatCard icon={<Eye color={marketplaceAccent} size={17} />} label="Total views" value={stats.totalViews} dark={dark} />
          <StatCard icon={<MessageCircle color={marketplaceAccent} size={17} />} label="Enquiries" value={stats.enquiriesReceived} dark={dark} onPress={() => router.push('/marketplace-activity?mode=enquiries')} />
          <StatCard icon={<Heart color={marketplaceAccent} size={17} />} label="Saved by people" value={stats.savedListings} dark={dark} />
        </View>

        <View style={styles.activityLinks}>
          <ActivityLink
            title="Company profile"
            subtitle="Manage your business details for job posts"
            dark={dark}
            onPress={() => router.push('/marketplace-company-profile')}
          />
          <ActivityLink
            title="Enquiries"
            subtitle={`${stats.enquiriesReceived} received`}
            count={stats.enquiriesReceived}
            dark={dark}
            onPress={() => router.push('/marketplace-activity?mode=enquiries')}
          />
          <ActivityLink
            title="Job applicants"
            subtitle={`${stats.applicationsReceived} applications`}
            count={stats.applicationsReceived}
            dark={dark}
            onPress={() => router.push('/marketplace-activity?mode=received')}
          />
          <ActivityLink
            title="My applications"
            subtitle="Jobs you applied to"
            dark={dark}
            onPress={() => router.push('/marketplace-activity?mode=mine')}
          />
          <ActivityLink
            title="Saved listings"
            subtitle="Your saved items, jobs and services"
            dark={dark}
            onPress={() => router.push('/marketplace-saved')}
          />
        </View>

        <View style={styles.sectionHeader}>
          <Text style={[styles.sectionTitle, { color: foreground }]}>My listings</Text>
          <Text style={[styles.listingCount, { color: muted }]}>{listings.length}</Text>
        </View>

        <ScrollView contentContainerStyle={styles.tabs} horizontal showsHorizontalScrollIndicator={false}>
          {tabs.map((item) => {
            const count = item === 'All'
              ? listings.length
              : listings.filter((listing) => listing.kind === dashboardKind(item)).length;
            return (
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ selected: tab === item }}
                key={item}
                onPress={() => setTab(item)}
                style={[styles.tab, tab === item ? styles.tabActive : { backgroundColor: surface, borderColor: border }]}>
                <Text style={[styles.tabText, { color: tab === item ? '#17120B' : foreground }]}>{item} ({count})</Text>
              </Pressable>
            );
          })}
        </ScrollView>

        {loading && listings.length === 0 ? (
          <Text style={[styles.emptyMessage, { color: muted }]}>Loading your listings…</Text>
        ) : error && listings.length === 0 ? (
          <View style={styles.emptyWrap}>
            <Text style={[styles.emptyMessage, { color: muted }]}>{error}</Text>
            <Pressable onPress={() => void load()} style={styles.smallButton}><Text style={styles.smallButtonText}>Try again</Text></Pressable>
          </View>
        ) : filteredListings.length === 0 ? (
          <View style={styles.emptyWrap}>
            <BriefcaseBusiness color={marketplaceAccent} size={30} />
            <Text style={[styles.emptyTitle, { color: foreground }]}>No listings yet</Text>
            <Text style={[styles.emptyMessage, { color: muted }]}>Create your first listing to reach local buyers and employers.</Text>
            <Pressable onPress={() => router.push('/marketplace-create')} style={styles.smallButton}>
              <Text style={styles.smallButtonText}>Create listing</Text>
            </Pressable>
          </View>
        ) : (
          <View style={styles.listingList}>
            {filteredListings.map((listing) => (
              <ListingManagementCard
                key={listing.id}
                listing={listing}
                dark={dark}
                busy={busyId === listing.id}
                onOpen={() => router.push({ pathname: '/marketplace-listing', params: { id: listing.id } })}
                onEdit={() => router.push({ pathname: '/marketplace-create', params: { id: listing.id } })}
                onStatus={(status) => void changeStatus(listing, status)}
                onDelete={() => confirmDelete(listing)}
              />
            ))}
          </View>
        )}
      </ScrollView>

      {notice ? <View style={styles.notice}><Text style={styles.noticeText}>{notice}</Text></View> : null}
      <FeedBottomNav
        activeTab="Market"
        onCreate={openCreateSheet}
        onNotice={showNotice}
      />
    </SafeAreaView>
  );
}

function dashboardKind(tab: DashboardTab): MarketplaceKind | null {
  if (tab === 'Products') return 'product';
  if (tab === 'Jobs') return 'job';
  if (tab === 'Services') return 'service';
  return null;
}

function StatCard({
  icon,
  label,
  value,
  dark,
  onPress,
}: {
  icon: React.ReactNode;
  label: string;
  value: number;
  dark: boolean;
  onPress?: () => void;
}) {
  return (
    <Pressable
      disabled={!onPress}
      onPress={onPress}
      style={[styles.statCard, { backgroundColor: dark ? marketplaceSurface : '#FFFFFF', borderColor: dark ? marketplaceBorder : '#E5EAF2' }]}>
      {icon}
      <Text style={[styles.statValue, { color: dark ? '#F5F5F5' : '#17243A' }]}>{formatNumber(value)}</Text>
      <Text style={styles.statLabel}>{label}</Text>
    </Pressable>
  );
}

function ActivityLink({
  title,
  subtitle,
  count,
  dark,
  onPress,
}: {
  title: string;
  subtitle: string;
  count?: number;
  dark: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      style={[styles.activityLink, { backgroundColor: dark ? '#1B1B1B' : '#FFFFFF', borderColor: dark ? marketplaceBorder : '#E5EAF2' }]}>
      <View style={styles.activityCopy}>
        <Text style={[styles.activityTitle, { color: dark ? '#F5F5F5' : '#17243A' }]}>{title}</Text>
        <Text style={styles.activitySubtitle}>{subtitle}</Text>
      </View>
      {count !== undefined ? <Text style={styles.activityCount}>{count}</Text> : <Text style={styles.activityArrow}>›</Text>}
    </Pressable>
  );
}

function ListingManagementCard({
  listing,
  dark,
  busy,
  onOpen,
  onEdit,
  onStatus,
  onDelete,
}: {
  listing: MarketplaceListing;
  dark: boolean;
  busy: boolean;
  onOpen: () => void;
  onEdit: () => void;
  onStatus: (status: MarketplaceListing['status']) => void;
  onDelete: () => void;
}) {
  const foreground = dark ? '#F5F5F5' : '#17243A';
  const currentStateAction = listing.status === 'active'
    ? { label: 'Pause', status: 'paused' as const }
    : listing.status === 'paused'
      ? { label: 'Resume', status: 'active' as const }
      : { label: 'Relist', status: 'active' as const };
  const closeAction = listing.kind === 'product'
    ? { label: 'Mark sold', status: 'sold' as const }
    : { label: 'Close', status: 'closed' as const };

  return (
    <View style={[styles.listingCard, { backgroundColor: dark ? marketplaceSurface : '#FFFFFF', borderColor: dark ? marketplaceBorder : '#E5EAF2' }]}>
      <Pressable onPress={onOpen} style={styles.listingMain}>
        <View style={styles.thumbnailWrap}>
          {listing.photos[0]?.url
            ? <ExpoImage source={{ uri: listing.photos[0].url }} style={StyleSheet.absoluteFill} contentFit="cover" />
            : <View style={[styles.thumbnailFallback, { backgroundColor: dark ? '#24201A' : '#F1F3F7' }]}><Store color={marketplaceAccent} size={20} /></View>}
        </View>
        <View style={styles.listingCopy}>
          <View style={styles.listingTitleRow}>
            <Text numberOfLines={1} style={[styles.listingTitle, { color: foreground }]}>{listing.title}</Text>
            <Text style={[styles.statusBadge, { color: listing.status === 'active' ? '#3BB77A' : '#B58A52' }]}>{formatMarketplaceStatus(listing.status)}</Text>
          </View>
          <Text style={styles.listingPrice}>
            {listing.kind === 'job' ? listing.companyName || 'Job' : formatMarketplacePrice(listing.price)}
          </Text>
          <Text numberOfLines={1} style={styles.listingMeta}>{listing.category} · {listing.locality}</Text>
        </View>
      </Pressable>
      <View style={styles.actions}>
        <ActionButton label="Edit" onPress={onEdit} dark={dark} />
        <ActionButton label={currentStateAction.label} disabled={busy} onPress={() => onStatus(currentStateAction.status)} dark={dark} />
        {listing.status === 'active' || listing.status === 'paused' ? (
          <ActionButton label={closeAction.label} disabled={busy} onPress={() => onStatus(closeAction.status)} dark={dark} />
        ) : null}
        <ActionButton label="Delete" disabled={busy} onPress={onDelete} destructive dark={dark} />
      </View>
    </View>
  );
}

function ActionButton({
  label,
  onPress,
  dark,
  disabled,
  destructive,
}: {
  label: string;
  onPress: () => void;
  dark: boolean;
  disabled?: boolean;
  destructive?: boolean;
}) {
  return (
    <Pressable
      disabled={disabled}
      onPress={onPress}
      style={[styles.actionButton, { borderColor: dark ? marketplaceBorder : '#E5EAF2' }, destructive && styles.destructiveButton, disabled && styles.disabled]}>
      <Text style={[styles.actionText, { color: destructive ? '#E45E69' : dark ? '#D8D8D8' : '#526077' }]}>{label}</Text>
    </Pressable>
  );
}

function formatNumber(value: number) {
  return new Intl.NumberFormat('en-IN', { notation: 'compact', maximumFractionDigits: 1 }).format(value);
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
  },
  header: {
    minHeight: 65,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 15,
  },
  roundButton: {
    width: 38,
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 19,
  },
  headerCopy: {
    flex: 1,
    gap: 3,
  },
  title: {
    fontSize: 17,
    fontWeight: '800',
  },
  subtitle: {
    fontSize: 9,
  },
  addButton: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 12,
    backgroundColor: marketplaceAccent,
  },
  content: {
    gap: 15,
    paddingHorizontal: 15,
    paddingBottom: 116,
  },
  statsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  statCard: {
    width: '48%',
    minHeight: 88,
    justifyContent: 'center',
    gap: 6,
    padding: 11,
    borderWidth: 1,
    borderRadius: 15,
  },
  statValue: {
    fontSize: 19,
    fontWeight: '900',
  },
  statLabel: {
    color: '#969696',
    fontSize: 9,
    fontWeight: '600',
  },
  activityLinks: {
    gap: 7,
  },
  activityLink: {
    minHeight: 51,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderRadius: 13,
  },
  activityCopy: {
    flex: 1,
    gap: 3,
  },
  activityTitle: {
    fontSize: 10,
    fontWeight: '800',
  },
  activitySubtitle: {
    color: '#969696',
    fontSize: 9,
  },
  activityCount: {
    color: marketplaceAccent,
    fontSize: 13,
    fontWeight: '900',
  },
  activityArrow: {
    color: '#999999',
    fontSize: 22,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 1,
  },
  sectionTitle: {
    fontSize: 15,
    fontWeight: '800',
  },
  listingCount: {
    fontSize: 10,
  },
  tabs: {
    gap: 7,
    paddingBottom: 1,
  },
  tab: {
    minHeight: 32,
    justifyContent: 'center',
    paddingHorizontal: 11,
    borderWidth: 1,
    borderRadius: 17,
  },
  tabActive: {
    borderColor: marketplaceAccent,
    backgroundColor: marketplaceAccent,
  },
  tabText: {
    fontSize: 9,
    fontWeight: '700',
  },
  listingList: {
    gap: 10,
  },
  listingCard: {
    gap: 10,
    padding: 9,
    borderWidth: 1,
    borderRadius: 15,
  },
  listingMain: {
    flexDirection: 'row',
    gap: 9,
  },
  thumbnailWrap: {
    width: 76,
    height: 78,
    overflow: 'hidden',
    borderRadius: 11,
  },
  thumbnailFallback: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  listingCopy: {
    flex: 1,
    justifyContent: 'center',
    gap: 5,
  },
  listingTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  listingTitle: {
    flex: 1,
    fontSize: 11,
    fontWeight: '800',
  },
  statusBadge: {
    fontSize: 8,
    fontWeight: '700',
  },
  listingPrice: {
    color: marketplaceAccent,
    fontSize: 10,
    fontWeight: '800',
  },
  listingMeta: {
    color: '#969696',
    fontSize: 8,
  },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 5,
  },
  actionButton: {
    minHeight: 27,
    justifyContent: 'center',
    paddingHorizontal: 9,
    borderWidth: 1,
    borderRadius: 14,
  },
  actionText: {
    fontSize: 8,
    fontWeight: '700',
  },
  destructiveButton: {
    borderColor: 'rgba(228,94,105,0.35)',
  },
  disabled: {
    opacity: 0.5,
  },
  emptyWrap: {
    minHeight: 200,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 9,
    paddingHorizontal: 22,
  },
  emptyTitle: {
    fontSize: 14,
    fontWeight: '800',
  },
  emptyMessage: {
    fontSize: 10,
    lineHeight: 15,
    textAlign: 'center',
  },
  smallButton: {
    minHeight: 34,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
    paddingHorizontal: 13,
    borderRadius: 18,
    backgroundColor: marketplaceAccent,
  },
  smallButtonText: {
    color: '#17120B',
    fontSize: 9,
    fontWeight: '800',
  },
  notice: {
    position: 'absolute',
    bottom: 88,
    alignSelf: 'center',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 18,
    backgroundColor: '#292929',
  },
  noticeText: {
    color: '#FFFFFF',
    fontSize: 10,
  },
});
