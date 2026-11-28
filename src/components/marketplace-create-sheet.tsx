import { useRouter } from 'expo-router';
import { BriefcaseBusiness, ShoppingBag, Wrench, X } from 'lucide-react-native';
import { Animated, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { createContext, useContext, useEffect, useRef, useState, type PropsWithChildren } from 'react';
import { Image as ExpoImage } from 'expo-image';
import Svg, { Defs, LinearGradient as SvgLinearGradient, Rect, Stop } from 'react-native-svg';
import { useAppColorScheme } from '@/hooks/app-theme';
import { marketplaceBorder } from '@/components/marketplace-ui';
import type { MarketplaceKind } from '@/lib/marketplace';

type MarketplaceCreateSheetProps = {
  visible: boolean;
  onClose: () => void;
};

type MarketplaceCreateContextValue = {
  openCreateSheet: () => void;
};

const MarketplaceCreateContext = createContext<MarketplaceCreateContextValue | null>(null);

export function MarketplaceCreateProvider({ children }: PropsWithChildren) {
  const [visible, setVisible] = useState(false);

  return (
    <MarketplaceCreateContext.Provider value={{ openCreateSheet: () => setVisible(true) }}>
      {children}
      <MarketplaceCreateSheet visible={visible} onClose={() => setVisible(false)} />
    </MarketplaceCreateContext.Provider>
  );
}

export function useMarketplaceCreateSheet() {
  const context = useContext(MarketplaceCreateContext);
  if (!context) throw new Error('useMarketplaceCreateSheet must be used within MarketplaceCreateProvider');
  return context;
}

const choices: {
  kind: MarketplaceKind;
  title: string;
  subtitle: string;
  icon: typeof ShoppingBag;
  image: number;
  imageWidth: `${number}%`;
  imageLeft: number;
  imageFit: 'cover' | 'contain';
  color: string;
  darkTile: string;
  lightTile: string;
}[] = [
  {
    kind: 'product',
    title: 'Sell an item',
    subtitle: 'List new or used products in Gwalior',
    icon: ShoppingBag,
    image: require('../../assets/buttons image/sell.png'),
    imageWidth: '44%',
    imageLeft: 0,
    imageFit: 'cover',
    color: '#246BDE',
    darkTile: '#10233F',
    lightTile: '#174EA6',
  },
  {
    kind: 'job',
    title: 'Post a job',
    subtitle: 'Hire people in Gwalior',
    icon: BriefcaseBusiness,
    image: require('../../assets/buttons image/job.png'),
    imageWidth: '44%',
    imageLeft: 0,
    imageFit: 'cover',
    color: '#28A56A',
    darkTile: '#102A1C',
    lightTile: '#1F663E',
  },
  {
    kind: 'service',
    title: 'Offer a service',
    subtitle: 'Promote your local services',
    icon: Wrench,
    image: require('../../assets/buttons image/services.png'),
    imageWidth: '44%',
    imageLeft: -12,
    imageFit: 'cover',
    color: '#E58B32',
    darkTile: '#35230F',
    lightTile: '#8A4A20',
  },
];

export function MarketplaceCreateSheet({
  visible,
  onClose,
}: MarketplaceCreateSheetProps) {
  const router = useRouter();
  const dark = useAppColorScheme() === 'dark';
  const sheetTranslateY = useRef(new Animated.Value(360)).current;
  const backdropOpacity = useRef(new Animated.Value(0)).current;
  const cardAnimations = useRef([
    new Animated.Value(0),
    new Animated.Value(0),
    new Animated.Value(0),
  ]).current;
  const [renderVisible, setRenderVisible] = useState(false);
  const [sheetHeight, setSheetHeight] = useState(430);

  useEffect(() => {
    if (visible) {
      setRenderVisible(true);
      sheetTranslateY.setValue(sheetHeight);
      backdropOpacity.setValue(0);
      cardAnimations.forEach((animation) => animation.setValue(0));

      Animated.parallel([
        Animated.spring(sheetTranslateY, {
          toValue: 0,
          damping: 18,
          stiffness: 170,
          mass: 0.8,
          useNativeDriver: true,
        }),
        Animated.timing(backdropOpacity, {
          toValue: 1,
          duration: 180,
          useNativeDriver: true,
        }),
      ]).start();

      Animated.stagger(65, cardAnimations.map((animation) =>
        Animated.spring(animation, {
          toValue: 1,
          damping: 16,
          stiffness: 190,
          useNativeDriver: true,
        }),
      )).start();
    } else if (renderVisible) {
      Animated.parallel([
        Animated.timing(sheetTranslateY, {
          toValue: sheetHeight,
          duration: 220,
          useNativeDriver: true,
        }),
        Animated.timing(backdropOpacity, {
          toValue: 0,
          duration: 180,
          useNativeDriver: true,
        }),
      ]).start(({ finished }) => {
        if (finished) setRenderVisible(false);
      });
    }
  }, [visible]);

  function choose(kind: MarketplaceKind) {
    closeSheet(() => {
      router.push({ pathname: '/marketplace-create', params: { kind } });
    });
  }

  function closeSheet(afterClose?: () => void) {
    Animated.parallel([
      Animated.timing(sheetTranslateY, {
        toValue: sheetHeight,
        duration: 220,
        useNativeDriver: true,
      }),
      Animated.timing(backdropOpacity, {
        toValue: 0,
        duration: 180,
        useNativeDriver: true,
      }),
    ]).start(({ finished }) => {
      if (!finished) return;
      setRenderVisible(false);
      onClose();
      afterClose?.();
    });
  }

  return (
    <Modal
      animationType="none"
      onRequestClose={() => closeSheet()}
      transparent
      visible={visible || renderVisible}>
      <View style={styles.overlay}>
        <Animated.View style={[styles.backdrop, { opacity: backdropOpacity }]}>
          <Pressable
            accessibilityLabel="Close create menu"
            onPress={() => closeSheet()}
            style={StyleSheet.absoluteFill}
          />
        </Animated.View>
        <View style={styles.sheetClip}>
          <Animated.View
            onLayout={(event) => setSheetHeight(event.nativeEvent.layout.height)}
            style={[
              styles.sheet,
              {
                backgroundColor: dark ? '#151515' : '#FFFFFF',
                borderColor: dark ? marketplaceBorder : '#E5EAF2',
                transform: [{ translateY: sheetTranslateY }],
              },
            ]}>
          <View style={styles.handle}>
            <Svg width="100%" height="100%">
              <Defs>
                <SvgLinearGradient id="marketplace-sheet-gradient" x1="0%" y1="0%" x2="100%" y2="0%">
                  <Stop offset="0%" stopColor="#246BDE" />
                  <Stop offset="50%" stopColor={dark ? '#F6A943' : '#28A56A'} />
                  <Stop offset="100%" stopColor="#E58B32" />
                </SvgLinearGradient>
              </Defs>
              <Rect width="100%" height="100%" rx={2} fill="url(#marketplace-sheet-gradient)" />
            </Svg>
          </View>
          <View style={styles.headingRow}>
            <View style={styles.headingCopy}>
              <Text style={[styles.title, { color: dark ? '#FFFFFF' : '#17243A' }]}>Create something</Text>
              <Text style={[styles.subtitle, { color: dark ? '#989898' : '#657187' }]}>Choose what you want to publish</Text>
            </View>
            <Pressable accessibilityLabel="Close" onPress={() => closeSheet()} style={styles.closeButton}>
              <X color={dark ? '#E5E5E5' : '#596579'} size={20} />
            </Pressable>
          </View>
          {choices.map(({ kind, title, subtitle: hint, icon: Icon, image, imageWidth, imageLeft, imageFit, color, darkTile, lightTile }, index) => (
            <Animated.View
              key={kind}
              style={[
                styles.choiceWrapper,
                {
                  opacity: cardAnimations[index],
                  transform: [
                    {
                      translateY: cardAnimations[index].interpolate({
                        inputRange: [0, 1],
                        outputRange: [24, 0],
                      }),
                    },
                    {
                      scale: cardAnimations[index].interpolate({
                        inputRange: [0, 1],
                        outputRange: [0.96, 1],
                      }),
                    },
                  ],
                },
              ]}>
              <Pressable
                accessibilityRole="button"
                onPress={() => choose(kind)}
                style={({ pressed }) => [
                  styles.choice,
                  {
                    backgroundColor: dark ? darkTile : lightTile,
                    borderColor: dark ? 'transparent' : `${color}33`,
                  },
                  pressed && styles.pressed,
                ]}>
              <ExpoImage
                source={image}
                style={[styles.choiceImage, { width: imageWidth, left: imageLeft }]}
                contentFit={imageFit}
                contentPosition={{ left: '0%', top: '50%' }}
              />
              <View pointerEvents="none" style={styles.choiceGradient}>
                <Svg width="100%" height="100%">
                  <Defs>
                    <SvgLinearGradient id={`marketplace-card-blend-${kind}`} x1="0%" y1="0%" x2="100%" y2="0%">
                      {dark ? (
                        [
                          <Stop key="0" offset="0%" stopColor={color} stopOpacity="0" />,
                          <Stop key="18" offset="18%" stopColor={color} stopOpacity="0.08" />,
                          <Stop key="34" offset="34%" stopColor={color} stopOpacity="0.62" />,
                          <Stop key="50" offset="50%" stopColor={darkTile} stopOpacity="0.96" />,
                          <Stop key="100" offset="100%" stopColor={darkTile} stopOpacity="1" />,
                        ]
                      ) : (
                        [
                          <Stop key="0" offset="0%" stopColor={lightTile} stopOpacity="0" />,
                          <Stop key="24" offset="24%" stopColor={lightTile} stopOpacity="0.18" />,
                          <Stop key="42" offset="42%" stopColor={lightTile} stopOpacity="0.9" />,
                          <Stop key="52" offset="52%" stopColor={lightTile} stopOpacity="1" />,
                          <Stop key="100" offset="100%" stopColor={lightTile} stopOpacity="1" />,
                        ]
                      )}
                    </SvgLinearGradient>
                  </Defs>
                  <Rect width="100%" height="100%" fill={`url(#marketplace-card-blend-${kind})`} />
                </Svg>
              </View>
              <View style={styles.choiceSpacer} />
              <View style={[
                styles.choiceIcon,
                {
                  backgroundColor: color,
                  borderColor: dark ? '#171717' : '#FFFFFF',
                },
              ]}>
                <Icon color="#FFFFFF" size={22} />
              </View>
              <View style={styles.choiceCopy}>
                <Text style={[styles.choiceTitle, { color: '#FFFFFF' }]}>{title}</Text>
                <Text style={[styles.choiceSubtitle, { color: '#EAF0F7' }]}>{hint}</Text>
              </View>
              <Text style={[styles.arrow, { color: dark ? '#A8A8A8' : '#75849A' }]}>›</Text>
              </Pressable>
              </Animated.View>
          ))}
        </Animated.View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'transparent',
  },
  backdrop: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 76,
    left: 0,
    backgroundColor: 'rgba(0,0,0,0.66)',
  },
  sheetClip: {
    position: 'absolute',
    right: 0,
    bottom: 76,
    left: 0,
    overflow: 'hidden',
  },
  sheet: {
    gap: 12,
    paddingHorizontal: 19,
    paddingTop: 11,
    paddingBottom: 30,
    borderWidth: 1,
    borderBottomWidth: 0,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
  },
  handle: {
    width: 42,
    height: 4,
    alignSelf: 'center',
    marginBottom: 7,
    borderRadius: 2,
  },
  headingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 7,
  },
  headingCopy: {
    flex: 1,
    gap: 4,
  },
  title: {
    fontSize: 22,
    fontWeight: '800',
  },
  subtitle: {
    color: '#989898',
    fontSize: 12,
  },
  closeButton: {
    width: 38,
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
  },
  choiceWrapper: {
    width: '100%',
  },
  choice: {
    minHeight: 112,
    width: '100%',
    position: 'relative',
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 17,
    overflow: 'hidden',
  },
  choiceImage: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
  },
  choiceGradient: {
    ...StyleSheet.absoluteFill,
    zIndex: 0,
  },
  choiceSpacer: {
    width: '24%',
  },
  choiceIcon: {
    zIndex: 1,
    width: 54,
    height: 54,
    marginRight: 12,
    borderWidth: 3,
    borderColor: '#171717',
    borderRadius: 27,
    alignItems: 'center',
    justifyContent: 'center',
  },
  choiceCopy: {
    flex: 1,
    gap: 5,
    zIndex: 1,
    paddingRight: 6,
  },
  choiceTitle: {
    fontSize: 16,
    fontWeight: '800',
  },
  choiceSubtitle: {
    color: '#939393',
    fontSize: 11,
    lineHeight: 16,
  },
  arrow: {
    paddingRight: 14,
    color: '#A8A8A8',
    fontSize: 24,
  },
  pressed: {
    opacity: 0.8,
  },
});
