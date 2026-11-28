import { useRouter } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Defs, LinearGradient as SvgLinearGradient, Rect, Stop } from 'react-native-svg';
import { House, Inbox, Plus, Store, UserRound } from 'lucide-react-native';
import { useAppColorScheme } from '@/hooks/app-theme';
import { useMarketplaceCreateSheet } from '@/components/marketplace-create-sheet';

const navigationItems = [
  { label: 'Home', Icon: House },
  { label: 'Market', Icon: Store },
  { label: 'Create', Icon: Plus },
  { label: 'Inbox', Icon: Inbox },
  { label: 'Profile', Icon: UserRound },
] as const;

type FeedBottomNavProps = {
  activeTab: 'Home' | 'Market' | 'Inbox' | 'Profile';
  onNotice: (message: string) => void;
  onHome?: () => void;
  onCreate?: () => void;
  bottomInset?: number;
  variant?: 'light' | 'dark';
};

export function FeedBottomNav({
  activeTab,
  onNotice,
  onHome,
  onCreate,
  bottomInset = 0,
  variant,
}: FeedBottomNavProps) {
  const router = useRouter();
  const scheme = useAppColorScheme();
  const { openCreateSheet } = useMarketplaceCreateSheet();
  const isDark = variant ? variant === 'dark' : scheme === 'dark';

  function handlePress(label: string) {
    if (label === 'Home') {
      if (activeTab === 'Home' && onHome) onHome();
      else router.replace('/feed');
    } else if (label === 'Create') {
      if (onCreate) onCreate();
      else if (activeTab === 'Market') {
        openCreateSheet();
      }
      else router.push({ pathname: '/feed', params: { createPost: '1' } });
    } else if (label === 'Inbox') {
      if (activeTab !== 'Inbox') router.push('/inbox');
    } else if (label === 'Profile') {
      router.push('/profile');
    } else if (label === 'Market') {
      if (activeTab !== 'Market') router.push('/marketplace');
    } else {
      onNotice(label === 'Create' ? 'Create a post is coming soon' : `${label} is coming soon`);
    }
  }

  return (
    <View
      style={[
        styles.bottomBar,
        isDark && styles.bottomBarDark,
        { bottom: bottomInset },
      ]}>
      {navigationItems.map((item) => {
        const isSelected = activeTab === item.label;
        const isCreate = item.label === 'Create';
        const Icon = item.Icon;
        const iconColor = isCreate
          ? '#FFFFFF'
          : isSelected
            ? (isDark ? '#FFFFFF' : '#246BDE')
            : (isDark ? '#A6A6A6' : '#77849A');
        return (
          <Pressable
            accessibilityLabel={item.label}
            accessibilityRole="button"
            accessibilityState={{ selected: isSelected }}
            key={item.label}
            onPress={() => handlePress(item.label)}
            style={({ pressed }) => [
              styles.bottomTab,
              isSelected && styles.bottomTabSelected,
              isDark && isSelected && styles.bottomTabSelectedDark,
              isCreate && styles.createTab,
              pressed && styles.pressed,
            ]}>
            {isSelected && !isCreate ? (
              <View style={styles.activeMarker}>
                <Svg width="100%" height="100%">
                  <Defs>
                    <SvgLinearGradient id={`bottom-nav-marker-${item.label}`} x1="0%" y1="0%" x2="100%" y2="0%">
                      <Stop offset="0%" stopColor="#246BDE" />
                      <Stop offset="55%" stopColor="#28A56A" />
                      <Stop offset="100%" stopColor="#E58B32" />
                    </SvgLinearGradient>
                  </Defs>
                  <Rect
                    width="100%"
                    height="100%"
                    rx={2}
                    fill={`url(#bottom-nav-marker-${item.label})`}
                  />
                </Svg>
              </View>
            ) : null}
            <View
              style={[
                styles.iconWrap,
                isCreate && styles.createIconWrap,
                isCreate && isDark && styles.createIconWrapDark,
              ]}>
              <Icon
                color={iconColor}
                size={isCreate ? 22 : 20}
                strokeWidth={isCreate ? 2.2 : 1.8}
              />
            </View>
            <Text
              style={[
                styles.bottomLabel,
                isDark && styles.bottomLabelDark,
                isSelected && (isDark ? styles.bottomLabelActiveDark : styles.bottomLabelActive),
                isCreate && (isDark ? styles.createLabelDark : styles.createLabel),
              ]}>
              {item.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  bottomBar: {
    position: 'absolute',
    right: 0,
    zIndex: 20,
    overflow: 'visible',
    height: 76,
    left: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 7,
    paddingVertical: 6,
    borderTopWidth: 1,
    borderTopColor: '#E5ECF5',
    backgroundColor: '#FFFFFF',
    shadowColor: '#203A62',
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.08,
    shadowRadius: 12,
    elevation: 5,
  },
  bottomBarDark: {
    backgroundColor: '#080808',
    borderTopColor: '#32271A',
    shadowColor: '#000000',
    shadowOpacity: 0.32,
  },
  bottomTab: {
    flex: 1,
    position: 'relative',
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    borderRadius: 18,
  },
  bottomTabSelected: {
    backgroundColor: '#F2F7FF',
  },
  bottomTabSelectedDark: {
    backgroundColor: 'rgba(246, 164, 75, 0.1)',
  },
  activeMarker: {
    position: 'absolute',
    top: 1,
    width: 22,
    height: 2,
    borderRadius: 1,
  },
  iconWrap: {
    width: 34,
    height: 29,
    alignItems: 'center',
    justifyContent: 'center',
  },
  createTab: {
    flex: 1.08,
  },
  createIconWrap: {
    width: 38,
    height: 34,
    borderRadius: 12,
    backgroundColor: '#246BDE',
    shadowColor: '#246BDE',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.24,
    shadowRadius: 7,
    elevation: 4,
  },
  createIconWrapDark: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#F5A13A',
    shadowColor: '#E8A33D',
  },
  bottomLabel: {
    color: '#77849A',
    fontSize: 10,
    fontWeight: '600',
    letterSpacing: 0.1,
  },
  bottomLabelActive: {
    color: '#246BDE',
    fontWeight: '700',
  },
  bottomLabelDark: {
    color: '#A6A6A6',
  },
  bottomLabelActiveDark: {
    color: '#FFFFFF',
  },
  createLabel: {
    color: '#246BDE',
  },
  createLabelDark: {
    color: '#F6A44B',
  },
  pressed: {
    opacity: 0.72,
  },
});
