/**
 * D29 — accounts sign in with Supabase Auth (email + password, Google, Apple).
 * Only the public project URL and anon key are in the app; everything
 * else (keys, providers) lives in the owner's Supabase project and our server.
 * Without them, accounts are hidden and players play as guests (as before).
 */
import { type AuthError, createClient, type SupabaseClient } from '@supabase/supabase-js';
import { api, applySession } from './api';
import { client, RequestError } from './client';
import { setSession, useApp } from './store';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export const supabase: SupabaseClient | null =
  url && anonKey
    ? createClient(url, anonKey, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'pkce', storageKey: 'l400.supabase' } })
    : null;

export const accountsEnabled = supabase !== null;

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

/** A sign-in problem with the i18n key to show. */
export class AuthProblem extends Error {
  constructor(readonly key: string) {
    super(key);
  }
}

function problem(e: AuthError | Error): AuthProblem {
  const code = (e as AuthError).code ?? '';
  const map: Record<string, string> = {
    invalid_credentials: 'auth.badLogin',
    user_already_exists: 'auth.exists',
    email_exists: 'auth.exists',
    weak_password: 'auth.weakPassword',
    email_not_confirmed: 'auth.confirmFirst',
    over_email_send_rate_limit: 'auth.tooMany',
    over_request_rate_limit: 'auth.tooMany',
    validation_failed: 'auth.badEmail',
    email_address_invalid: 'auth.badEmail',
  };
  return new AuthProblem(map[code] ?? 'errors.generic');
}

function need(): SupabaseClient {
  if (!supabase) throw new AuthProblem('errors.ACCOUNTS_DISABLED');
  return supabase;
}

/** After any Supabase sign-in: swap its token for our game session; the guest on this device becomes the account (D30). */
export async function finishSignIn(): Promise<void> {
  const { data } = await need().auth.getSession();
  const accessToken = data.session?.access_token;
  if (!accessToken) throw new AuthProblem('errors.UNAUTHENTICATED');
  const current = useApp.getState().session;
  const guestToken = current && current.user.isGuest !== false ? current.token : undefined;
  try {
    const r = await api.session(accessToken, guestToken);
    applySession(r, r.needsUsername);
  } catch (err) {
    throw new AuthProblem(err instanceof RequestError ? `errors.${err.error.code}` : 'errors.generic');
  }
}

export async function signInWithEmail(email: string, password: string): Promise<void> {
  const { error } = await need().auth.signInWithPassword({ email: email.trim(), password });
  if (error) throw problem(error);
  await finishSignIn();
}

/** 'confirm' when the project asks new players to confirm their email first. */
export async function signUpWithEmail(email: string, password: string): Promise<'signed-in' | 'confirm'> {
  const { data, error } = await need().auth.signUp({ email: email.trim(), password, options: { emailRedirectTo: `${location.origin}/auth/callback` } });
  if (error) throw problem(error);
  if (!data.session) return 'confirm';
  await finishSignIn();
  return 'signed-in';
}

/** Leaves the app for Google / Apple; they send the player back to /auth/callback. */
export async function signInWithProvider(provider: 'google' | 'apple'): Promise<void> {
  const { error } = await need().auth.signInWithOAuth({ provider, options: { redirectTo: `${location.origin}/auth/callback` } });
  if (error) throw problem(error);
}

export async function sendPasswordReset(email: string): Promise<void> {
  const { error } = await need().auth.resetPasswordForEmail(email.trim(), { redirectTo: `${location.origin}/auth/reset` });
  if (error) throw problem(error);
}

export async function setNewPassword(password: string): Promise<void> {
  const { error } = await need().auth.updateUser({ password });
  if (error) throw problem(error);
  await finishSignIn();
}

export type SignInMethod = 'email' | 'google' | 'apple';

/**
 * D43 — how I sign in, shown only to me: the email and the method, from the sign-in
 * service's own session on this device (our game server never stores the email).
 */
export async function signInInfo(): Promise<{ email: string | null; method: SignInMethod | null; hasPassword: boolean } | null> {
  if (!supabase) return null;
  const { data } = await supabase.auth.getSession();
  const user = data.session?.user;
  if (!user) return null;
  const meta = user.app_metadata as { provider?: string; providers?: string[] } | undefined;
  const providers = meta?.providers ?? (meta?.provider ? [meta.provider] : []);
  const known = (p: string | undefined): SignInMethod | null => (p === 'email' || p === 'google' || p === 'apple' ? p : null);
  return { email: user.email ?? null, method: known(meta?.provider) ?? known(providers[0]), hasPassword: providers.includes('email') };
}

export async function signOut(): Promise<void> {
  await supabase?.auth.signOut().catch(() => {});
  client.disconnect();
  client.resetRoom();
  setSession(null);
}
