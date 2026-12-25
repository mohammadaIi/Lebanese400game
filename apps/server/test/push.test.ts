/**
 * Phase 6c — push notifications to phones and browsers (D53).
 */
import { createServer as createHttpServer, type IncomingMessage, type Server as HttpServer } from 'node:http';
import { SignJWT } from 'jose';
import { type AppNotification, notificationPath, PUSH_DEVICES_PER_PLAYER, usernameKey } from '@l400/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createServer, type GameServer } from '../src/app';
import { SupabaseVerifier } from '../src/auth/supabase';
import { loadConfig } from '../src/config';
import { DrizzleMatchRepository } from '../src/db/drizzleRepository';
import { MemoryMatchRepository, type PushDevice, type Store } from '../src/db/repository';
import { publicUser } from '../src/http/views';
import { ExpoPush, isWebPushEndpoint, newWebPushKeys, PushService, type PushMessage, type PushTransport, WebPush } from '../src/push/PushService';
import { ManualClock } from '../src/rooms/clock';
import { SocialHub } from '../src/social/SocialHub';
import { pgliteDb } from './pgliteDb';
import { FAST, TestClient } from './socketHarness';

const pad = (n: number) => String(n).padStart(12, '0');
const uid = (n: number) => `00000000-0000-4000-8000-${pad(n)}`;
const authUid = (n: number) => `a0000000-0000-4000-8000-${pad(n)}`;
const EXPO = (n: number) => `ExponentPushToken[device-${pad(n)}]`;
const FCM = (n: number) => `https://fcm.googleapis.com/fcm/send/browser-${n}`;
const KEYS = { p256dh: 'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM', auth: 'tBHItJI5svbpez7KI4CCXg' };

function device(n: number, userId: string, over: Partial<PushDevice> = {}): PushDevice {
  return { token: EXPO(n), userId, kind: 'expo', platform: 'android', keys: null, lang: 'en', updatedAt: new Date(1_800_000_000_000 + n * 1000), ...over };
}

// ---------------------------------------------------------------------------
// Storage — the same contract in memory and on Postgres
// ---------------------------------------------------------------------------

const stores: [string, () => Promise<{ repo: Store; close: () => Promise<void> }>][] = [
  ['memory', async () => ({ repo: new MemoryMatchRepository(), close: async () => {} })],
  [
    'Postgres (PGlite)',
    async () => {
      const env = await pgliteDb();
      return { repo: new DrizzleMatchRepository(env.db), close: env.close };
    },
  ],
];

for (const [label, make] of stores) {
  describe(`push devices — ${label}`, () => {
    let repo: Store;
    let close: () => Promise<void>;
    beforeAll(async () => {
      ({ repo, close } = await make());
    }, 60_000);
    afterAll(async () => close());

    const account = async (n: number) => (await repo.createAccount({ id: uid(n), authId: authUid(n), displayName: `p${n}` })).id;
    const tokens = async (userId: string) => (await repo.pushDevices(userId)).map((d) => d.token).sort();

    it('a device belongs to whoever registered it last; each player keeps their newest devices', async () => {
      const a = await account(1);
      const b = await account(2);
      await repo.savePushDevice(device(1, a), PUSH_DEVICES_PER_PLAYER);
      await repo.savePushDevice(device(2, a, { kind: 'web', token: FCM(2), platform: 'web', keys: KEYS, lang: 'ar' }), PUSH_DEVICES_PER_PLAYER);
      expect(await tokens(a)).toEqual([EXPO(1), FCM(2)].sort());
      expect((await repo.pushDevices(a)).find((d) => d.kind === 'web')).toMatchObject({ keys: KEYS, lang: 'ar', platform: 'web' });
      // b signs in on a's phone
      await repo.savePushDevice(device(1, b, { updatedAt: new Date(1_900_000_000_000) }), PUSH_DEVICES_PER_PLAYER);
      expect(await tokens(a)).toEqual([FCM(2)]);
      expect(await tokens(b)).toEqual([EXPO(1)]);
      // at most `keep`: the one not registered for longest goes
      for (let i = 10; i < 13; i++) await repo.savePushDevice(device(i, a), 3);
      expect(await tokens(a)).toEqual([EXPO(10), EXPO(11), EXPO(12)].sort());
    });

    it('a player removes only their own device; dead tokens and deleted accounts are forgotten', async () => {
      const a = await account(3);
      const b = await account(4);
      await repo.savePushDevice(device(20, a), 10);
      await repo.savePushDevice(device(21, a), 10);
      await repo.savePushDevice(device(22, b), 10);
      await repo.removePushDevice(EXPO(20), b);
      expect(await tokens(a)).toEqual([EXPO(20), EXPO(21)]);
      await repo.removePushDevice(EXPO(20), a);
      expect(await tokens(a)).toEqual([EXPO(21)]);
      await repo.forgetPushTokens([EXPO(21), 'unknown']);
      expect(await tokens(a)).toEqual([]);
      await repo.deleteAccount(b);
      expect(await tokens(b)).toEqual([]);
    });
  });
}

// ---------------------------------------------------------------------------
// What is pushed
// ---------------------------------------------------------------------------

class FakeTransport implements PushTransport {
  readonly sent: PushMessage[] = [];
  gone: string[] = [];
  publicKey = 'BPUBLIC';
  async send(messages: PushMessage[]): Promise<string[]> {
    this.sent.push(...messages);
    return this.gone;
  }
}

async function accounts(repo: MemoryMatchRepository, ...names: string[]) {
  const out = [];
  for (const [i, name] of names.entries()) {
    const u = await repo.createAccount({ id: uid(300 + i), authId: authUid(300 + i), displayName: name });
    await repo.setUsername(u.id, name, usernameKey(name));
    out.push((await repo.getUser(u.id))!);
  }
  return out;
}

describe('push messages (D53)', () => {
  it('say what the bell says, in the language of each device, and open the right page', async () => {
    const repo = new MemoryMatchRepository();
    const [a, b] = await accounts(repo, 'nour', 'omar');
    const expo = new FakeTransport();
    const web = new FakeTransport();
    const push = new PushService({ repo, expo, web });
    await repo.savePushDevice(device(1, b!.id, { platform: 'ios', lang: 'ar' }), 10);
    await repo.savePushDevice(device(2, b!.id, { kind: 'web', token: FCM(2), platform: 'web', keys: KEYS }), 10);
    const hub = new SocialHub({ repo, clock: new ManualClock(), push });
    const n = await hub.notify(b!.id, { kind: 'roomInvite', from: publicUser(a!), code: 'K7QX2M' });
    await new Promise((r) => setTimeout(r, 10));
    expect(expo.sent).toHaveLength(1);
    expect(expo.sent[0]).toMatchObject({ path: '/join/K7QX2M', tag: 'room-K7QX2M', badge: 1, title: '٤٠٠ اللبنانية' });
    expect(expo.sent[0]!.body).toContain('دعوة من');
    expect(expo.sent[0]!.body).toContain('nour');
    expect(web.sent).toHaveLength(1);
    expect(web.sent[0]).toMatchObject({ title: 'Lebanese 400', path: '/join/K7QX2M' });
    expect(web.sent[0]!.body).toMatch(/nour.*invites you to play|invit/i);
    expect(n && notificationPath(n)).toBe('/join/K7QX2M');
  });

  it('pages: requests → Friends, accepted → their profile, invitations → the room, results and badges → my profile', () => {
    const who = { id: uid(1), username: 'سامي', displayName: 'سامي', avatar: null, xp: 0, level: 1, isGuest: false };
    const base = { id: 'x', at: new Date(0).toISOString(), read: false };
    const path = (n: object) => notificationPath({ ...base, ...n } as AppNotification);
    expect(path({ kind: 'friendRequest', from: who })).toBe('/friends');
    expect(path({ kind: 'friendAccepted', by: who })).toBe(`/u/${encodeURIComponent('سامي')}`);
    expect(path({ kind: 'gameInvite', from: who, code: 'K7QX2M' })).toBe('/watch/K7QX2M');
    expect(path({ kind: 'levelUp', level: 3 })).toBe('/me');
    expect(path({ kind: 'achievement', ids: ['wins-1'], matchId: 'm' })).toBe('/me');
  });

  it('nothing is pushed while the game is on screen on any device; the welcome note never; switched-off kinds never', async () => {
    const repo = new MemoryMatchRepository();
    const [a, b] = await accounts(repo, 'rami', 'lina');
    const expo = new FakeTransport();
    const hub = new SocialHub({ repo, clock: new ManualClock(), push: new PushService({ repo, expo, web: null }) });
    await repo.savePushDevice(device(5, b!.id), 10);
    const settle = () => new Promise((r) => setTimeout(r, 10));
    const phone = { emit: () => true } as never;
    const laptop = { emit: () => true } as never;
    const user = { id: b!.id, displayName: 'lina', isGuest: false };

    hub.connected(laptop, user); // a browser tab, shown
    hub.connected(phone, user, false); // the app, in the background
    await hub.notify(b!.id, { kind: 'friendRequest', from: publicUser(a!) });
    await settle();
    expect(expo.sent).toHaveLength(0); // she sees the pop-up on the laptop

    hub.screen(laptop, false); // the tab is hidden
    await hub.notify(b!.id, { kind: 'friendAccepted', by: publicUser(a!) });
    await settle();
    expect(expo.sent.map((m) => m.path)).toEqual(['/u/rami']);

    hub.disconnected(laptop, b!.id);
    hub.disconnected(phone, b!.id);
    await hub.notify(b!.id, { kind: 'welcome', keptGuest: false });
    await hub.notify(b!.id, { kind: 'levelUp', level: 2 });
    await settle();
    expect(expo.sent).toHaveLength(2);

    await repo.saveSettings(b!.id, { notify: { friendRequest: true, friendAccepted: true, matchResult: true, levelUp: false, achievement: true, popups: true }, privacy: { onlineStatus: true, friendRequests: true, invitations: true, rankings: true } }, new Date());
    await hub.notify(b!.id, { kind: 'levelUp', level: 3 });
    await settle();
    expect(expo.sent).toHaveLength(2); // D41: switched off → not made, not pushed
  });

  it('forgets devices the push service says are gone', async () => {
    const repo = new MemoryMatchRepository();
    const [, b] = await accounts(repo, 'x1', 'y1');
    const expo = new FakeTransport();
    expo.gone = [EXPO(7)];
    await repo.savePushDevice(device(7, b!.id), 10);
    await new PushService({ repo, expo, web: null }).send(b!.id, { kind: 'levelUp', level: 2, id: 'n', at: '', read: false });
    expect(await repo.pushDevices(b!.id)).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// The push services
// ---------------------------------------------------------------------------

async function stubServer(handle: (req: IncomingMessage, body: string) => { status: number; json?: unknown }) {
  const seen: { url: string; headers: IncomingMessage['headers']; body: string }[] = [];
  const server: HttpServer = createHttpServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      seen.push({ url: req.url ?? '', headers: req.headers, body });
      const out = handle(req, body);
      res.writeHead(out.status, { 'content-type': 'application/json' });
      res.end(out.json === undefined ? '' : JSON.stringify(out.json));
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  const port = (server.address() as { port: number }).port;
  return { seen, url: `http://127.0.0.1:${port}`, close: () => new Promise<void>((r) => server.close(() => r())) };
}

const msg = (d: PushDevice, body = 'hello'): PushMessage => ({ device: d, title: 'Lebanese 400', body, path: '/me', tag: 't', badge: 2 });

describe('push services', () => {
  it('only known browser push services are ever called', () => {
    expect(isWebPushEndpoint('https://fcm.googleapis.com/fcm/send/abc')).toBe(true);
    expect(isWebPushEndpoint('https://updates.push.services.mozilla.com/wpush/v2/abc')).toBe(true);
    expect(isWebPushEndpoint('https://web.push.apple.com/QH8i')).toBe(true);
    expect(isWebPushEndpoint('https://wns2-par02p.notify.windows.com/w/?token=x')).toBe(true);
    expect(isWebPushEndpoint('https://fcm.googleapis.com.evil.example/x')).toBe(false);
    expect(isWebPushEndpoint('https://fcm.googleapis.com:8443/x')).toBe(false);
    expect(isWebPushEndpoint('http://fcm.googleapis.com/x')).toBe(false);
    expect(isWebPushEndpoint('http://127.0.0.1:9000/push')).toBe(false);
    expect(isWebPushEndpoint('http://127.0.0.1:9000/push', true)).toBe(true);
    expect(isWebPushEndpoint('http://10.0.0.5/push', true)).toBe(false);
  });

  it("Expo: sends to phones, badges only on iPhones, forgets removed apps from tickets and from receipts", async () => {
    let call = 0;
    const stub = await stubServer((req, body) => {
      call += 1;
      if (req.url === '/--/api/v2/push/send') {
        const items = JSON.parse(body) as { to: string }[];
        return { status: 200, json: { data: items.map((m, i) => (m.to === EXPO(2) ? { status: 'error', message: 'gone', details: { error: 'DeviceNotRegistered' } } : { status: 'ok', id: `ticket-${call}-${i}` })) } };
      }
      const { ids } = JSON.parse(body) as { ids: string[] };
      return { status: 200, json: { data: Object.fromEntries(ids.map((id) => [id, id.endsWith('-2') ? { status: 'error', details: { error: 'DeviceNotRegistered' } } : { status: 'ok' }])) } };
    });
    const clock = new ManualClock();
    try {
      const expo = new ExpoPush({ baseUrl: stub.url, accessToken: 'secret-token', now: () => clock.now() });
      const devices = [device(1, uid(1), { platform: 'ios' }), device(2, uid(1)), device(3, uid(1))];
      expect(await expo.send(devices.map((d) => msg(d)))).toEqual([EXPO(2)]);
      const sent = JSON.parse(stub.seen[0]!.body);
      expect(stub.seen[0]!.headers.authorization).toBe('Bearer secret-token');
      expect(sent[0]).toMatchObject({ to: EXPO(1), body: 'hello', data: { path: '/me' }, channelId: 'game', badge: 2 });
      expect(sent[1]).not.toHaveProperty('badge');
      expect(await expo.sweep()).toEqual([]); // receipts are read about 15 minutes later
      clock.advance(15 * 60_000);
      expect(await expo.sweep()).toEqual([EXPO(3)]); // ticket-1-2
      expect(await expo.sweep()).toEqual([]);
    } finally {
      await stub.close();
    }
  });

  it('Web Push: signed, encrypted, and forgotten when the browser unsubscribed', async () => {
    const stub = await stubServer((req) => ({ status: req.url === '/gone' ? 410 : 201 }));
    try {
      const keys = newWebPushKeys();
      const web = new WebPush({ ...keys, contact: 'mailto:owner@example.com' }, true);
      const ok = device(1, uid(1), { kind: 'web', platform: 'web', token: `${stub.url}/ok`, keys: KEYS });
      const gone = device(2, uid(1), { kind: 'web', platform: 'web', token: `${stub.url}/gone`, keys: KEYS });
      const elsewhere = device(3, uid(1), { kind: 'web', platform: 'web', token: 'http://10.9.9.9/x', keys: KEYS });
      expect(await web.send([msg(ok), msg(gone), msg(elsewhere)])).toEqual([gone.token]);
      expect(stub.seen.map((s) => s.url).sort()).toEqual(['/gone', '/ok']); // never the unknown address
      const req = stub.seen.find((s) => s.url === '/ok')!;
      expect(req.headers['content-encoding']).toBe('aes128gcm');
      expect(req.headers.authorization).toMatch(new RegExp(`^vapid t=.+, k=${keys.publicKey}$`));
      expect(req.body).not.toContain('hello'); // encrypted for that browser only
    } finally {
      await stub.close();
    }
  });
});

// ---------------------------------------------------------------------------
// Routes and live sockets
// ---------------------------------------------------------------------------

const SUPA = 'https://test-project.supabase.co';
const HS = 's'.repeat(40);

async function supaToken(sub: string): Promise<string> {
  return new SignJWT({ email: `${sub.slice(-4)}@example.com`, role: 'authenticated', is_anonymous: false, user_metadata: {} })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(sub)
    .setIssuer(`${SUPA}/auth/v1`)
    .setAudience('authenticated')
    .setIssuedAt()
    .setExpirationTime('1h')
    .sign(new TextEncoder().encode(HS));
}

describe('push over HTTP and sockets (D53)', { timeout: 30_000 }, () => {
  let srv: GameServer;
  let repo: MemoryMatchRepository;
  let url: string;
  const expo = new FakeTransport();
  const clients: TestClient[] = [];

  beforeAll(async () => {
    repo = new MemoryMatchRepository();
    srv = await createServer({
      config: loadConfig({ NODE_ENV: 'test', PORT: '0', HOST: '127.0.0.1', LOG_LEVEL: 'silent', PUBLIC_WEB_URL: 'https://l400.test', JWT_SECRET: 'j'.repeat(40) }),
      repo,
      logger: false,
      timing: FAST,
      realtime: { rateLimit: { capacity: 10_000, perSecond: 10_000 } },
      supabase: { verifier: new SupabaseVerifier({ url: SUPA, jwtSecret: HS }), admin: null },
      push: { expo, web: new FakeTransport() },
    });
    url = `http://127.0.0.1:${await srv.listen()}`;
  });
  afterAll(async () => {
    for (const c of clients) c.disconnect();
    await srv.close();
  });

  let ip = 0;
  const call = async (method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', path: string, opts: { token?: string; json?: unknown } = {}) => {
    ip += 1;
    const res = await srv.app.inject({
      method,
      url: path,
      remoteAddress: `10.1.${(ip >> 8) & 255}.${ip & 255}`,
      headers: opts.token ? { authorization: `Bearer ${opts.token}` } : {},
      ...(opts.json !== undefined ? { payload: opts.json as object } : {}),
    });
    return { status: res.statusCode, body: res.body ? JSON.parse(res.body) : null };
  };

  async function signUp(n: number, username: string): Promise<{ id: string; token: string }> {
    const s = await call('POST', '/auth/session', { json: { accessToken: await supaToken(authUid(n)) } });
    const p = await call('PATCH', '/me', { token: s.body.token, json: { username } });
    return { id: p.body.user.id, token: p.body.token };
  }

  it('the config names the browsers key; registering needs a session and a well-formed device', async () => {
    expect((await call('GET', '/push/config')).body).toEqual({ webPushKey: 'BPUBLIC' });
    const reg = { kind: 'expo', token: EXPO(1), platform: 'android', lang: 'ar' };
    expect((await call('PUT', '/me/push', { json: reg })).status).toBe(401);
    const guest = (await call('POST', '/auth/guest', { json: { displayName: 'Pushy' } })).body;
    expect((await call('PUT', '/me/push', { token: guest.token, json: { ...reg, token: 'not-a-token' } })).status).toBe(400);
    expect((await call('PUT', '/me/push', { token: guest.token, json: { kind: 'web', endpoint: 'https://evil.example.com/x', keys: KEYS, lang: 'en' } })).status).toBe(400);
    // guests get push too (results, levels, badges — D41)
    expect((await call('PUT', '/me/push', { token: guest.token, json: reg })).status).toBe(204);
    expect((await call('PUT', '/me/push', { token: guest.token, json: { kind: 'web', endpoint: FCM(9), keys: KEYS, lang: 'en' } })).status).toBe(204);
    expect((await repo.pushDevices(guest.user.id)).map((d) => [d.kind, d.platform, d.lang])).toEqual([
      ['expo', 'android', 'ar'],
      ['web', 'web', 'en'],
    ]);
    expect((await call('DELETE', '/me/push', { token: guest.token, json: { token: EXPO(1) } })).status).toBe(204);
    expect((await repo.pushDevices(guest.user.id)).map((d) => d.token)).toEqual([FCM(9)]);
  });

  it('a friend request reaches the phone only when the app is in the background', async () => {
    const a = await signUp(41, 'pusher_a');
    const b = await signUp(42, 'pusher_b');
    expect((await call('PUT', '/me/push', { token: b.token, json: { kind: 'expo', token: EXPO(42), platform: 'ios', lang: 'en' } })).status).toBe(204);
    const phone = new TestClient(url, 'b');
    phone.token = b.token;
    phone.user = { id: b.id, displayName: 'pusher_b' };
    await phone.connect(b.token, { onScreen: true });
    clients.push(phone);
    expect((await call('POST', '/friends/requests', { token: a.token, json: { userId: b.id } })).body).toEqual({ status: 'sent' });
    await new Promise((r) => setTimeout(r, 50));
    expect(expo.sent.filter((m) => m.device.userId === b.id)).toHaveLength(0); // the pop-up shows in the app

    expect((await phone.emit('client:screen', { onScreen: false })).ok).toBe(true);
    expect((await call('DELETE', `/friends/requests/${b.id}`, { token: a.token })).status).toBe(204);
    expect((await call('POST', '/friends/requests', { token: a.token, json: { userId: b.id } })).body).toEqual({ status: 'sent' });
    await new Promise((r) => setTimeout(r, 50));
    const mine = expo.sent.filter((m) => m.device.userId === b.id);
    expect(mine.map((m) => [m.path, m.badge])).toEqual([['/friends', 2]]); // unread: the welcome note and this request
    expect(mine[0]!.body).toContain('pusher_a');
  });
});
