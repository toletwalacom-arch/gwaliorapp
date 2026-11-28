import { useEffect } from 'react';
import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AppThemeProvider, useAppColorScheme } from '@/hooks/app-theme';
import { NotificationProvider } from '@/hooks/notification-provider';
import { clearCachedData } from '@/lib/data-cache';
import { resetAppPreload } from '@/lib/app-preload';
import { clearPersistedFeedSnapshot } from '@/lib/persisted-feed-cache';
import { clearPersistedProfileSnapshots } from '@/lib/persisted-profile-cache';
import { supabase } from '@/lib/supabase';
import { MarketplaceCreateProvider } from '@/components/marketplace-create-sheet';

function AppNavigation() {
  const colorScheme = useAppColorScheme();

  useEffect(() => {
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_IN' || event === 'SIGNED_OUT' || event === 'USER_UPDATED') {
        resetAppPreload();
        clearCachedData();
        clearPersistedFeedSnapshot();
        clearPersistedProfileSnapshots();
      }
    });
    return () => subscription.unsubscribe();
  }, []);

  return (
    <ThemeProvider value={colorScheme === 'dark' ? DarkTheme : DefaultTheme}>
      <NotificationProvider>
        <MarketplaceCreateProvider>
          <Stack screenOptions={{ headerShown: false, animation: 'fade', freezeOnBlur: true }} />
        </MarketplaceCreateProvider>
      </NotificationProvider>
    </ThemeProvider>
  );
}

export default function TabLayout() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <AppThemeProvider>
          <AppNavigation />
        </AppThemeProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
