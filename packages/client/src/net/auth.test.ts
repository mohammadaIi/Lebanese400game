import type { SupabaseClient } from '@supabase/supabase-js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthProblem, authProblem, completeSignIn, configureAuth, exchangeLinkCode, readSignInLink, signInInfo } from './auth';

/** A stand-in for the Supabase client: only what the sign-in code uses. */
function fakeSupabase(over: { exchange?: () => Promise<{ error: unknown }>; session?: unknown } = {}) {
  const exchangeCodeForSession = vi.fn(over.exchange ?? (async () => ({ error: null })));
  const getSession = vi.fn(async () => ({ data: { session: over.session ?? null } }));
  const supabase = { auth: { exchangeCodeForSession, getSession } } as unknown as SupabaseClient;
  configureAuth({ supabase, linkTo: (path) => `lebanese400:/${path}` });
  return { exchangeCodeForSession, getSession };
}

afterEach(() => configureAuth(null));

describe('links back from sign-in (D49)', () => {
  it('reads the code from a link into the app or a web page', () => {
    expect(readSignInLink('lebanese400://auth/callback?code=abc123')).toEqual({ code: 'abc123', failed: false });
    expect(readSignInLink('exp://192.168.1.5:8081/--/auth/callback?code=xyz')).toEqual({ code: 'xyz', failed: false });
    expect(readSignInLink('https://play.example.com/auth/callback?code=c1#')).toEqual({ code: 'c1', failed: false });
  });

  it('a link that says the sign-in failed (in the query or after #) has no code', () => {
    expect(readSignInLink('lebanese400://auth/callback?error=access_denied&error_description=Cancelled')).toEqual({ code: null, failed: true });
    expect(readSignInLink('lebanese400://auth/callback?code=abc#error_description=expired')).toEqual({ code: null, failed: true });
    expect(readSignInLink('lebanese400://auth/callback')).toEqual({ code: null, failed: false });
  });

  it("uses each link's code once, even when the link arrives twice", async () => {
    const { exchangeCodeForSession } = fakeSupabase();
    await Promise.all([exchangeLinkCode('c1'), exchangeLinkCode('c1')]);
    await exchangeLinkCode('c1');
    expect(exchangeCodeForSession).toHaveBeenCalledTimes(1);
    await exchangeLinkCode('c2');
    expect(exchangeCodeForSession).toHaveBeenCalledTimes(2);
  });

  it('signing in from a link that arrives twice gives one answer', async () => {
    // no session after the exchange: the game server is never asked, both callers hear the same problem
    const { exchangeCodeForSession } = fakeSupabase();
    const results = await Promise.allSettled([completeSignIn('c3'), completeSignIn('c3')]);
    expect(exchangeCodeForSession).toHaveBeenCalledTimes(1);
    for (const r of results) {
      expect(r.status).toBe('rejected');
      expect((r as PromiseRejectedResult).reason).toBeInstanceOf(AuthProblem);
      expect(((r as PromiseRejectedResult).reason as AuthProblem).key).toBe('errors.UNAUTHENTICATED');
    }
  });

  it('a confirmation link opened on another device says the email is confirmed', async () => {
    fakeSupabase({ exchange: async () => ({ error: Object.assign(new Error('PKCE code verifier not found in storage'), { code: 'pkce_code_verifier_not_found' }) }) });
    await expect(exchangeLinkCode('c4')).rejects.toMatchObject({ key: 'auth.confirmedSignIn' });
  });

  it('without accounts in this build, a link explains that accounts are off', async () => {
    await expect(exchangeLinkCode('c5')).rejects.toMatchObject({ key: 'errors.ACCOUNTS_DISABLED' });
    expect(await signInInfo()).toBeNull();
  });
});

describe("Supabase's errors as messages for the player", () => {
  const key = (code: string) => authProblem(Object.assign(new Error(code), { code })).key;
  it('maps the codes', () => {
    expect(key('invalid_credentials')).toBe('auth.badLogin');
    expect(key('email_exists')).toBe('auth.exists');
    expect(key('user_already_exists')).toBe('auth.exists');
    expect(key('weak_password')).toBe('auth.weakPassword');
    expect(key('email_not_confirmed')).toBe('auth.confirmFirst');
    expect(key('over_request_rate_limit')).toBe('auth.tooMany');
    expect(key('email_address_invalid')).toBe('auth.badEmail');
    expect(key('something_new')).toBe('errors.generic');
    expect(authProblem(new Error('no code')).key).toBe('errors.generic');
  });
});

describe('how I sign in (D43)', () => {
  it('reads the email and method from the sign-in session on this device', async () => {
    fakeSupabase({ session: { user: { email: 'a@b.co', app_metadata: { provider: 'google', providers: ['google', 'email'] } } } });
    expect(await signInInfo()).toEqual({ email: 'a@b.co', method: 'google', hasPassword: true });
  });
});
