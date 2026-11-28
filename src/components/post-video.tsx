import { useEffect, useState } from 'react';
import { Platform, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import { VideoView, useVideoPlayer } from 'expo-video';

type PostVideoProps = {
  uri: string;
  active: boolean;
  muted?: boolean;
  posterUri?: string;
  surfaceType?: 'surfaceView' | 'textureView';
  style?: StyleProp<ViewStyle>;
};

export function PostVideo({ uri, active, muted = true, posterUri, surfaceType, style }: PostVideoProps) {
  const [hasActivated, setHasActivated] = useState(active);

  useEffect(() => {
    if (active) setHasActivated(true);
  }, [active]);

  return (
    <View style={[styles.container, style]}>
      {hasActivated ? (
        <ActivePostVideo
          active={active}
          muted={muted}
          posterUri={posterUri}
          surfaceType={surfaceType}
          uri={uri}
        />
      ) : (
        <PostPreview posterUri={posterUri} />
      )}
    </View>
  );
}

function ActivePostVideo({
  active,
  muted,
  posterUri,
  surfaceType,
  uri,
}: Required<Pick<PostVideoProps, 'active' | 'muted' | 'uri'>> &
  Pick<PostVideoProps, 'posterUri' | 'surfaceType'>) {
  const source = Platform.OS === 'web' ? uri : { uri, useCaching: true };
  const player = useVideoPlayer(source, (videoPlayer) => {
    videoPlayer.loop = true;
    if (Platform.OS !== 'web') {
      videoPlayer.bufferOptions = {
        preferredForwardBufferDuration: 8,
        minBufferForPlayback: 1,
        waitsToMinimizeStalling: true,
      };
    }
  });
  const [playbackStatus, setPlaybackStatus] = useState<'loading' | 'ready' | 'error'>('loading');

  useEffect(() => {
    const subscription = player.addListener('statusChange', ({ status }) => {
      if (status === 'readyToPlay') setPlaybackStatus('ready');
      else if (status === 'error') setPlaybackStatus('error');
    });
    if (player.status === 'readyToPlay') setPlaybackStatus('ready');
    else if (player.status === 'error') setPlaybackStatus('error');
    return () => subscription.remove();
  }, [player]);

  useEffect(() => {
    player.muted = muted;
    if (active) {
      player.play();
    } else {
      player.pause();
    }
  }, [active, muted, player]);

  const showPreview = !active || playbackStatus !== 'ready';

  return (
    <View style={StyleSheet.absoluteFill}>
      <VideoView
        contentFit="cover"
        nativeControls={false}
        player={player}
        surfaceType={surfaceType}
        style={StyleSheet.absoluteFill}
      />
      {showPreview ? <PostPreview posterUri={posterUri} /> : null}
      {playbackStatus === 'error' ? (
        <View style={styles.errorMessage}>
          <Text style={styles.errorText}>Video unavailable</Text>
        </View>
      ) : null}
    </View>
  );
}

function PostPreview({ posterUri }: Pick<PostVideoProps, 'posterUri'>) {
  return posterUri ? (
    <ExpoImage
      source={{ uri: posterUri }}
      style={styles.preview}
      contentFit="cover"
      cachePolicy="memory-disk"
      transition={180}
    />
  ) : (
    <View style={styles.previewPlaceholder} />
  );
}

const styles = StyleSheet.create({
  container: {
    overflow: 'hidden',
    backgroundColor: '#10141C',
  },
  preview: {
    ...StyleSheet.absoluteFill,
  },
  previewPlaceholder: {
    ...StyleSheet.absoluteFill,
    backgroundColor: '#10141C',
  },
  errorMessage: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0, 0, 0, 0.42)',
  },
  errorText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '600',
  },
});
