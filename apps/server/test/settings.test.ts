/**
 * Phase 5d — notification and privacy settings (D41–D43).
 */
import { SignJWT } from 'jose';
import type { MatchResult, Seat } from '@l400/engine';
import {
  type AccountSettings,
  type AppNotification,
  applySettingsPatch,
  defaultAccountSettings,
  type FriendsOverview,
  type Leaderboard,
  type NotificationBody,
  type PresenceStatus,
  type PublicProfile,
  type RankedTotals,
  type SettingsPatch,
  usernameKey,
} from '@l400/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createServer, type GameServer } from '../src/app';
import { SupabaseVerifier } from '../src/auth/supabase';
import { loadConfig } from '../src/config';
import { DrizzleMatchRepository } from '../src/db/drizzleRepository';
import { MemoryMatchRepository, type Store } from '../src/db/repository';
import { publicUser } from '../src/http/views';
import { ManualClock } from '../src/rooms/clock';
import { SocialHub } from '../src/social/SocialHub';
import { pgliteDb } from './pgliteDb';
import { FAST, TestClient } from './socketHarness';

const SUPA = 'https://test-project.supabase.co';
const HS = 's'.repeat(40);
const pad = (n: number) => String(n).padStart(12, '0');
const uid = (n: number) => `00000000-0000-4000-8000-${pad(n)}`;
const authUid = (n: number) => `a0000000-0000-4000-8000-${pad(n)}`;
const matchId = (n: number) => `f0000000-0000-4000-8000-${pad(n)}`;
const WIN = (team: 0 | 1) => ({ outcome: 'win', winningTeam: team, by: 'threshold' }) as MatchResult;
const changed = (patch: SettingsPatch): AccountSettings => applySettingsPatch(defaultAccountSettings(), patch);
const tick = () => new Promise((r) => setTimeout(r, 5));

/** A completed match: `seats[s]` is a user id, or null for a bot (seats 0 + 2 are team 0). */
async function finished(repo: Store, id: string, seats: (string | null)[], result: MatchResult, endedAt = new Date()): Promise<void> {
  await repo.createMatch({
    id,
    roomCode: 'ROOMAB',
    startedAt: new Date(endedAt.getTime() - 30 * 60_000),
    players: seats.map((u, s) => ({ seat: s as Seat, userId: u, isBot: u === null, displayName: u ? `P${s}` : 'Bot', team: (s % 2) as 0 | 1 })),
  });
  await repo.finishMatch(id, {
    status: 'completed',
    endedAt,
    result,
    finalScores: [41, 10, 5, 2],
    roundsPlayed: 5,
    decisiveRounds: 0,
    players: seats.map((_, s) => ({ seat: s as Seat, finalScore: 0, bidsMade: 1, bidsBroken: 0, botTakeovers: 0, bestBidMade: 0, aceOfHearts: 0 })),
  });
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
  describe(`settings store — ${label}`, () => {
    let repo: Store;
    let close: () => Promise<void>;
    beforeAll(async () => {
      ({ repo, close } = await make());
    }, 60_000);
    afterAll(async () => close());

    async function account(n: number, name: string): Promise<string> {
      const a = await repo.createAccount({ id: uid(n), authId: authUid(n), displayName: name });
      expect(await repo.setUsername(a.id, name, usernameKey(name))).toBe(true);
      return a.id;
    }

    it('every switch is on until the player changes one; changes are kept (D41–D43)', async () => {
      const A = await account(1, 'hala');
      expect(await repo.getSettings(A)).toEqual(defaultAccountSettings());
      const mine = changed({ notify: { popups: false, levelUp: false }, privacy: { onlineStatus: false } });
      await repo.saveSettings(A, mine, new Date());
      expect(await repo.getSettings(A)).toEqual(mine);
      const again = applySettingsPatch(mine, { notify: { popups: true } });
      await repo.saveSettings(A, again, new Date());
      expect(await repo.getSettings(A)).toEqual(again);
      // only a player who exists has settings
      await expect(repo.saveSettings(uid(999), mine, new Date())).rejects.toThrow();
    });

    it('players hidden from the rankings are left out of the totals; showing them again brings their wins back (D42)', async () => {
      const B = await account(2, 'jad');
      const C = await account(3, 'lara');
      await finished(repo, matchId(1), [B, C, null, null], WIN(0)); // B beats C
      await finished(repo, matchId(2), [B, C, null, null], WIN(1)); // C beats B
      await finished(repo, matchId(3), [B, null, C, null], WIN(0)); // partners: both win
      const byUser = (rows: RankedTotals[]) => Object.fromEntries(rows.map((r) => [r.username, [r.wins, r.games]]));
      expect(byUser(await repo.rankedTotals(null))).toEqual({ jad: [2, 3], lara: [2, 3] });
      await repo.saveSettings(B, changed({ privacy: { rankings: false } }), new Date());
      expect(byUser(await repo.rankedTotals(null))).toEqual({ lara: [2, 3] });
      await repo.saveSettings(B, defaultAccountSettings(), new Date());
      expect(byUser(await repo.rankedTotals(null))).toEqual({ jad: [2, 3], lara: [2, 3] });
    });

    it('players taking no friend requests are not found in search (D42)', async () => {
      const D = await account(4, 'nadia');
      const E = await account(5, 'nadim');
      const names = async () => (await repo.searchAccounts('nad', uid(1), 10)).map((u) => u.username);
      expect(await names()).toEqual(['nadia', 'nadim']);
      await repo.saveSettings(D, changed({ privacy: { friendRequests: false } }), new Date());
      expect(await names()).toEqual(['nadim']);
      // other switches don't hide anyone
      await repo.saveSettings(E, changed({ privacy: { onlineStatus: false, rankings: false, invitations: false } }), new Date());
      expect(await names()).toEqual(['nadim']);
    });

    it('deleting the account removes its settings', async () => {
      const F = await account(6, 'rima');
      await repo.saveSettings(F, changed({ notify: { matchResult: false } }), new Date());
      await repo.deleteAccount(F);
      expect(await repo.getSettings(F)).toEqual(defaultAccountSettings());
    });
  });
}

// ---------------------------------------------------------------------------
// The hub on its own
// ---------------------------------------------------------------------------

describe('social hub with settings', () => {
  async function friends(repo: MemoryMatchRepository, a: string, b: string) {
    for (const [n, name] of [
      [a, 'hala'],
      [b, 'jad'],
    ] as const) {
      const u = await repo.createAccount({ id: n, authId: n.replace(/^0/, 'a'), displayName: name });
      await repo.setUsername(u.id, name, usernameKey(name));
    }
    await repo.addRequest(a, b, new Date());
    await repo.acceptRequest(a, b, new Date());
  }

  function devices() {
    const sent: { to: string; event: string; payload: unknown }[] = [];
    const device = (to: string) => ({ emit: (event: string, payload?: unknown) => (sent.push({ to, event, payload }), true) }) as never;
    const statusesOf = (to: string, userId: string) =>
      sent.filter((e) => e.to === to && e.event === 'friend:status' && (e.payload as { userId: string }).userId === userId).map((e) => (e.payload as { status: PresenceStatus }).status);
    return { sent, device, statusesOf };
  }

  it('a player who appears offline is offline to friends — at once, after reconnecting, and never "online" before their settings load (D42)', async () => {
    const repo = new MemoryMatchRepository();
    const hub = new SocialHub({ repo, clock: new ManualClock() });
    const [A, B] = [uid(11), uid(12)];
    await friends(repo, A, B);
    const { sent, device, statusesOf } = devices();
    const [a1, a2] = [device('a1'), device('a2')];
    hub.connected(device('b'), { id: B, displayName: 'jad', isGuest: false });
    hub.connected(a1, { id: A, displayName: 'hala', isGuest: false });
    hub.connected(a2, { id: A, displayName: 'hala', isGuest: false });
    expect(hub.statusOf(A)).toBe('offline'); // not loaded yet
    await tick();
    expect(hub.statusOf(A)).toBe('online');
    expect(statusesOf('b', A)).toEqual(['online']);

    const hidden = changed({ privacy: { onlineStatus: false } });
    await repo.saveSettings(A, hidden, new Date());
    hub.settingsChanged(A, hidden);
    expect(hub.statusOf(A)).toBe('offline');
    expect(statusesOf('b', A)).toEqual(['online', 'offline']);
    // both of A's devices are told (the second one updates its switches)
    expect(sent.filter((e) => e.event === 'me:settings').map((e) => e.to)).toEqual(['a1', 'a2']);

    // A closes the app and comes back: still offline to B, with no "online" in between
    hub.disconnected(a1, A);
    hub.disconnected(a2, A);
    expect(hub.isOnline(A)).toBe(false);
    hub.connected(device('a3'), { id: A, displayName: 'hala', isGuest: false });
    expect(hub.statusOf(A)).toBe('offline');
    await tick();
    expect(hub.statusOf(A)).toBe('offline');
    expect(statusesOf('b', A).filter((s) => s === 'online')).toHaveLength(1); // only the very first one

    // seen again
    await repo.saveSettings(A, defaultAccountSettings(), new Date());
    hub.settingsChanged(A, defaultAccountSettings());
    expect(hub.statusOf(A)).toBe('online');
    expect(statusesOf('b', A).at(-1)).toBe('online');
  });

  it('a newer change made while the player connects is not undone by the older settings being loaded', async () => {
    const repo = new MemoryMatchRepository();
    const hub = new SocialHub({ repo, clock: new ManualClock() });
    const [A, B] = [uid(13), uid(14)];
    await friends(repo, A, B);
    const { device } = devices();
    hub.connected(device('a'), { id: A, displayName: 'hala', isGuest: false }); // starts loading: everything on
    const hidden = changed({ privacy: { onlineStatus: false } });
    hub.settingsChanged(A, hidden); // arrives before the load finishes (not saved yet)
    await tick();
    expect(hub.statusOf(A)).toBe('offline');
  });

  it('switched-off kinds are neither stored nor sent; the welcome note and invitations always are (D41)', async () => {
    const repo = new MemoryMatchRepository();
    const hub = new SocialHub({ repo, clock: new ManualClock() });
    const [A, B] = [uid(15), uid(16)];
    await friends(repo, A, B);
    const a = publicUser((await repo.getUser(A))!);
    const { sent, device } = devices();
    hub.connected(device('b'), { id: B, displayName: 'jad', isGuest: false });
    await repo.saveSettings(B, changed({ notify: { friendRequest: false, friendAccepted: false, matchResult: false, levelUp: false, achievement: false } }), new Date());
    const result: NotificationBody = { kind: 'matchResult', matchId: matchId(1), result: 'win', left: false, team: 0, teamScores: [41, 3], xp: 110 };
    expect(await hub.notify(B, { kind: 'friendRequest', from: a })).toBeNull();
    expect(await hub.notify(B, { kind: 'friendAccepted', by: a })).toBeNull();
    expect(await hub.notify(B, result)).toBeNull();
    expect(await hub.notify(B, { kind: 'levelUp', level: 3 })).toBeNull();
    expect(await hub.notify(B, { kind: 'achievement', ids: ['wins-1'], matchId: matchId(1) })).toBeNull();
    expect(await hub.notify(B, { kind: 'welcome', keptGuest: false })).not.toBeNull();
    expect(await hub.notify(B, { kind: 'roomInvite', from: a, code: 'ABCDEF' })).not.toBeNull();
    expect(await hub.notify(B, { kind: 'gameInvite', from: a, code: 'ABCDEF' })).not.toBeNull();
    expect((await hub.list(B)).items.map((n) => n.kind).sort()).toEqual(['gameInvite', 'roomInvite', 'welcome']);
    expect(sent.filter((e) => e.event === 'notify:new')).toHaveLength(3);
    // switched on again: they come again (nothing missed is replayed)
    await repo.saveSettings(B, defaultAccountSettings(), new Date());
    expect(await hub.notify(B, { kind: 'levelUp', level: 4 })).toMatchObject({ kind: 'levelUp', level: 4 });
    expect((await hub.list(B)).items).toHaveLength(4);
  });
});

// ---------------------------------------------------------------------------
// HTTP routes and live sockets
// ---------------------------------------------------------------------------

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

describe('settings over HTTP and sockets (D41–D43)', { timeout: 30_000 }, () => {
  let srv: GameServer;
  let repo: MemoryMatchRepository;
  let url: string;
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
    });
    url = `http://127.0.0.1:${await srv.listen()}`;
  });
  afterAll(async () => {
    for (const c of clients) c.disconnect();
    await srv.close();
  });

  type Method = 'GET' | 'POST' | 'PATCH' | 'DELETE';
  let ip = 0;
  const call = async (method: Method, path: string, opts: { token?: string; json?: unknown } = {}) => {
    ip += 1; // each call from its own address: these tests are about the per-player rules, not the per-address limits
    const res = await srv.app.inject({
      method,
      url: path,
      remoteAddress: `10.${(ip >> 16) & 255}.${(ip >> 8) & 255}.${ip & 255}`,
      headers: opts.token ? { authorization: `Bearer ${opts.token}` } : {},
      ...(opts.json !== undefined ? { payload: opts.json as object } : {}),
    });
    return { status: res.statusCode, body: res.body ? JSON.parse(res.body) : null };
  };

  type Who = { id: string; token: string; name: string };
  async function signUp(n: number, username: string): Promise<Who> {
    const s = await call('POST', '/auth/session', { json: { accessToken: await supaToken(authUid(n)) } });
    expect(s.status).toBe(200);
    const p = await call('PATCH', '/me', { token: s.body.token, json: { username } });
    expect(p.status).toBe(200);
    return { id: p.body.user.id, token: p.body.token, name: username };
  }

  async function makeFriends(a: Who, b: Who) {
    expect((await call('POST', '/friends/requests', { token: a.token, json: { userId: b.id } })).body).toEqual({ status: 'sent' });
    expect((await call('POST', `/friends/requests/${a.id}/accept`, { token: b.token })).body).toEqual({ status: 'friends' });
  }

  async function live(who: Who): Promise<TestClient> {
    const c = new TestClient(url, who.name);
    c.token = who.token;
    c.user = { id: who.id, displayName: who.name };
    await c.connect();
    clients.push(c);
    return c;
  }

  const set = (who: Who, patch: unknown) => call('PATCH', '/me/settings', { token: who.token, json: patch });
  const statuses = (c: TestClient, userId: string): PresenceStatus[] =>
    c.log.filter((e) => e.event === 'friend:status' && (e.payload as { userId: string }).userId === userId).map((e) => (e.payload as { status: PresenceStatus }).status);
  const errorOf = (r: { ok: boolean; error?: { code: string } }) => (r.ok ? 'ok' : r.error!.code);

  it('the settings need a session; bad changes are refused; guests change only their notifications', async () => {
    expect((await call('GET', '/me/settings')).status).toBe(401);
    expect((await call('PATCH', '/me/settings', { json: { notify: { popups: false } } })).status).toBe(401);
    const a = await signUp(1, 'settings_a');
    expect(await call('GET', '/me/settings', { token: a.token })).toEqual({ status: 200, body: defaultAccountSettings() });
    for (const bad of [{}, { notify: {} }, { notify: { popups: 'no' } }, { notify: { welcome: false } }, { privacy: { block: true } }, { lang: 'ar' }, []]) {
      expect((await set(a, bad)).body.error.code, JSON.stringify(bad)).toBe('BAD_REQUEST');
    }
    const r = await set(a, { notify: { popups: false }, privacy: { rankings: false } });
    expect(r).toEqual({ status: 200, body: changed({ notify: { popups: false }, privacy: { rankings: false } }) });
    expect((await call('GET', '/me/settings', { token: a.token })).body).toEqual(r.body);

    const guest = (await call('POST', '/auth/guest', { json: { displayName: 'Guesty' } })).body as { token: string; user: { id: string } };
    const g = { id: guest.user.id, token: guest.token, name: 'Guesty' };
    expect((await set(g, { notify: { matchResult: false, popups: false } })).status).toBe(200);
    expect((await call('GET', '/me/settings', { token: g.token })).body.notify).toMatchObject({ matchResult: false, popups: false });
    for (const no of [{ privacy: { rankings: false } }, { notify: { friendRequest: false } }, { notify: { friendAccepted: false } }]) {
      expect((await set(g, no)).body.error.code, JSON.stringify(no)).toBe('GUEST_NOT_ALLOWED');
    }
  });

  it('two quick changes from two devices are both kept', async () => {
    const a = await signUp(2, 'settings_b');
    await Promise.all([set(a, { notify: { levelUp: false } }), set(a, { notify: { achievement: false } }), set(a, { privacy: { invitations: false } })]);
    expect((await call('GET', '/me/settings', { token: a.token })).body).toEqual(
      changed({ notify: { levelUp: false, achievement: false }, privacy: { invitations: false } }),
    );
  });

  it('friend requests off: no new requests, not in search, and the profile says so; a request they sent can still be answered (D42)', async () => {
    const a = await signUp(3, 'closed_a');
    const b = await signUp(4, 'closed_b');
    expect((await set(a, { privacy: { friendRequests: false } })).status).toBe(200);
    const r = await call('POST', '/friends/requests', { token: b.token, json: { userId: a.id } });
    expect([r.status, r.body.error.code]).toEqual([403, 'REQUESTS_OFF']);
    expect((await call('GET', '/friends/search?q=closed', { token: b.token })).body.map((x: { user: { username: string } }) => x.user.username)).toEqual([]);
    expect(((await call('GET', '/users/closed_a')).body as PublicProfile).acceptsRequests).toBe(false);
    expect(((await call('GET', '/users/closed_b')).body as PublicProfile).acceptsRequests).toBe(true);
    // a still sends requests; b answering by "sending" one back makes them friends
    expect((await call('POST', '/friends/requests', { token: a.token, json: { userId: b.id } })).body).toEqual({ status: 'sent' });
    expect((await call('POST', '/friends/requests', { token: b.token, json: { userId: a.id } })).body).toEqual({ status: 'friends' });
    // back on: found again
    await set(a, { privacy: { friendRequests: true } });
    expect((await call('GET', '/friends/search?q=closed_a', { token: b.token })).body).toEqual([expect.objectContaining({ relation: 'friend' })]);
    expect(((await call('GET', '/users/closed_a')).body as PublicProfile).acceptsRequests).toBe(true);
  });

  it('switched-off notifications never arrive; a request still waits on the Friends page (D41)', async () => {
    const a = await signUp(5, 'quiet_a');
    const b = await signUp(6, 'quiet_b');
    await set(a, { notify: { friendRequest: false } });
    const A = await live(a);
    expect((await call('POST', '/friends/requests', { token: b.token, json: { userId: a.id } })).body).toEqual({ status: 'sent' });
    await A.waitFor(() => A.log.some((e) => e.event === 'friends:changed'), 5_000, 'friends changed');
    expect(A.log.filter((e) => e.event === 'notify:new' && (e.payload as AppNotification).kind === 'friendRequest')).toEqual([]);
    expect(((await call('GET', '/notifications', { token: a.token })).body.items as AppNotification[]).map((n) => n.kind)).toEqual(['welcome']);
    const overview = (await call('GET', '/friends', { token: a.token })).body as FriendsOverview;
    expect(overview.incoming.map((r) => r.user.username)).toEqual(['quiet_b']);
  });

  it('appear offline: friends see offline at once and in their list; my other devices get the new settings (D42, D43)', async () => {
    const a = await signUp(7, 'shy_a');
    const b = await signUp(8, 'shy_b');
    await makeFriends(a, b);
    const B = await live(b);
    const A1 = await live(a);
    const A2 = await live(a);
    await B.waitFor(() => statuses(B, a.id).includes('online'), 5_000, 'a online');
    const r = await set(a, { privacy: { onlineStatus: false } });
    expect(r.status).toBe(200);
    await B.waitFor(() => statuses(B, a.id).at(-1) === 'offline', 5_000, 'a offline');
    const list = (await call('GET', '/friends', { token: b.token })).body as FriendsOverview;
    expect(list.friends.find((f) => f.user.id === a.id)?.status).toBe('offline');
    for (const c of [A1, A2]) await c.waitFor(() => c.log.some((e) => e.event === 'me:settings'), 5_000, 'me:settings');
    expect(A2.log.find((e) => e.event === 'me:settings')?.payload).toEqual(r.body);
    // a new device of A does not make A "online" to B
    const before = statuses(B, a.id).length;
    const A3 = await live(a);
    await new Promise((res) => setTimeout(res, 50));
    expect(statuses(B, a.id).slice(before)).not.toContain('online');
    A3.disconnect();
    await set(a, { privacy: { onlineStatus: true } });
    await B.waitFor(() => statuses(B, a.id).at(-1) === 'online', 5_000, 'a online again');
  });

  it('invitations off: the friend who invites is told, and nothing reaches me (D42)', async () => {
    const a = await signUp(9, 'inv_a');
    const b = await signUp(10, 'inv_b');
    await makeFriends(a, b);
    const A = await live(a);
    const B = await live(b);
    await set(b, { privacy: { invitations: false } });
    await A.ok('room:create');
    expect(errorOf(await A.emit('room:invite', { userId: b.id }))).toBe('INVITES_OFF');
    await new Promise((res) => setTimeout(res, 50));
    expect(B.log.filter((e) => e.event === 'notify:new')).toEqual([]);
    // the refusal did not use up the one-a-minute invitation (D36)
    await set(b, { privacy: { invitations: true } });
    expect(await A.ok('room:invite', { userId: b.id })).toEqual({ kind: 'roomInvite' });
    await B.waitFor(() => B.log.some((e) => e.event === 'notify:new'), 5_000, 'invite');
  });

  it('hidden from the rankings: left out at once, others move up, no ranks on the profile; back at the real place when shown (D42)', async () => {
    const a = await signUp(11, 'rank_a');
    const b = await signUp(12, 'rank_b');
    const board = async (who: Who, scope = 'all') => (await call('GET', `/leaderboard?period=all&scope=${scope}`, { token: who.token })).body as Leaderboard;
    await finished(repo, matchId(11), [a.id, b.id, null, null], WIN(0)); // a beats b
    await finished(repo, matchId(12), [a.id, b.id, null, null], WIN(0)); // and again
    await finished(repo, matchId(13), [a.id, b.id, null, null], WIN(1)); // b wins one
    // written straight to storage: tell the boards, as a room does when it saves a ranked match
    const human = (userId: string, seat: Seat) => ({ userId, seat, team: (seat % 2) as 0 | 1, left: false, absent: false, feats: {}, partnerId: null });
    srv.rankings.matchRecorded({ matchId: matchId(13), status: 'completed', result: WIN(1), teamScores: [10, 41], humans: [human(a.id, 0), human(b.id, 1)], awards: [] });
    // (the first test hid its player from the rankings: only these two are on this board)
    const names = (l: Leaderboard) => l.rows.map((r) => [r.user.username, r.rank]);
    expect(names(await board(b))).toEqual([
      ['rank_a', 1],
      ['rank_b', 2],
    ]);
    expect((await board(a)).hidden).toBe(false);

    await set(a, { privacy: { rankings: false } });
    const seenByB = await board(b);
    expect(names(seenByB)).toEqual([['rank_b', 1]]);
    expect(seenByB.me).toMatchObject({ rank: 1 });
    const mine = await board(a);
    expect([mine.hidden, mine.me]).toEqual([true, null]);
    expect(((await call('GET', '/users/rank_a')).body as PublicProfile).ranks).toBeNull();
    expect(((await call('GET', '/me/profile', { token: a.token })).body as PublicProfile).ranks).toBeNull();
    expect(((await call('GET', '/users/rank_b')).body as PublicProfile).ranks).toMatchObject({ all: 1 });

    await set(a, { privacy: { rankings: true } });
    expect(names(await board(b))).toEqual([
      ['rank_a', 1],
      ['rank_b', 2],
    ]);
    expect(((await call('GET', '/users/rank_a')).body as PublicProfile).ranks).toMatchObject({ all: 1 });
  });
});
