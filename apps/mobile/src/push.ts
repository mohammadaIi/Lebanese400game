/**
 * D53 — push notifications on phones: an Expo push token (Expo's service passes the
 * message on to Google's FCM and Apple's APNs with the owner's keys). The app asks
 * once, the first time home opens; afterwards the switch is in Settings → Notifications.
 *
 * - While the app is on screen the game's own pop-ups show notifications, so the
 *   phone shows none (and the server sends none, D53).
 * - Tapping a notification opens its page (`data.path`: the room, Friends, a profile).
 * - The number on the icon is the bell's unread count; reading the bell clears the
 *   notifications in the phone's list too.
 * Needs a build with the owner's Expo project (EAS_PROJECT_ID) — and Firebase for
 * Android (google-services.json). Without them push is simply unavailable.
 */
import { client, push, type PushPlatform, useApp, useSocial } from '@l400/client/net';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { router } from 'expo-router';
import i18n from 'i18next';
import { useEffect } from 'react';
import { AppState, Platform } from 'react-native';

const projectId: string | undefined = (Constants.expoConfig?.extra?.eas as { projectId?: string } | undefined)?.projectId ?? Constants.easConfig?.projectId;
// Expo Go on Android cannot get push since SDK 53; a development or store build can
const expoGoAndroid = Platform.OS === 'android' && Constants.executionEnvironment === ExecutionEnvironment.StoreClient;
const usable = Platform.OS !== 'web' && !!projectId && !expoGoAndroid;

/** Android groups notifications by channel; the game has one, named in the phone's language. */
async function ensureChannel(): Promise<void> {
  if (Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync('game', {
    name: i18n.t('settings.notify.channel'),
    importance: Notifications.AndroidImportance.HIGH,
    sound: 'default',
    showBadge: true,
  });
}

const phonePush: PushPlatform = {
  async supported() {
    return usable;
  },
  async permission() {
    const p = await Notifications.getPermissionsAsync();
    if (p.granted || p.ios?.status === Notifications.IosAuthorizationStatus.PROVISIONAL) return 'granted';
    return p.canAskAgain ? 'prompt' : 'denied';
  },
  async register(ask) {
    if (!usable) return null;
    await ensureChannel(); // Android 13+ shows the question only once a channel exists
    let p = await Notifications.getPermissionsAsync();
    if (!p.granted) {
      if (!ask || !p.canAskAgain) return null;
      p = await Notifications.requestPermissionsAsync({ ios: { allowAlert: true, allowBadge: true, allowSound: true } });
      if (!p.granted) return null;
    }
    const { data } = await Notifications.getExpoPushTokenAsync({ projectId });
    return { kind: 'expo', token: data, platform: Platform.OS === 'ios' ? 'ios' : 'android' };
  },
};

/** At start-up (src/boot.ts). */
export function setupPush(): void {
  if (Platform.OS === 'web') return; // the browser build is for tests: its push is the web app's
  Notifications.setNotificationHandler({
    handleNotification: async () => ({ shouldShowBanner: false, shouldShowList: false, shouldPlaySound: false, shouldSetBadge: false }),
  });
  push.configure(phonePush);
  // D53: the server pushes only while no device has the game on screen
  client.setOnScreen(AppState.currentState === 'active');
  AppState.addEventListener('change', (state) => client.setOnScreen(state === 'active'));
  // the icon's number follows the bell; once everything is read, the phone's list is cleared too
  useSocial.subscribe((s, prev) => {
    if (s.unread === prev.unread) return;
    void Notifications.setBadgeCountAsync(s.unread).catch(() => {});
    if (s.unread === 0) void Notifications.dismissAllNotificationsAsync().catch(() => {});
  });
}

/** The first time home opens with a player: ask once (D53). Later the switch is in Settings. */
export function askForPushOnce(): void {
  if (!usable || useApp.getState().settings.push !== null) return;
  void push.enable();
}

let handled: string | null = null;

/** Tapping a notification opens its page — also when it started the app. Rendered once, inside the navigator. */
export function usePushTaps(): void {
  useEffect(() => {
    if (Platform.OS === 'web') return;
    const open = (r: Notifications.NotificationResponse | null) => {
      if (!r || r.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) return;
      const id = r.notification.request.identifier;
      if (handled === id) return;
      handled = id;
      const path = (r.notification.request.content.data as { path?: unknown } | undefined)?.path;
      if (typeof path === 'string' && path.startsWith('/') && !path.startsWith('//')) router.push(path as never);
    };
    open(Notifications.getLastNotificationResponse());
    const sub = Notifications.addNotificationResponseReceivedListener(open);
    return () => sub.remove();
  }, []);
}
