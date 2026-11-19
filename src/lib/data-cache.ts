type CacheEntry<T> = {
  value: T;
  updatedAt: number;
};

const cache = new Map<string, CacheEntry<unknown>>();
const maxCachedEntries = 50;

export function getCachedData<T>(key: string): T | undefined {
  return cache.get(key)?.value as T | undefined;
}

export function setCachedData<T>(key: string, value: T) {
  cache.delete(key);
  cache.set(key, { value, updatedAt: Date.now() });
  if (cache.size > maxCachedEntries) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey) cache.delete(oldestKey);
  }
}

export function isCachedDataFresh(key: string, maxAgeMs: number) {
  const entry = cache.get(key);
  return Boolean(entry && Date.now() - entry.updatedAt < maxAgeMs);
}

export function deleteCachedData(key: string) {
  cache.delete(key);
}

export function clearCachedData() {
  cache.clear();
}
