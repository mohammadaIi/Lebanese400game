/**
 * App start-up, before the first screen: storage, the server address, sign-in
 * (D49), saved settings, language and direction (D46), push (D53), sounds.
 */
import 'expo-sqlite/localStorage/install'; // the shared store keeps the session and settings in localStorage
import { configureClient } from '@l400/client/config';
import { detectLang, initI18n, type Lang } from '@l400/client/i18n';
import { hydrate, useApp, wakeServer } from '@l400/client/net';
import { getLocales } from 'expo-localization';
import * as Updates from 'expo-updates';
import { DevSettings, I18nManager, Platform } from 'react-native';
import { TEXTURES } from './assets';
import { flag } from './flags';
import { setupAccounts } from './net/auth';
import { setupPush } from './push';
import { serverAddress } from './server';
import { sound } from './sound';

const RELOAD_KEY = 'l400.dirReload';

/**
 * Arabic is right-to-left. React Native picks the direction when the app
 * starts, so a change of language restarts the app once (D46).
 */
function applyDirection(lang: Lang): void {
  const rtl = lang === 'ar';
  if (Platform.OS === 'web') {
    document.documentElement.lang = lang;
    document.documentElement.dir = rtl ? 'rtl' : 'ltr';
    return;
  }
  I18nManager.allowRTL(rtl);
  I18nManager.forceRTL(rtl);
  if (I18nManager.isRTL === rtl) {
    localStorage.removeItem(RELOAD_KEY);
    return;
  }
  // restart once for this direction; if it still does not apply, carry on rather than loop
  if (localStorage.getItem(RELOAD_KEY) === lang) return;
  localStorage.setItem(RELOAD_KEY, lang);
  // expo-updates restarts store builds; during development the dev server does it
  if (__DEV__) DevSettings.reload();
  else void Updates.reloadAsync().catch(() => {});
}

configureClient({
  serverUrl: serverAddress(),
  testHooks: flag('e2e'),
  textures: TEXTURES,
  onLangApplied: applyDirection,
});
setupAccounts();
void wakeServer(); // D61: the free server may be asleep (D59)

hydrate(detectLang(getLocales()[0]?.languageTag));
initI18n(useApp.getState().settings.lang);
setupPush(); // D53, after the texts: Android's notification channel is named in the app's language

const applySound = () => {
  const s = useApp.getState().settings;
  sound.configure({ soundOn: s.soundOn, soundVolume: s.soundVolume, musicOn: s.musicOn, musicVolume: s.musicVolume });
};
applySound();
useApp.subscribe((s, prev) => {
  if (s.settings !== prev.settings) applySound();
});
