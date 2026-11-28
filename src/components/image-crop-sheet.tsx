import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppColorScheme } from '@/hooks/app-theme';

type ImageCropSheetProps = {
  imageUri: string;
  visible: boolean;
  onClose: () => void;
  onComplete: (uri: string) => void;
};

type Dimensions = { width: number; height: number };
type Offset = { x: number; y: number };

const cropAspectRatio = 0.79;

function getImageSize(frame: Dimensions, source: Dimensions) {
  const width = Math.max(frame.width, frame.height * source.width / source.height);
  const height = Math.max(frame.height, frame.width * source.height / source.width);
  return { width, height };
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

export function ImageCropSheet({ imageUri, visible, onClose, onComplete }: ImageCropSheetProps) {
  const isDark = useAppColorScheme() === 'dark';
  const insets = useSafeAreaInsets();
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const maxFrameWidth = Math.max(180, (windowHeight - insets.top - insets.bottom - 220) * cropAspectRatio);
  const frameWidth = Math.min(windowWidth - 36, 380, maxFrameWidth);
  const frameHeight = frameWidth / cropAspectRatio;
  const frameRef = useRef<Dimensions>({ width: 0, height: 0 });
  const sourceRef = useRef<Dimensions | null>(null);
  const contextRef = useRef<ReturnType<typeof ImageManipulator.manipulate> | null>(null);
  const zoomRef = useRef(1);
  const offsetRef = useRef<Offset>({ x: 0, y: 0 });
  const gestureOffsetRef = useRef<Offset>({ x: 0, y: 0 });
  const pinchStartZoomRef = useRef(1);
  const [frameSize, setFrameSize] = useState<Dimensions>({ width: 0, height: 0 });
  const [sourceSize, setSourceSize] = useState<Dimensions | null>(null);
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState<Offset>({ x: 0, y: 0 });
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState('');

  const applyOffset = useCallback((x: number, y: number) => {
    const frame = frameRef.current;
    const source = sourceRef.current;
    if (!frame.width || !frame.height || !source) return;
    const imageSize = getImageSize(frame, source);
    const maxX = Math.max(0, (imageSize.width * zoomRef.current - frame.width) / 2);
    const maxY = Math.max(0, (imageSize.height * zoomRef.current - frame.height) / 2);
    const nextOffset = { x: clamp(x, -maxX, maxX), y: clamp(y, -maxY, maxY) };
    offsetRef.current = nextOffset;
    setOffset(nextOffset);
  }, []);

  const panGesture = useMemo(
    () => Gesture.Pan()
      .maxPointers(1)
      .runOnJS(true)
      .onBegin(() => {
        gestureOffsetRef.current = offsetRef.current;
      })
      .onUpdate((event) => {
        applyOffset(
          gestureOffsetRef.current.x + event.translationX,
          gestureOffsetRef.current.y + event.translationY,
        );
      }),
    [applyOffset],
  );
  const pinchGesture = useMemo(
    () => Gesture.Pinch()
      .runOnJS(true)
      .onBegin(() => {
        pinchStartZoomRef.current = zoomRef.current;
      })
      .onUpdate((event) => {
        const nextZoom = clamp(pinchStartZoomRef.current * event.scale, 1, 3);
        zoomRef.current = nextZoom;
        setZoom(nextZoom);
        applyOffset(offsetRef.current.x, offsetRef.current.y);
      }),
    [applyOffset],
  );
  const cropGesture = useMemo(
    () => Gesture.Simultaneous(panGesture, pinchGesture),
    [panGesture, pinchGesture],
  );

  useEffect(() => {
    let active = true;
    sourceRef.current = null;
    contextRef.current = null;
    setSourceSize(null);
    zoomRef.current = 1;
    setZoom(1);
    offsetRef.current = { x: 0, y: 0 };
    setOffset({ x: 0, y: 0 });
    setError('');
    if (!imageUri) return () => {
      active = false;
    };

    const context = ImageManipulator.manipulate(imageUri, { maxHeight: 4096, maxWidth: 4096 });
    contextRef.current = context;
    void context.renderAsync()
      .then((image) => {
        if (!active) return;
        const nextSize = { width: image.width, height: image.height };
        sourceRef.current = nextSize;
        setSourceSize(nextSize);
        applyOffset(0, 0);
      })
      .catch((loadError: unknown) => {
        if (active) setError(loadError instanceof Error ? loadError.message : 'Could not load this image.');
      });
    return () => {
      active = false;
    };
  }, [applyOffset, imageUri]);

  function handleFrameLayout({ nativeEvent }: { nativeEvent: { layout: Dimensions } }) {
    const nextSize = { width: nativeEvent.layout.width, height: nativeEvent.layout.height };
    frameRef.current = nextSize;
    setFrameSize(nextSize);
    applyOffset(offsetRef.current.x, offsetRef.current.y);
  }

  async function saveCrop() {
    const source = sourceRef.current;
    const frame = frameRef.current;
    if (!source || !frame.width || !frame.height || isSaving) return;

    const imageSize = getImageSize(frame, source);
    const scale = zoomRef.current;
    const cropWidth = Math.max(1, Math.min(source.width, Math.round(frame.width * source.width / (imageSize.width * scale))));
    const cropHeight = Math.max(1, Math.min(source.height, Math.round(frame.height * source.height / (imageSize.height * scale))));
    const originX = clamp(
      Math.round(-((frame.width - imageSize.width * scale) / 2 + offsetRef.current.x) * source.width / (imageSize.width * scale)),
      0,
      source.width - cropWidth,
    );
    const originY = clamp(
      Math.round(-((frame.height - imageSize.height * scale) / 2 + offsetRef.current.y) * source.height / (imageSize.height * scale)),
      0,
      source.height - cropHeight,
    );

    setIsSaving(true);
    setError('');
    try {
      const context = contextRef.current;
      if (!context) throw new Error('The image is still loading.');
      context.reset();
      context.crop({ originX, originY, width: cropWidth, height: cropHeight });
      const result = await (await context.renderAsync()).saveAsync({
        compress: 0.92,
        format: SaveFormat.JPEG,
      });
      onComplete(result.uri);
    } catch (cropError) {
      setError(cropError instanceof Error ? cropError.message : 'Could not crop this image.');
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <Modal
      animationType="fade"
      onRequestClose={onClose}
      statusBarTranslucent
      transparent
      visible={visible}>
      <GestureHandlerRootView style={[styles.overlay, { backgroundColor: isDark ? 'rgba(0,0,0,0.94)' : 'rgba(246,248,252,0.98)' }]}>
        <View style={[
          styles.sheet,
          {
            paddingTop: insets.top + 16,
            paddingBottom: Math.max(18, insets.bottom),
            backgroundColor: isDark ? '#171717' : '#FFFFFF',
          },
        ]}>
          <View style={styles.header}>
            <Pressable accessibilityLabel="Cancel image adjustment" onPress={onClose} style={styles.headerAction}>
              <Text style={[styles.cancelText, { color: isDark ? '#FFFFFF' : '#202B3C' }]}>Cancel</Text>
            </Pressable>
            <Text style={[styles.title, { color: isDark ? '#FFFFFF' : '#202B3C' }]}>Edit Photo</Text>
            <Pressable
              accessibilityLabel="Apply image crop"
              disabled={!sourceSize || isSaving}
              onPress={() => void saveCrop()}
              style={styles.headerAction}>
              <Text style={[styles.doneText, (!sourceSize || isSaving) && styles.disabledText]}>
                {isSaving ? 'Saving...' : 'Done'}
              </Text>
            </Pressable>
          </View>
          <Text style={[styles.instruction, { color: isDark ? '#C6CBD3' : '#77849A' }]}>Drag to position the image. Pinch to zoom in or out.</Text>
          <GestureDetector gesture={cropGesture} touchAction="none">
            <View onLayout={handleFrameLayout} style={[styles.frame, { width: frameWidth, height: frameHeight, backgroundColor: isDark ? '#171A20' : '#E8EDF5' }]}>
              <ExpoImage
                contentFit="fill"
                source={{ uri: imageUri }}
                style={[
                  styles.cropImage,
                  sourceSize && frameSize.width
                    ? {
                        width: getImageSize(frameSize, sourceSize).width,
                        height: getImageSize(frameSize, sourceSize).height,
                        left: (frameSize.width - getImageSize(frameSize, sourceSize).width) / 2 + offset.x,
                        top: (frameSize.height - getImageSize(frameSize, sourceSize).height) / 2 + offset.y,
                        transform: [{ scale: zoom }],
                      }
                    : styles.initialCropImage,
                ]}
              />
              <View pointerEvents="none" style={[styles.cropBorder, { borderColor: isDark ? 'rgba(255,255,255,0.72)' : 'rgba(32,43,60,0.42)' }]} />
            </View>
          </GestureDetector>
          {error ? <Text accessibilityLiveRegion="polite" style={styles.error}>{error}</Text> : null}
        </View>
      </GestureHandlerRootView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.94)',
  },
  sheet: {
    alignItems: 'center',
    paddingHorizontal: 18,
  },
  header: {
    width: '100%',
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  headerAction: {
    minWidth: 56,
    paddingVertical: 8,
  },
  cancelText: {
    color: '#FFFFFF',
    fontSize: 14,
  },
  title: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '700',
  },
  doneText: {
    color: '#72A5FF',
    fontSize: 14,
    fontWeight: '700',
    textAlign: 'right',
  },
  disabledText: {
    color: '#697386',
  },
  instruction: {
    marginTop: 16,
    marginBottom: 14,
    color: '#C6CBD3',
    fontSize: 12,
    textAlign: 'center',
  },
  frame: {
    overflow: 'hidden',
    alignSelf: 'center',
    backgroundColor: '#171A20',
  },
  cropImage: {
    position: 'absolute',
  },
  initialCropImage: {
    width: '100%',
    height: '100%',
  },
  cropBorder: {
    ...StyleSheet.absoluteFill,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.72)',
  },
  error: {
    marginTop: 12,
    color: '#FF7B7B',
    fontSize: 12,
    textAlign: 'center',
  },
});
