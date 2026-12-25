import { describe, expect, it } from 'vitest';
import { TokenService } from '../src/auth/tokens';
import { loadConfig } from '../src/config';

const user = { id: '00000000-0000-4000-8000-000000000001', displayName: 'محمد', isGuest: true };
const SECRET = 'x'.repeat(40);

describe('session tokens', () => {
  it('round-trips a guest user, and an account with its avatar', async () => {
    const t = new TokenService(SECRET);
    expect(await t.verify(await t.issue(user))).toEqual({ ...user, avatar: null });
    const account = { id: user.id, displayName: 'abu_ali', isGuest: false, avatar: 'preset:cedar' };
    expect(await t.verify(await t.issue(account))).toEqual(account);
  });

  it('rejects tampered, foreign, expired and malformed tokens', async () => {
    const t = new TokenService(SECRET);
    const token = await t.issue(user);
    const [h, p, s] = token.split('.');
    const forged = `${h}.${Buffer.from(JSON.stringify({ sub: user.id, name: 'Admin', iss: 'lebanese400' })).toString('base64url')}.${s}`;
    await expect(t.verify(forged)).rejects.toThrow();
    await expect(new TokenService('y'.repeat(40)).verify(token)).rejects.toThrow();
    await expect(t.verify(await t.issue(user, '-1s'))).rejects.toThrow();
    await expect(t.verify(undefined)).rejects.toThrow();
    await expect(t.verify(`${h}.${p}`)).rejects.toThrow();
  });
});

describe('config', () => {
  it('production requires JWT_SECRET and DATABASE_URL', () => {
    expect(() => loadConfig({ NODE_ENV: 'production', DATABASE_URL: 'postgres://x' })).toThrow(/JWT_SECRET/);
    expect(() => loadConfig({ NODE_ENV: 'production', JWT_SECRET: SECRET })).toThrow(/DATABASE_URL/);
    expect(() => loadConfig({ NODE_ENV: 'production', JWT_SECRET: 'short', DATABASE_URL: 'postgres://x' })).toThrow();
    const ok = loadConfig({
      NODE_ENV: 'production',
      JWT_SECRET: SECRET,
      DATABASE_URL: 'postgres://x',
      PUBLIC_WEB_URL: 'https://play.example.com',
      SUPABASE_URL: 'https://abcd.supabase.co',
      SUPABASE_SERVICE_ROLE_KEY: 'service-role-key-xxxxxxxx',
      WEB_PUSH_PUBLIC_KEY: 'B'.repeat(87),
      WEB_PUSH_PRIVATE_KEY: 'p'.repeat(43),
      PUSH_LOCAL_ENDPOINTS: '1',
    });
    expect(ok.corsOrigins).toEqual(['https://play.example.com']);
    expect(ok.warnings).toEqual([]);
    expect(ok.supabaseUrl).toBe('https://abcd.supabase.co');
    // D53: the contact defaults to the web address; production never sends push to this computer
    expect(ok.webPush).toEqual({ publicKey: 'B'.repeat(87), privateKey: 'p'.repeat(43), contact: 'https://play.example.com' });
    expect(ok.pushLocalEndpoints).toBe(false);
    expect(ok.expoPush).toEqual({ url: 'https://exp.host', accessToken: null });
  });

  it('push: production without browser keys warns and leaves browsers out; a bad contact is refused (D53)', () => {
    const base = { NODE_ENV: 'production', JWT_SECRET: SECRET, DATABASE_URL: 'postgres://x', SUPABASE_URL: 'https://abcd.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'service-role-key-xxxxxxxx' };
    const c = loadConfig(base);
    expect(c.webPush).toBeNull();
    expect(c.warnings).toEqual([expect.stringMatching(/WEB_PUSH/)]);
    expect(() => loadConfig({ ...base, WEB_PUSH_PUBLIC_KEY: 'B'.repeat(87), WEB_PUSH_PRIVATE_KEY: 'p'.repeat(43), WEB_PUSH_CONTACT: 'owner@example.com' })).toThrow(/WEB_PUSH_CONTACT/);
  });

  it('development works without secrets but warns', () => {
    const c = loadConfig({});
    expect(c.jwtSecret.length).toBeGreaterThanOrEqual(32);
    expect(c.warnings.length).toBe(4); // random JWT secret, no database, no accounts (guests only), new browser push keys
    expect(c.webPush?.contact).toBe('mailto:push@example.invalid'); // the local web address is not https
    expect(loadConfig({ CORS_ORIGINS: 'https://a.com, https://b.com' }).corsOrigins).toEqual(['https://a.com', 'https://b.com']);
  });
});
