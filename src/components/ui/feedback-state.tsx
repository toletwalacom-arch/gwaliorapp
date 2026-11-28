import { useRef } from 'react';
import {
  ActivityIndicator,
  Animated,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useAppColorScheme } from '@/hooks/app-theme';

type FeedbackStateProps = {
  title: string;
  description?: string;
  loading?: boolean;
  actionLabel?: string;
  onAction?: () => void;
  compact?: boolean;
};

export function FeedbackState({
  title,
  description,
  loading = false,
  actionLabel,
  onAction,
  compact = false,
}: FeedbackStateProps) {
  const isDark = useAppColorScheme() === 'dark';
  const scale = useRef(new Animated.Value(1)).current;

  function animateButton(toValue: number) {
    Animated.spring(scale, {
      toValue,
      speed: 32,
      bounciness: 3,
      useNativeDriver: true,
    }).start();
  }

  return (
    <View
      accessibilityLiveRegion="polite"
      style={[styles.container, compact && styles.compact]}>
      {loading ? <ActivityIndicator color={isDark ? '#84AEFF' : '#246BDE'} size="small" /> : null}
      <Text style={[styles.title, isDark && styles.titleDark]}>{title}</Text>
      {description ? (
        <Text style={[styles.description, isDark && styles.descriptionDark]}>
          {description}
        </Text>
      ) : null}
      {actionLabel && onAction ? (
        <Animated.View style={{ transform: [{ scale }] }}>
          <Pressable
            accessibilityRole="button"
            onPress={onAction}
            onPressIn={() => animateButton(0.97)}
            onPressOut={() => animateButton(1)}
            style={({ pressed }) => [styles.action, pressed && styles.actionPressed]}>
            <Text style={styles.actionText}>{actionLabel}</Text>
          </Pressable>
        </Animated.View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    minHeight: 240,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    paddingHorizontal: 24,
    paddingVertical: 28,
  },
  compact: {
    minHeight: 76,
    paddingVertical: 18,
  },
  title: {
    color: '#17243A',
    fontSize: 14,
    fontWeight: '700',
    textAlign: 'center',
  },
  titleDark: {
    color: '#F0F2F5',
  },
  description: {
    maxWidth: 300,
    color: '#77849A',
    fontSize: 12,
    lineHeight: 18,
    textAlign: 'center',
  },
  descriptionDark: {
    color: '#B0B4BA',
  },
  action: {
    minHeight: 42,
    minWidth: 108,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 18,
    borderRadius: 21,
    backgroundColor: '#246BDE',
  },
  actionPressed: {
    opacity: 0.84,
  },
  actionText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
});
