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
    });
    expect(ok.corsOrigins).toEqual(['https://play.example.com']);
    expect(ok.warnings).toEqual([]);
    expect(ok.supabaseUrl).toBe('https://abcd.supabase.co');
  });

  it('development works without secrets but warns', () => {
    const c = loadConfig({});
    expect(c.jwtSecret.length).toBeGreaterThanOrEqual(32);
    expect(c.warnings.length).toBe(3); // random JWT secret, no database, no accounts (guests only)
    expect(loadConfig({ CORS_ORIGINS: 'https://a.com, https://b.com' }).corsOrigins).toEqual(['https://a.com', 'https://b.com']);
  });
});
