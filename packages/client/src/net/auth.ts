/**
 * D29 — accounts sign in with Supabase Auth (email + password, Google, Apple),
 * shared by the web app and the phone apps (D49). Each app makes its own
 * Supabase client — only the public project URL and anon key are in an app —
 * and says where links bring the player back to. Without them accounts are
 * hidden and everyone plays as a guest.
 */
import type { AuthError, SupabaseClient } from '@supabase/supabase-js';
import { api, applySession } from './api';
import { client, RequestError } from './client';
import { push } from './push';
import { setSession, useApp } from './store';

/** The two pages a sign-in link can come back to. */
export type AuthReturn = '/auth/callback' | '/auth/reset';

export interface AuthSetup {
  supabase: SupabaseClient;
  /** The full address of a page in this app: `https://play.example.com/auth/callback`, `lebanese400://auth/callback`. */
  linkTo: (path: AuthReturn) => string;
  /** The project's address and public key: to ask which sign-in providers are switched on (D61). */
  url?: string;
  anonKey?: string;
}

let setup: AuthSetup | null = null;

/** Called once at start-up by each app (null: accounts are off). */
export function configureAuth(value: AuthSetup | null): void {
  setup = value;
  providers = null;
}

export interface SignInProviders {
  google: boolean;
  apple: boolean;
}

let providers: Promise<SignInProviders> | null = null;

/**
 * D61 — the providers switched on in the owner's Supabase project (its public settings), so a button
 * that cannot work is not shown: free publishing has no Sign in with Apple (D59). Both when unknown.
 */
export function signInProviders(): Promise<SignInProviders> {
  if (!providers) {
    const both = { google: true, apple: true };
    providers =
      setup?.url && setup.anonKey
        ? fetch(`${setup.url.replace(/\/+$/, '')}/auth/v1/settings`, { headers: { apikey: setup.anonKey } })
            .then(async (r) => {
              if (!r.ok) return both;
              const ext = ((await r.json()) as { external?: Partial<Record<'google' | 'apple', boolean>> }).external;
              return ext ? { google: ext.google === true, apple: ext.apple === true } : both;
            })
            .catch(() => both)
        : Promise.resolve(both);
  }
  return providers;
}

export function authSupabase(): SupabaseClient | null {
  return setup?.supabase ?? null;
}

/** A sign-in problem with the i18n key to show. */
export class AuthProblem extends Error {
  constructor(readonly key: string) {
    super(key);
  }
}

/** Supabase's error codes as messages for the player. */
export function authProblem(e: AuthError | Error): AuthProblem {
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
    // a confirmation link opened in another browser or on another device: the email is confirmed all the same
    pkce_code_verifier_not_found: 'auth.confirmedSignIn',
  };
  return new AuthProblem(map[code] ?? 'errors.generic');
}

function need(): AuthSetup {
  if (!setup) throw new AuthProblem('errors.ACCOUNTS_DISABLED');
  return setup;
}

/** After any Supabase sign-in: swap its token for our game session; the guest on this device becomes the account (D30). */
export async function finishSignIn(): Promise<void> {
  const { data } = await need().supabase.auth.getSession();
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
  const { error } = await need().supabase.auth.signInWithPassword({ email: email.trim(), password });
  if (error) throw authProblem(error);
  await finishSignIn();
}

/** 'confirm' when the project asks new players to confirm their email first. */
export async function signUpWithEmail(email: string, password: string): Promise<'signed-in' | 'confirm'> {
  const s = need();
  const { data, error } = await s.supabase.auth.signUp({ email: email.trim(), password, options: { emailRedirectTo: s.linkTo('/auth/callback') } });
  if (error) throw authProblem(error);
  if (!data.session) return 'confirm';
  await finishSignIn();
  return 'signed-in';
}

/**
 * The Google / Apple sign-in page, which sends the player back to `/auth/callback`.
 * `redirect`: the browser goes there now (web pages); otherwise the address comes back (phone apps open it in a sign-in sheet).
 */
export async function providerSignInUrl(provider: 'google' | 'apple', redirect: boolean): Promise<string> {
  const s = need();
  const { data, error } = await s.supabase.auth.signInWithOAuth({ provider, options: { redirectTo: s.linkTo('/auth/callback'), skipBrowserRedirect: !redirect } });
  if (error || !data.url) throw authProblem(error ?? new Error('no url'));
  return data.url;
}

/**
 * D54 — iPhones: Apple's own sheet hands back an ID token, which Supabase signs in with.
 * `nonce` is the one-time secret whose SHA-256 went to Apple, so a stolen token cannot be replayed.
 */
export async function signInWithIdToken(provider: 'apple', token: string, nonce: string): Promise<void> {
  const { error } = await need().supabase.auth.signInWithIdToken({ provider, token, nonce });
  if (error) throw authProblem(error);
  await finishSignIn();
}

const exchanged = new Map<string, Promise<void>>();
const signedIn = new Map<string, Promise<void>>();

/**
 * A link came back with `?code=…` (PKCE: Google / Apple, confirm email, new password):
 * swap it for a Supabase session. The same link may arrive twice (a phone's sign-in
 * sheet and the app's link handler): each code is used once.
 */
export function exchangeLinkCode(code: string): Promise<void> {
  let pending = exchanged.get(code);
  if (!pending) {
    pending = (async () => {
      const { error } = await need().supabase.auth.exchangeCodeForSession(code);
      if (error) throw authProblem(error);
    })();
    exchanged.set(code, pending);
  }
  return pending;
}

/** Back from Google / Apple or a confirmation link: the code, then our game session (once per code). */
export function completeSignIn(code: string): Promise<void> {
  let pending = signedIn.get(code);
  if (!pending) {
    pending = exchangeLinkCode(code).then(finishSignIn);
    signedIn.set(code, pending);
  }
  return pending;
}

/** What a sign-in link brought back: a code to exchange, or the reason it failed. */
export function readSignInLink(url: string): { code: string | null; failed: boolean } {
  const hashAt = url.indexOf('#');
  const main = hashAt >= 0 ? url.slice(0, hashAt) : url;
  const queryAt = main.indexOf('?');
  const q = new URLSearchParams(queryAt >= 0 ? main.slice(queryAt + 1) : '');
  const h = new URLSearchParams(hashAt >= 0 ? url.slice(hashAt + 1) : '');
  const failed = ['error', 'error_description'].some((k) => q.has(k) || h.has(k));
  return { code: failed ? null : q.get('code'), failed };
}

export async function sendPasswordReset(email: string): Promise<void> {
  const s = need();
  const { error } = await s.supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: s.linkTo('/auth/reset') });
  if (error) throw authProblem(error);
}

export async function setNewPassword(password: string): Promise<void> {
  const { error } = await need().supabase.auth.updateUser({ password });
  if (error) throw authProblem(error);
  await finishSignIn();
}

export type SignInMethod = 'email' | 'google' | 'apple';

/**
 * D43 — how I sign in, shown only to me: the email and the method, from the sign-in
 * service's own session on this device (our game server never stores the email).
 */
export async function signInInfo(): Promise<{ email: string | null; method: SignInMethod | null; hasPassword: boolean } | null> {
  if (!setup) return null;
  const { data } = await setup.supabase.auth.getSession();
  const user = data.session?.user;
  if (!user) return null;
  const meta = user.app_metadata as { provider?: string; providers?: string[] } | undefined;
  const providers = meta?.providers ?? (meta?.provider ? [meta.provider] : []);
  const known = (p: string | undefined): SignInMethod | null => (p === 'email' || p === 'google' || p === 'apple' ? p : null);
  return { email: user.email ?? null, method: known(meta?.provider) ?? known(providers[0]), hasPassword: providers.includes('email') };
}

export async function signOut(): Promise<void> {
  await push.forget(); // D53: no more of this player's notifications on this device
  await setup?.supabase.auth.signOut().catch(() => {});
  client.disconnect();
  client.resetRoom();
  setSession(null);
}
