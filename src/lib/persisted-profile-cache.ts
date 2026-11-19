import AsyncStorage from '@react-native-async-storage/async-storage';

const storagePrefix = 'gwalior:profile-cache:v1:';
const maxProfileCacheAgeMs = 20 * 60 * 60 * 1000;

let storageQueue = Promise.resolve();

function getStorageKey(cacheKey: string) {
  return `${storagePrefix}${encodeURIComponent(cacheKey)}`;
}

export async function readPersistedProfileSnapshot<T>(cacheKey: string): Promise<T | null> {
  try {
    const stored = await AsyncStorage.getItem(getStorageKey(cacheKey));
    if (!stored) return null;
    const parsed: unknown = JSON.parse(stored);
    if (!parsed || typeof parsed !== 'object' || !('savedAt' in parsed) || !('value' in parsed)) {
      return null;
    }
    const entry = parsed as { savedAt: unknown; value: unknown };
    const age = typeof entry.savedAt === 'number' ? Date.now() - entry.savedAt : Number.NaN;
    if (!Number.isFinite(age) || age < 0 || age >= maxProfileCacheAgeMs || !entry.value) {
      return null;
    }
    return entry.value as T;
  } catch (error) {
    console.warn('Could not restore the local profile cache.', error);
    return null;
  }
}

export function writePersistedProfileSnapshot<T>(cacheKey: string, value: T) {
  const stored = JSON.stringify({ savedAt: Date.now(), value });
  storageQueue = storageQueue
    .catch(() => undefined)
    .then(() => AsyncStorage.setItem(getStorageKey(cacheKey), stored))
    .catch((error: unknown) => {
      console.warn('Could not save the local profile cache.', error);
    });
  return storageQueue;
}

export function clearPersistedProfileSnapshots() {
  storageQueue = storageQueue
    .catch(() => undefined)
    .then(async () => {
      const keys = await AsyncStorage.getAllKeys();
      const profileKeys = keys.filter((key) => key.startsWith(storagePrefix));
      if (profileKeys.length) await AsyncStorage.multiRemove(profileKeys);
    })
    .catch((error: unknown) => {
      console.warn('Could not clear the local profile cache.', error);
    });
}
