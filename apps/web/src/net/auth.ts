/**
 * D29 — accounts on the web: this site's Supabase client (only the public
 * project URL and anon key are in the app; keys and providers live in the
 * owner's Supabase project and our server). Sign-in links come back to this
 * site's /auth/callback and /auth/reset. The sign-in steps are shared with the
 * phone apps (`@l400/client/net`). Without the keys, accounts are hidden and
 * players play as guests (as before).
 */
import { configureAuth, providerSignInUrl } from '@l400/client/net';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export const supabase: SupabaseClient | null =
  url && anonKey
    ? createClient(url, anonKey, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'pkce', storageKey: 'l400.supabase' } })
    : null;

configureAuth(supabase && { supabase, linkTo: (path) => `${location.origin}${path}`, url, anonKey });

export const accountsEnabled = supabase !== null;

export { AuthProblem, finishSignIn, sendPasswordReset, setNewPassword, type SignInMethod, signInInfo, signInWithEmail, signOut, signUpWithEmail } from '@l400/client/net';

// ---- come back to the invite (or page) the player started from (spec §13.3)
const RETURN_KEY = 'l400.returnTo';
export function rememberReturn(path: string): void {
  try {
    if (path.startsWith('/') && !path.startsWith('/auth/')) sessionStorage.setItem(RETURN_KEY, path);
  } catch {
    /* private mode */
  }
}
export function takeReturn(): string {
  try {
    const p = sessionStorage.getItem(RETURN_KEY);
    sessionStorage.removeItem(RETURN_KEY);
    return p && p.startsWith('/') && !p.startsWith('//') ? p : '/';
  } catch {
    return '/';
  }
}

/** Leaves the app for Google / Apple; they send the player back to /auth/callback. */
export async function signInWithProvider(provider: 'google' | 'apple'): Promise<void> {
  await providerSignInUrl(provider, true);
}
