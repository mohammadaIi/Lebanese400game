/**
 * Test flags. In the browser build (end-to-end tests) they come from the
 * address (`?e2e=1&fast=1`) and last for the browser session, like the web
 * app's; in the phone apps from EXPO_PUBLIC_E2E / EXPO_PUBLIC_FAST at build time.
 */
import { Platform } from 'react-native';

// written out in full: Expo fills in EXPO_PUBLIC_* values when it builds the app
const BUILD = { e2e: process.env.EXPO_PUBLIC_E2E === '1', fast: process.env.EXPO_PUBLIC_FAST === '1' };

export function flag(name: 'e2e' | 'fast'): boolean {
  if (Platform.OS !== 'web') return BUILD[name];
  const present = typeof location !== 'undefined' && new URLSearchParams(location.search).has(name);
  try {
    if (present) sessionStorage.setItem(`l400.${name}`, '1');
    return sessionStorage.getItem(`l400.${name}`) === '1';
  } catch {
    return present;
  }
}
