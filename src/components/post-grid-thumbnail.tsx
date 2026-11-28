import { useEffect, useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import { createVideoPlayer, type VideoThumbnail } from 'expo-video';

type Props = {
  imageUri?: string;
  videoUri?: string;
};

type GeneratedThumbnail = VideoThumbnail | string;

const thumbnailCache = new Map<string, GeneratedThumbnail>();
const thumbnailRequests = new Map<string, Promise<GeneratedThumbnail | null>>();
const maxCachedThumbnails = 100;

function getThumbnailCacheKey(uri: string) {
  return uri.split('?')[0];
}

function getCachedThumbnail(key: string) {
  const cached = thumbnailCache.get(key);
  if (!cached) return null;
  thumbnailCache.delete(key);
  thumbnailCache.set(key, cached);
  return cached;
}

function createWebThumbnail(uri: string) {
  return new Promise<string>((resolve, reject) => {
    const video = document.createElement('video');
    const timeout = window.setTimeout(() => {
      cleanup();
      reject(new Error('Timed out while loading a reel thumbnail.'));
    }, 15_000);
    const cleanup = () => {
      window.clearTimeout(timeout);
      video.removeEventListener('loadeddata', captureFrame);
      video.removeEventListener('error', handleError);
      video.removeAttribute('src');
      video.load();
    };
    const captureFrame = () => {
      const canvas = document.createElement('canvas');
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      try {
        const context = canvas.getContext('2d');
        if (!context) throw new Error('Could not prepare the reel thumbnail canvas.');
        context.drawImage(video, 0, 0);
        const thumbnail = canvas.toDataURL('image/jpeg', 0.85);
        if (thumbnail === 'data:,') throw new Error('The reel did not provide a thumbnail frame.');
        cleanup();
        resolve(thumbnail);
      } catch (error) {
        cleanup();
        reject(error);
      }
    };
    const handleError = () => {
      cleanup();
      reject(new Error('Could not load a reel to generate its thumbnail.'));
    };

    video.crossOrigin = 'anonymous';
    video.preload = 'auto';
    video.muted = true;
    video.playsInline = true;
    video.addEventListener('loadeddata', captureFrame, { once: true });
    video.addEventListener('error', handleError, { once: true });
    video.src = uri;
    video.load();
  });
}

function createNativeThumbnail(uri: string) {
  const player = createVideoPlayer(uri);
  let statusSubscription: { remove: () => void } | undefined;
  let timeout: ReturnType<typeof setTimeout> | undefined;

  const thumbnailRequest = new Promise<VideoThumbnail>((resolve, reject) => {
    timeout = setTimeout(() => {
      reject(new Error('Timed out while loading a reel thumbnail.'));
    }, 6_000);
    let started = false;
    const generateThumbnail = () => {
      if (started) return;
      started = true;
      statusSubscription?.remove();
      void player.generateThumbnailsAsync(0, { maxWidth: 640 })
        .then(([thumbnail]) => {
          if (!thumbnail) throw new Error('The reel did not provide a thumbnail frame.');
          resolve(thumbnail);
        })
        .catch(reject);
    };

    statusSubscription = player.addListener('statusChange', ({ status, error }) => {
      if (status === 'readyToPlay') {
        generateThumbnail();
      } else if (status === 'error') {
        statusSubscription?.remove();
        reject(new Error(error?.message ?? 'Could not load a reel to generate its thumbnail.'));
      }
    });

    if (player.status === 'readyToPlay') generateThumbnail();
  });

  return thumbnailRequest.finally(() => {
    if (timeout) clearTimeout(timeout);
    statusSubscription?.remove();
    player.release();
  });
}

function loadThumbnail(uri: string, key: string) {
  const cached = getCachedThumbnail(key);
  if (cached) return Promise.resolve(cached);

  const existingRequest = thumbnailRequests.get(key);
  if (existingRequest) return existingRequest;

  const request = (Platform.OS === 'web'
    ? createWebThumbnail(uri)
    : createNativeThumbnail(uri))
    .then((thumbnail) => {
      thumbnailCache.set(key, thumbnail);
      if (thumbnailCache.size > maxCachedThumbnails) {
        const oldestKey = thumbnailCache.keys().next().value;
        if (oldestKey) thumbnailCache.delete(oldestKey);
      }
      return thumbnail;
    })
    .catch((error: unknown) => {
      if (error instanceof Error && !error.message.startsWith('Timed out')) {
        console.warn('Could not generate a reel grid thumbnail.', error);
      }
      return null;
    })
    .finally(() => {
      thumbnailRequests.delete(key);
    });

  thumbnailRequests.set(key, request);
  return request;
}

export function PostGridThumbnail({ imageUri, videoUri }: Props) {
  const posterUri = imageUri && imageUri !== videoUri ? imageUri : undefined;
  const thumbnailKey = videoUri ? getThumbnailCacheKey(videoUri) : undefined;
  const [generatedThumbnail, setGeneratedThumbnail] = useState<{
    key: string;
    thumbnail: GeneratedThumbnail;
  } | null>(null);
  const cachedThumbnail = thumbnailKey ? getCachedThumbnail(thumbnailKey) : null;
  const thumbnail = cachedThumbnail
    ?? (generatedThumbnail && generatedThumbnail.key === thumbnailKey
      ? generatedThumbnail.thumbnail
      : null);

  useEffect(() => {
    if (posterUri || !videoUri || !thumbnailKey || getCachedThumbnail(thumbnailKey)) return;
    let active = true;
    void loadThumbnail(videoUri, thumbnailKey).then((result) => {
      if (active && result) setGeneratedThumbnail({ key: thumbnailKey, thumbnail: result });
    });
    return () => {
      active = false;
    };
  }, [posterUri, thumbnailKey, videoUri]);

  const source = posterUri
    ? { uri: posterUri }
    : typeof thumbnail === 'string'
      ? { uri: thumbnail }
      : thumbnail;

  return source ? (
    <ExpoImage
      source={source}
      style={styles.image}
      contentFit="cover"
      cachePolicy="memory-disk"
      transition={180}
    />
  ) : (
    <View style={styles.placeholder} />
  );
}

const styles = StyleSheet.create({
  image: {
    ...StyleSheet.absoluteFill,
  },
  placeholder: {
    ...StyleSheet.absoluteFill,
    backgroundColor: '#DDE4EE',
  },
});
