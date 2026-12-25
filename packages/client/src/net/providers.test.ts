/** D61 — which sign-in buttons show: the owner's Supabase settings decide; both when unknown. */
import type { SupabaseClient } from '@supabase/supabase-js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { configureAuth, signInProviders } from './auth';

const setup = (url?: string) => configureAuth({ supabase: {} as SupabaseClient, linkTo: (p) => p, url, anonKey: url && 'anon' });

describe('signInProviders', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    configureAuth(null);
  });

  it("reads the project's public settings once, with the public key", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ external: { email: true, google: true, apple: false } })));
    vi.stubGlobal('fetch', fetchMock);
    setup('https://abcd.supabase.co/');
    expect(await signInProviders()).toEqual({ google: true, apple: false });
    expect(await signInProviders()).toEqual({ google: true, apple: false });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith('https://abcd.supabase.co/auth/v1/settings', { headers: { apikey: 'anon' } });
  });

  it('both buttons when the settings cannot be read', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('nope', { status: 404 })));
    setup('https://abcd.supabase.co');
    expect(await signInProviders()).toEqual({ google: true, apple: true });
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new Error('offline'))));
    setup('https://abcd.supabase.co');
    expect(await signInProviders()).toEqual({ google: true, apple: true });
    setup(undefined);
    expect(await signInProviders()).toEqual({ google: true, apple: true });
  });
});
