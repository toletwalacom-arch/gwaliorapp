import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { useRouter } from 'expo-router';
import Constants from 'expo-constants';
import * as Device from 'expo-device';
import type { NotificationResponse } from 'expo-notifications';
import { Platform } from 'react-native';
import { supabase } from '@/lib/supabase';

const UnreadNotificationCountContext = createContext(0);
let registeredExpoPushToken: string | null = null;
let warnedMissingProjectId = false;

type NotificationProviderProps = {
  children: ReactNode;
};

export function NotificationProvider({ children }: NotificationProviderProps) {
  const router = useRouter();
  const [userId, setUserId] = useState<string | null>(null);
  const [unreadCount, setUnreadCount] = useState(0);
  const handledResponseId = useRef<string | null>(null);

  useEffect(() => {
    let active = true;
    void supabase.auth.getSession().then(({ data, error }) => {
      if (error) {
        console.warn('Could not load the notification account session.', error);
        return;
      }
      if (active) setUserId(data.session?.user.id ?? null);
    });

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      setUserId(session?.user.id ?? null);
    });
    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (!userId) {
      setUnreadCount(0);
      return;
    }

    let active = true;
    async function refreshUnreadCount() {
      const { count, error } = await supabase
        .from('notifications')
        .select('id', { count: 'exact', head: true })
        .eq('recipient_id', userId)
        .is('read_at', null);
      if (error) {
        console.warn('Could not refresh the unread notification count.', error);
        return;
      }
      if (active) setUnreadCount(count ?? 0);
    }

    const channel = supabase
      .channel(`notifications:${userId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'notifications', filter: `recipient_id=eq.${userId}` },
        () => void refreshUnreadCount(),
      )
      .subscribe();

    void refreshUnreadCount();
    void registerForPushNotifications();

    return () => {
      active = false;
      void supabase.removeChannel(channel);
    };
  }, [userId]);

  useEffect(() => {
    if (Platform.OS === 'web' || Constants.appOwnership === 'expo') return;

    let active = true;
    let notificationSubscription: { remove: () => void } | undefined;
    function openNotification(response: NotificationResponse) {
      const responseId = response.notification.request.identifier;
      if (handledResponseId.current === responseId) return;
      handledResponseId.current = responseId;
      router.push('/notifications');
    }

    void import('expo-notifications').then((notifications) => {
      if (!active) return;
      notifications.setNotificationHandler({
        handleNotification: async () => ({
          shouldShowBanner: true,
          shouldShowList: true,
          shouldPlaySound: true,
          shouldSetBadge: true,
        }),
      });
      notificationSubscription = notifications.addNotificationResponseReceivedListener(openNotification);
      return notifications.getLastNotificationResponseAsync();
    }).then((response) => {
      if (response) openNotification(response);
    }).catch((error: unknown) => {
      console.warn('Could not initialize push notification handling.', error);
    });
    return () => {
      active = false;
      notificationSubscription?.remove();
    };
  }, [router]);

  return (
    <UnreadNotificationCountContext.Provider value={unreadCount}>
      {children}
    </UnreadNotificationCountContext.Provider>
  );
}

async function registerForPushNotifications() {
  if (
    Platform.OS === 'web'
    || !Device.isDevice
    || Constants.appOwnership === 'expo'
    || Constants.executionEnvironment === 'storeClient'
  ) return;

  try {
    const projectId = Constants.easConfig?.projectId
      ?? Constants.expoConfig?.extra?.eas?.projectId
      ?? process.env.EXPO_PUBLIC_EAS_PROJECT_ID;
    if (!projectId) {
      if (!warnedMissingProjectId) {
        warnedMissingProjectId = true;
        console.warn('Remote push notifications are disabled: configure an EAS project ID to enable them.');
      }
      return;
    }

    const notifications = await import('expo-notifications');
    if (Platform.OS === 'android') {
      await notifications.setNotificationChannelAsync('default', {
        name: 'Default',
        importance: notifications.AndroidImportance.MAX,
        vibrationPattern: [0, 250, 250, 250],
        lightColor: '#246BDE',
      });
    }

    let permission = await notifications.getPermissionsAsync();
    if (permission.status !== 'granted') {
      permission = await notifications.requestPermissionsAsync();
    }
    if (permission.status !== 'granted') return;

    const token = await notifications.getExpoPushTokenAsync({ projectId });
    const { error } = await supabase.rpc('register_expo_push_token', {
      p_token: token.data,
      p_platform: Platform.OS,
    });
    if (error) throw new Error(`Could not register this device for push notifications: ${error.message}`);
    registeredExpoPushToken = token.data;
    warnedMissingProjectId = false;
  } catch (error) {
    console.warn('Could not register push notifications.', error);
  }
}

export async function unregisterCurrentDevicePushToken() {
  if (!registeredExpoPushToken) return;
  const { error } = await supabase.rpc('unregister_expo_push_token', {
    p_token: registeredExpoPushToken,
  });
  if (error) throw new Error(`Could not unregister this device for push notifications: ${error.message}`);
  registeredExpoPushToken = null;
}

export function useUnreadNotificationCount() {
  return useContext(UnreadNotificationCountContext);
}
