/**
 * The app's frame: start-up (storage, server, sign-in, language, sounds), the
 * Cairo font, screens, notification pop-ups, toasts and the connection banner. Phones play upright,
 * tablets turn freely; coming back to the app reconnects at once (D47).
 */
import '../src/boot';
// one file per weight: the package's main entry would bundle all eight weights
import { Cairo_400Regular } from '@expo-google-fonts/cairo/400Regular';
import { Cairo_700Bold } from '@expo-google-fonts/cairo/700Bold';
import { Cairo_900Black } from '@expo-google-fonts/cairo/900Black';
import { useFonts } from '@expo-google-fonts/cairo/useFonts';
import { client, useApp } from '@l400/client/net';
import { Stack } from 'expo-router';
import * as ScreenOrientation from 'expo-screen-orientation';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { AppState, Dimensions, Platform, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { usePushTaps } from '../src/push';
import { sound } from '../src/sound';
import { ConnectionBanner, Toasts } from '../src/ui/kit';
import { useDir } from '../src/ui/layout';
import { NotePopups } from '../src/ui/social';
import { colors } from '../src/ui/theme';

void SplashScreen.preventAutoHideAsync().catch(() => {});

/** Invite links opened from outside still have home underneath. */
export const unstable_settings = { initialRouteName: 'index' };

/** In the browser build the cards are painted with "Cairo" (as on the web), so that name is loaded too. */
const FONTS = { Cairo_400Regular, Cairo_700Bold, Cairo_900Black, ...(Platform.OS === 'web' ? { Cairo: Cairo_900Black } : {}) };

function usePhoneBehaviour(): void {
  useEffect(() => {
    if (Platform.OS === 'web') return;
    const { width, height } = Dimensions.get('screen');
    if (Math.min(width, height) < 600) void ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP).catch(() => {});
  }, []);
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      const active = state === 'active';
      sound.setForeground(active);
      if (active) client.wake();
    });
    return () => sub.remove();
  }, []);
}

/** D53 — tapping a notification opens its page; mounted with the navigator. */
function PushTaps() {
  usePushTaps();
  return null;
}

export default function RootLayout() {
  const [loaded, error] = useFonts(FONTS);
  const signedIn = useApp((s) => !!s.session);
  const dir = useDir();
  usePhoneBehaviour();
  useEffect(() => {
    if (loaded || error) void SplashScreen.hideAsync().catch(() => {});
  }, [loaded, error]);
  if (!loaded && !error) return null;
  return (
    <SafeAreaProvider style={{ backgroundColor: colors['night-900'] }}>
      {/* the browser build: tells react-native-web the direction, so start/end styles and switches
          follow Arabic as on phones (where it comes from I18nManager, D46) */}
      <View style={{ flex: 1 }} {...(Platform.OS === 'web' ? ({ dir } as object) : null)}>
        <StatusBar style="light" />
        <Stack screenOptions={{ headerShown: false, animation: 'fade', contentStyle: { backgroundColor: colors['night-900'] } }}>
          <Stack.Screen name="room/[code]" options={{ gestureEnabled: false }} />
        </Stack>
        <PushTaps />
        {signedIn && <NotePopups />}
        <Toasts />
        <ConnectionBanner />
      </View>
    </SafeAreaProvider>
  );
}
