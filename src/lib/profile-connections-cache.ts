import { getCachedData, isCachedDataFresh, setCachedData } from '@/lib/data-cache';
import { fetchConnections, type SocialProfile } from '@/lib/profiles';
import { writePersistedProfileSnapshot } from '@/lib/persisted-profile-cache';

type ProfileSnapshotWithConnections = {
  profileOwnerId: string;
  followers?: SocialProfile[];
  following?: SocialProfile[];
};

const connectionTypes = ['followers', 'following'] as const;

export async function preloadProfileConnections(profileId: string, profileCacheKey: string) {
  await Promise.all(connectionTypes.map(async (type) => {
    const cacheKey = `profile:connections:${profileId}:${type}`;
    if (isCachedDataFresh(cacheKey, 30_000)) return;

    try {
      const profiles = await fetchConnections(profileId, type);
      setCachedData(cacheKey, profiles);

      const snapshot = getCachedData<ProfileSnapshotWithConnections>(profileCacheKey);
      if (snapshot?.profileOwnerId !== profileId) return;
      const updatedSnapshot = { ...snapshot, [type]: profiles };
      setCachedData(profileCacheKey, updatedSnapshot);
      await writePersistedProfileSnapshot(profileCacheKey, updatedSnapshot);
    } catch (error) {
      console.warn(`Could not preload profile ${type}.`, error);
    }
  }));
}

export async function persistProfileConnections(
  profileId: string,
  profileCacheKey: string,
  type: typeof connectionTypes[number],
  profiles: SocialProfile[],
) {
  const snapshot = getCachedData<ProfileSnapshotWithConnections>(profileCacheKey);
  if (snapshot?.profileOwnerId !== profileId) return;
  const updatedSnapshot = { ...snapshot, [type]: profiles };
  setCachedData(profileCacheKey, updatedSnapshot);
  await writePersistedProfileSnapshot(profileCacheKey, updatedSnapshot);
}
