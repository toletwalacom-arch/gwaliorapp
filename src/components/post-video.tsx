import { useEffect } from 'react';
import { Platform, type StyleProp, type ViewStyle } from 'react-native';
import { VideoView, useVideoPlayer } from 'expo-video';

type PostVideoProps = {
  uri: string;
  active: boolean;
  muted?: boolean;
  style?: StyleProp<ViewStyle>;
};

export function PostVideo({ uri, active, muted = true, style }: PostVideoProps) {
  const source = Platform.OS === 'web' ? uri : { uri, useCaching: true };
  const player = useVideoPlayer(source, (videoPlayer) => {
    videoPlayer.loop = true;
    videoPlayer.muted = muted;
    if (Platform.OS !== 'web') {
      videoPlayer.bufferOptions = {
        preferredForwardBufferDuration: 8,
        minBufferForPlayback: 1,
        waitsToMinimizeStalling: true,
      };
    }
  });

  useEffect(() => {
    if (active) {
      player.play();
    } else {
      player.pause();
    }
  }, [active, player]);

  return <VideoView contentFit="cover" nativeControls={false} player={player} style={style} />;
}
