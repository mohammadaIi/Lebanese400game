/**
 * Which game server the app talks to.
 * - Store builds: EXPO_PUBLIC_SERVER_URL, fixed at build time.
 * - Development (Expo Go): the computer running `pnpm dev:server`, found from Expo's dev address.
 * - Test builds (EXPO_PUBLIC_SERVER_PICKER=1) can type another address, kept on the phone (D48).
 */
import Constants from 'expo-constants';
import { Platform } from 'react-native';

const KEY = 'l400.serverUrl';

/** Test builds and development let the player type the server address. */
export const canPickServer: boolean = __DEV__ || process.env.EXPO_PUBLIC_SERVER_PICKER === '1';

function defaultServer(): string {
  const fixed = process.env.EXPO_PUBLIC_SERVER_URL;
  if (fixed) return fixed.replace(/\/$/, '');
  if (Platform.OS === 'web' && typeof location !== 'undefined') return `${location.protocol}//${location.hostname}:8080`;
  // Expo Go / dev builds: the Metro address is the developer's computer, where the server runs too
  const host = Constants.expoConfig?.hostUri?.split(':')[0];
  return `http://${host ?? 'localhost'}:8080`;
}

export function serverAddress(): string {
  if (canPickServer) {
    try {
      const saved = localStorage.getItem(KEY);
      if (saved) return saved;
    } catch {
      /* no storage yet */
    }
  }
  return defaultServer();
}

/** A typed address, cleaned up: `192.168.1.5:8080` → `http://192.168.1.5:8080`. Null if it is not an address. */
export function normalizeServer(input: string): string | null {
  const text = input.trim().replace(/\/+$/, '');
  if (!text) return null;
  const withScheme = /^https?:\/\//i.test(text) ? text : `http://${text}`;
  try {
    const u = new URL(withScheme);
    return u.hostname ? `${u.protocol}//${u.host}` : null;
  } catch {
    return null;
  }
}

export function saveServer(url: string | null): void {
  try {
    if (url) localStorage.setItem(KEY, url);
    else localStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}
