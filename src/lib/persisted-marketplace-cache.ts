import AsyncStorage from '@react-native-async-storage/async-storage';

import type { MarketplaceListing } from '@/lib/marketplace';

const prefix = 'gwalior:marketplace-cache:v1';

export function marketplacePersistedCacheKey(kind?: 'product' | 'job' | 'service') {
  return `${prefix}:${kind ?? 'recommended'}`;
}

export async function readPersistedMarketplaceListings(
  kind?: 'product' | 'job' | 'service',
): Promise<MarketplaceListing[]> {
  try {
    const stored = await AsyncStorage.getItem(marketplacePersistedCacheKey(kind));
    if (!stored) return [];
    const parsed = JSON.parse(stored);
    return Array.isArray(parsed) ? parsed as MarketplaceListing[] : [];
  } catch (error) {
    console.warn('Could not restore the local Marketplace cache.', error);
    return [];
  }
}

export async function writePersistedMarketplaceListings(
  listings: MarketplaceListing[],
  kind?: 'product' | 'job' | 'service',
) {
  try {
    await AsyncStorage.setItem(
      marketplacePersistedCacheKey(kind),
      JSON.stringify(listings.slice(0, 60)),
    );
  } catch (error) {
    console.warn('Could not save the local Marketplace cache.', error);
  }
}

