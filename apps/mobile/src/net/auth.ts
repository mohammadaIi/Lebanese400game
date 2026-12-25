/**
 * D49 — accounts in the phone apps, with the same sign-in as the web (D29):
 * email and password in the app; Google and Apple in the phone's own secure
 * sign-in sheet (the browser build goes to their page and back, like the web).
 * Links (Google, Apple, confirm email, new password) come back into the app at
 * `lebanese400://auth/callback` and `…/auth/reset`. Without the public project
 * URL and anon key in the build, accounts are hidden and players play as guests.
 */
import { AuthProblem, completeSignIn, configureAuth, providerSignInUrl, readSignInLink, signInWithIdToken } from '@l400/client/net';
import { createClient } from '@supabase/supabase-js';
import * as AppleAuthentication from 'expo-apple-authentication';
import * as Crypto from 'expo-crypto';
import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import { Platform } from 'react-native';
import { isSignInReturn } from './links';

// written out in full: Expo fills in EXPO_PUBLIC_* values when it builds the app
const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
const anonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;

export const accountsEnabled = !!(url && anonKey);

/**
 * Phones' JavaScript has no Web Crypto: the sign-in's one-time secret (PKCE) needs
 * strong random numbers and SHA-256, which expo-crypto gives from the phone itself.
 */
function installCrypto(): void {
  if (Platform.OS === 'web') return;
  const g = globalThis as { crypto?: { getRandomValues?: unknown; subtle?: unknown } };
  const c = (g.crypto ??= {});
  c.getRandomValues ??= Crypto.getRandomValues;
  c.subtle ??= {
    digest: (algorithm: string | { name: string }, data: BufferSource) => {
      const name = typeof algorithm === 'string' ? algorithm : algorithm.name;
      if (name !== 'SHA-256') return Promise.reject(new Error(`unsupported digest ${name}`));
      return Crypto.digest(Crypto.CryptoDigestAlgorithm.SHA256, data);
    },
  };
}

/** At start-up: the Supabase client, kept in the app's own storage like the game session. */
export function setupAccounts(): void {
  if (!url || !anonKey) {
    configureAuth(null);
    return;
  }
  installCrypto();
  const supabase = createClient(url, anonKey, {
    auth: {
      storage: localStorage,
      storageKey: 'l400.supabase',
      persistSession: true,
      // a phone sleeps: the sign-in refreshes when it is next used instead of on a timer
      autoRefreshToken: false,
      // the app reads its links itself (/auth/callback)
      detectSessionInUrl: false,
      flowType: 'pkce',
    },
  });
  // `auth/callback` → lebanese400://auth/callback on phones, https://…/auth/callback in the browser build
  configureAuth({ supabase, linkTo: (path) => Linking.createURL(path.slice(1)), url, anonKey });
}

/**
 * D54 — iPhones sign in with Apple through Apple's own button and sheet. Android and
 * the browser build keep Apple's web page in a sign-in sheet (signInWithProvider).
 */
export async function nativeAppleAvailable(): Promise<boolean> {
  if (Platform.OS !== 'ios' || !accountsEnabled) return false;
  return AppleAuthentication.isAvailableAsync().catch(() => false);
}

export async function signInWithAppleNative(): Promise<'done' | 'cancelled'> {
  installCrypto();
  // a one-time secret: Apple puts its SHA-256 into the token, Supabase checks it against the secret
  const nonce = Array.from(Crypto.getRandomBytes(32), (b) => b.toString(16).padStart(2, '0')).join('');
  const hashed = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, nonce);
  let credential: AppleAuthentication.AppleAuthenticationCredential;
  try {
    credential = await AppleAuthentication.signInAsync({
      requestedScopes: [AppleAuthentication.AppleAuthenticationScope.FULL_NAME, AppleAuthentication.AppleAuthenticationScope.EMAIL],
      nonce: hashed,
    });
  } catch (err) {
    if ((err as { code?: string }).code === 'ERR_REQUEST_CANCELED') return 'cancelled';
    throw new AuthProblem('errors.generic');
  }
  if (!credential.identityToken) throw new AuthProblem('errors.generic');
  await signInWithIdToken('apple', credential.identityToken, nonce);
  return 'done';
}

let sheetOpen = false;

/**
 * Google / Apple. Phones: their page opens in a sign-in sheet over the app and
 * hands the result back here ('done', or 'cancelled' if the player closed it).
 * The browser build leaves for their page and comes back to /auth/callback ('left').
 */
export async function signInWithProvider(provider: 'google' | 'apple'): Promise<'done' | 'cancelled' | 'left'> {
  if (Platform.OS === 'web') {
    await providerSignInUrl(provider, true);
    return 'left';
  }
  const page = await providerSignInUrl(provider, false);
  sheetOpen = true;
  try {
    const result = await WebBrowser.openAuthSessionAsync(page, Linking.createURL('auth/callback'));
    if (result.type !== 'success') return 'cancelled';
    const { code, failed } = readSignInLink(result.url);
    if (failed || !code) throw new AuthProblem('errors.generic');
    await completeSignIn(code);
    return 'done';
  } finally {
    sheetOpen = false;
  }
}

/**
 * Android hands the sheet's return link to the whole app as well: while a sheet
 * is open, the sheet takes it and the app does not open /auth/callback for it
 * (app/+native-intent.ts).
 */
export function isSheetReturn(path: string): boolean {
  return sheetOpen && isSignInReturn(path);
}

// ---- come back to the invite (or page) the player started from (spec §13.3), as on the web.
// The web keeps it for the browser tab; the app for half an hour (an invite left for later is stale).
const RETURN_KEY = 'l400.returnTo';
const RETURN_MS = 30 * 60_000;

export function rememberReturn(path: string): void {
  try {
    if (path.startsWith('/') && !path.startsWith('/auth/')) localStorage.setItem(RETURN_KEY, JSON.stringify({ path, at: Date.now() }));
  } catch {
    /* no storage */
  }
}

/** The remembered page (once), else home. */
export function takeReturn(): string {
  try {
    const saved = JSON.parse(localStorage.getItem(RETURN_KEY) ?? 'null') as { path?: unknown; at?: unknown } | null;
    localStorage.removeItem(RETURN_KEY);
    const p = saved?.path;
    const fresh = typeof saved?.at === 'number' && Date.now() - saved.at < RETURN_MS;
    return fresh && typeof p === 'string' && p.startsWith('/') && !p.startsWith('//') ? p : '/';
  } catch {
    return '/';
  }
}
