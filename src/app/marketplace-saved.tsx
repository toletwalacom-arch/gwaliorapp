import { useCallback, useState } from 'react';
import { useFocusEffect, useRouter } from 'expo-router';
import { ActivityIndicator, Pressable, ScrollView, StatusBar, StyleSheet, Text, View } from 'react-native';
import { ArrowLeft, Bookmark } from 'lucide-react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { FeedBottomNav } from '@/components/feed-bottom-nav';
import { MarketplaceListingCard, marketplaceAccent, marketplaceBackground, marketplaceBorder, marketplaceSurface } from '@/components/marketplace-ui';
import { useAppColorScheme } from '@/hooks/app-theme';
import { fetchMarketplaceListings, setMarketplaceListingSaved, type MarketplaceListing } from '@/lib/marketplace';
import { useMarketplaceCreateSheet } from '@/components/marketplace-create-sheet';

export default function MarketplaceSavedScreen() {
  const router = useRouter();
  const { openCreateSheet } = useMarketplaceCreateSheet();
  const dark = useAppColorScheme() === 'dark';
  const [listings, setListings] = useState<MarketplaceListing[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setListings(await fetchMarketplaceListings({ savedOnly: true, limit: 100 }));
      setError('');
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Could not load saved listings.');
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(useCallback(() => {
    void load();
  }, [load]));

  async function removeSaved(listing: MarketplaceListing) {
    setListings((current) => current.filter((item) => item.id !== listing.id));
    try {
      await setMarketplaceListingSaved(listing.id, false);
    } catch (saveError) {
      setListings((current) => [listing, ...current]);
      setNotice(saveError instanceof Error ? saveError.message : 'Could not remove saved listing.');
      setTimeout(() => setNotice(''), 2400);
    }
  }

  const foreground = dark ? '#F5F5F5' : '#17243A';

  return (
    <SafeAreaView edges={['top', 'bottom']} style={[styles.safeArea, { backgroundColor: dark ? marketplaceBackground : '#F6F8FC' }]}>
      <StatusBar barStyle={dark ? 'light-content' : 'dark-content'} />
      <View style={styles.header}>
        <Pressable accessibilityLabel="Back" onPress={() => router.back()} style={styles.backButton}>
          <ArrowLeft color={foreground} size={19} />
        </Pressable>
        <Text style={[styles.title, { color: foreground }]}>Saved listings</Text>
      </View>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {loading ? (
          <View style={styles.empty}><ActivityIndicator color={marketplaceAccent} /></View>
        ) : error ? (
          <View style={styles.empty}>
            <Text style={[styles.emptyText, { color: dark ? '#A3A3A3' : '#77849A' }]}>{error}</Text>
            <Pressable onPress={() => void load()} style={styles.retry}><Text style={styles.retryText}>Try again</Text></Pressable>
          </View>
        ) : listings.length ? (
          <View style={styles.grid}>
            {listings.map((listing) => (
              <MarketplaceListingCard
                key={listing.id}
                dark={dark}
                listing={listing}
                saved
                onSave={() => void removeSaved(listing)}
                onPress={() => router.push({ pathname: '/marketplace-listing', params: { id: listing.id } })}
              />
            ))}
          </View>
        ) : (
          <View style={styles.empty}>
            <View style={[styles.emptyIcon, { backgroundColor: dark ? marketplaceSurface : '#FFFFFF' }]}>
              <Bookmark color={marketplaceAccent} size={25} />
            </View>
            <Text style={[styles.emptyTitle, { color: foreground }]}>Nothing saved yet</Text>
            <Text style={[styles.emptyText, { color: dark ? '#A3A3A3' : '#77849A' }]}>Save products, jobs and services to find them here.</Text>
            <Pressable onPress={() => router.replace('/marketplace')} style={styles.retry}><Text style={styles.retryText}>Explore Marketplace</Text></Pressable>
          </View>
        )}
      </ScrollView>
      {notice ? <View style={styles.notice}><Text style={styles.noticeText}>{notice}</Text></View> : null}
      <FeedBottomNav
        activeTab="Market"
        onCreate={openCreateSheet}
        onNotice={() => undefined}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
  },
  header: {
    minHeight: 55,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 15,
  },
  backButton: {
    width: 38,
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 19,
  },
  title: {
    fontSize: 17,
    fontWeight: '800',
  },
  content: {
    paddingHorizontal: 15,
    paddingTop: 8,
    paddingBottom: 115,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  empty: {
    minHeight: 300,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingHorizontal: 22,
  },
  emptyIcon: {
    width: 55,
    height: 55,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 17,
  },
  emptyTitle: {
    fontSize: 15,
    fontWeight: '800',
  },
  emptyText: {
    fontSize: 10,
    lineHeight: 15,
    textAlign: 'center',
  },
  retry: {
    minHeight: 36,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 3,
    paddingHorizontal: 14,
    borderRadius: 18,
    backgroundColor: marketplaceAccent,
  },
  retryText: {
    color: '#17120B',
    fontSize: 9,
    fontWeight: '800',
  },
  notice: {
    position: 'absolute',
    bottom: 88,
    alignSelf: 'center',
    paddingHorizontal: 13,
    paddingVertical: 9,
    borderRadius: 18,
    backgroundColor: '#292929',
  },
  noticeText: {
    color: '#FFFFFF',
    fontSize: 10,
  },
});
