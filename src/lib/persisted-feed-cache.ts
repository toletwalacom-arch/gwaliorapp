import AsyncStorage from '@react-native-async-storage/async-storage';

const storageKey = 'gwalior:feed-cache:v1';
const maxFeedCacheAgeMs = 20 * 60 * 60 * 1000;

export type PersistedFeedSnapshot<T, R> = {
  savedAt: number;
  posts: T[];
  hasMorePosts: boolean;
  historyExhausted: boolean;
  pendingRanges: R[];
};

let storageQueue = Promise.resolve();

export async function readPersistedFeedSnapshot<T, R>(): Promise<PersistedFeedSnapshot<T, R> | null> {
  try {
    const stored = await AsyncStorage.getItem(storageKey);
    if (!stored) return null;
    const parsed: unknown = JSON.parse(stored);
    if (!parsed || typeof parsed !== 'object') return null;
    const snapshot = parsed as Partial<PersistedFeedSnapshot<T, R>>;
    const savedAt = snapshot.savedAt;
    const age = typeof savedAt === 'number' ? Date.now() - savedAt : Number.NaN;
    if (
      !Array.isArray(snapshot.posts) ||
      typeof snapshot.hasMorePosts !== 'boolean' ||
      typeof snapshot.historyExhausted !== 'boolean' ||
      !Array.isArray(snapshot.pendingRanges) ||
      !Number.isFinite(age) ||
      age < 0 ||
      age >= maxFeedCacheAgeMs
    ) {
      await AsyncStorage.removeItem(storageKey);
      return null;
    }
    return snapshot as PersistedFeedSnapshot<T, R>;
  } catch (error) {
    console.warn('Could not restore the local feed cache.', error);
    return null;
  }
}

export function writePersistedFeedSnapshot<T, R>(
  snapshot: Omit<PersistedFeedSnapshot<T, R>, 'savedAt'>,
) {
  const stored = JSON.stringify({ ...snapshot, savedAt: Date.now() });
  storageQueue = storageQueue
    .catch(() => undefined)
    .then(() => AsyncStorage.setItem(storageKey, stored))
    .catch((error: unknown) => {
      console.warn('Could not save the local feed cache.', error);
    });
  return storageQueue;
}

export function clearPersistedFeedSnapshot() {
  storageQueue = storageQueue
    .catch(() => undefined)
    .then(() => AsyncStorage.removeItem(storageKey))
    .catch((error: unknown) => {
      console.warn('Could not clear the local feed cache.', error);
    });
}
