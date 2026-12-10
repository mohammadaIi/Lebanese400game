/**
 * Phase 5b — friends, online status, invitations and notifications (D34–D37).
 */
import { SignJWT } from 'jose';
import type { MatchResult, Seat } from '@l400/engine';
import { type AppNotification, type FriendsOverview, levelFor, type PlayerSearchResult, type PresenceStatus, usernameKey } from '@l400/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createServer, type GameServer } from '../src/app';
import { SupabaseVerifier } from '../src/auth/supabase';
import { loadConfig } from '../src/config';
import { DrizzleMatchRepository } from '../src/db/drizzleRepository';
import { MemoryMatchRepository, type Store } from '../src/db/repository';
import { publicUser } from '../src/http/views';
import type { MatchRecorded } from '../src/rooms/Room';
import { ManualClock } from '../src/rooms/clock';
import { SocialHub } from '../src/social/SocialHub';
import { pgliteDb } from './pgliteDb';
import { lobbyWith, playToEnd, setup } from './roomHelpers';
import { FAST, TestClient } from './socketHarness';

const SUPA = 'https://test-project.supabase.co';
const HS = 's'.repeat(40);
const pad = (n: number) => String(n).padStart(12, '0');
const uid = (n: number) => `00000000-0000-4000-8000-${pad(n)}`;
const authUid = (n: number) => `a0000000-0000-4000-8000-${pad(n)}`;
const noteId = (n: number) => `e0000000-0000-4000-8000-${pad(n)}`;
const matchId = (n: number) => `f0000000-0000-4000-8000-${pad(n)}`;
const WIN0 = { outcome: 'win', winningTeam: 0, by: 'threshold' } as MatchResult;
const SEATS: Seat[] = [0, 1, 2, 3];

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
  describe(`friends store — ${label}`, () => {
    let repo: Store;
    let close: () => Promise<void>;
    beforeAll(async () => {
      ({ repo, close } = await make());
    }, 60_000);
    afterAll(async () => close());

    async function account(n: number, name: string | null): Promise<string> {
      const a = await repo.createAccount({ id: uid(n), authId: authUid(n), displayName: name ?? 'Player' });
      if (name) expect(await repo.setUsername(a.id, name, usernameKey(name))).toBe(true);
      return a.id;
    }

    it('search: by the start of the name, look-alikes match, `_` is not a wildcard; exact name first, then shorter ones', async () => {
      const me = await account(1, 'searcher');
      await account(2, 'karim_400');
      await account(3, 'karimx');
      await account(4, 'Karim');
      await account(5, 'karimo');
      await account(6, 'أحمد');
      await account(7, null); // has not chosen a username yet
      await repo.deleteAccount(await account(8, 'karim_9'));
      await repo.upsertUser({ id: uid(9), displayName: 'karim guest', isGuest: true });
      const names = async (p: string, limit = 10) => (await repo.searchAccounts(p, me, limit)).map((u) => u.username);
      expect(await names('karim')).toEqual(['Karim', 'karimo', 'karimx', 'karim_400']);
      expect(await names('karim_')).toEqual(['karim_400']);
      expect(await names('احمد')).toEqual(['أحمد']);
      expect(await names('searcher')).toEqual([]); // never myself
      expect(await names('karim', 2)).toEqual(['Karim', 'karimo']);
    });

    it('requests and friendships: one request each way, accepting makes both friends and clears both requests', async () => {
      const a = await account(11, 'amal');
      const b = await account(12, 'bilal');
      const c = await account(13, 'carla');
      const t = new Date('2026-12-10T10:00:00Z');
      expect(await repo.addRequest(a, b, t)).toBe(true);
      expect(await repo.addRequest(a, b, t)).toBe(false);
      expect([await repo.hasRequest(a, b), await repo.hasRequest(b, a)]).toEqual([true, false]);
      expect((await repo.incomingRequests(b)).map((r) => r.user.username)).toEqual(['amal']);
      expect((await repo.outgoingRequests(a)).map((r) => [r.user.username, r.at.toISOString()])).toEqual([['bilal', t.toISOString()]]);
      expect(await repo.acceptRequest(b, a, t)).toBe(false); // nothing from b yet
      await repo.addRequest(b, a, t); // now both asked
      expect(await repo.acceptRequest(a, b, new Date('2026-12-10T11:00:00Z'))).toBe(true);
      expect([await repo.hasRequest(a, b), await repo.hasRequest(b, a)]).toEqual([false, false]);
      expect([await repo.areFriends(a, b), await repo.areFriends(b, a)]).toEqual([true, true]);
      expect(await repo.friendIds(a)).toEqual([b]);
      const fb = await repo.friends(b);
      expect(fb.map((f) => [f.user.id, f.since.toISOString()])).toEqual([[a, '2026-12-10T11:00:00.000Z']]);
      expect(await repo.removeRequest(c, a)).toBe(false);
      await repo.addRequest(c, a, t);
      expect(await repo.removeRequest(c, a)).toBe(true);
      expect(await repo.removeFriend(b, a)).toBe(true);
      expect([await repo.areFriends(a, b), await repo.areFriends(b, a)]).toEqual([false, false]);
      expect(await repo.removeFriend(a, b)).toBe(false);
    });

    it('notifications: newest first, only the latest N kept, removed by kind and player, all marked read', async () => {
      const a = await account(21, 'dana');
      const b = await account(22, 'eli');
      for (let i = 0; i < 5; i++) {
        await repo.addNotification(
          { id: noteId(i), userId: a, kind: 'levelUp', subjectId: null, data: { level: i + 2 }, createdAt: new Date(Date.UTC(2026, 11, 10, 10, i)) },
          3,
        );
      }
      await repo.addNotification({ id: noteId(9), userId: a, kind: 'friendRequest', subjectId: b, data: {}, createdAt: new Date(Date.UTC(2026, 11, 10, 11)) }, 3);
      let list = await repo.notifications(a, 100);
      expect(list.map((n) => n.id)).toEqual([noteId(9), noteId(4), noteId(3)]);
      expect(list[1]).toMatchObject({ kind: 'levelUp', data: { level: 6 }, readAt: null });
      expect(await repo.removeNotifications(a, 'friendRequest', b)).toEqual([noteId(9)]);
      expect(await repo.removeNotifications(a, 'friendRequest', b)).toEqual([]);
      await repo.markNotificationsRead(a, new Date());
      list = await repo.notifications(a, 100);
      expect(list.map((n) => n.id)).toEqual([noteId(4), noteId(3)]);
      expect(list.every((n) => n.readAt !== null)).toBe(true);
    });

    it('deleting an account removes its friendships, requests and notifications on both sides', async () => {
      const a = await account(31, 'fadi');
      const b = await account(32, 'ghada');
      const c = await account(33, 'hiba');
      const t = new Date();
      await repo.addRequest(a, b, t);
      await repo.acceptRequest(a, b, t);
      await repo.addRequest(c, a, t);
      await repo.addNotification({ id: noteId(31), userId: b, kind: 'friendAccepted', subjectId: a, data: {}, createdAt: t }, 100);
      await repo.addNotification({ id: noteId(32), userId: a, kind: 'welcome', subjectId: null, data: { keptGuest: false }, createdAt: t }, 100);
      await repo.deleteAccount(a);
      expect(await repo.friendIds(b)).toEqual([]);
      expect(await repo.outgoingRequests(c)).toEqual([]);
      expect(await repo.notifications(b, 100)).toEqual([]);
      expect(await repo.notifications(a, 100)).toEqual([]);
      expect(await repo.searchAccounts('fadi', b, 10)).toEqual([]);
    });

    it('a finished match reports each human’s XP with their totals before and after (for level-ups)', async () => {
      const a = await account(41, 'imad');
      const players = SEATS.map((s) => ({ seat: s, userId: s === 0 ? a : null, isBot: s !== 0, displayName: s === 0 ? 'imad' : 'Bot', team: (s % 2) as 0 | 1 }));
      const end = (status: 'completed' | 'abandoned') => ({
        status,
        endedAt: new Date(),
        result: status === 'completed' ? WIN0 : null,
        finalScores: [41, 3, 2, 1],
        roundsPlayed: 5,
        decisiveRounds: 0,
        players: SEATS.map((s) => ({ seat: s, finalScore: 0, bidsMade: s === 0 ? 2 : 0, bidsBroken: 0, botTakeovers: 0, bestBidMade: 0, aceOfHearts: 0 })),
      });
      await repo.createMatch({ id: matchId(1), roomCode: 'ROOMAB', startedAt: new Date(), players });
      expect(await repo.finishMatch(matchId(1), end('completed'))).toEqual([{ seat: 0, userId: a, xp: 120, before: 0, after: 120 }]);
      await repo.createMatch({ id: matchId(2), roomCode: 'ROOMAB', startedAt: new Date(), players });
      expect(await repo.finishMatch(matchId(2), end('abandoned'))).toEqual([]);
    });
  });
}

// ---------------------------------------------------------------------------
// The hub on its own
// ---------------------------------------------------------------------------

describe('social hub', () => {
  async function accounts(repo: MemoryMatchRepository, ...names: string[]) {
    const out = [];
    for (const [i, name] of names.entries()) {
      const u = await repo.createAccount({ id: uid(200 + i), authId: authUid(200 + i), displayName: name });
      await repo.setUsername(u.id, name, usernameKey(name));
      out.push((await repo.getUser(u.id))!);
    }
    return out;
  }

  it('30 friend requests an hour per player (D34)', () => {
    const clock = new ManualClock();
    const hub = new SocialHub({ repo: new MemoryMatchRepository(), clock });
    for (let i = 0; i < 30; i++) expect(hub.takeRequestSlot(uid(1))).toBe(true);
    expect(hub.takeRequestSlot(uid(1))).toBe(false);
    expect(hub.takeRequestSlot(uid(2))).toBe(true); // others are not affected
    clock.advance(60 * 60 * 1000);
    expect(hub.takeRequestSlot(uid(1))).toBe(true);
  });

  it('notifications reach every device of the player, show current names, and drop ones about deleted players', async () => {
    const repo = new MemoryMatchRepository();
    const hub = new SocialHub({ repo, clock: new ManualClock() });
    const [a, b] = await accounts(repo, 'nour', 'omar');
    const sent: [string, unknown][] = [];
    const device = (tag: string) => ({ emit: (e: string, p?: unknown) => (sent.push([`${tag}:${e}`, p]), true) }) as never;
    hub.connected(device('b1'), { id: b!.id, displayName: 'omar', isGuest: false });
    hub.connected(device('b2'), { id: b!.id, displayName: 'omar', isGuest: false });
    const n = await hub.notify(b!.id, { kind: 'friendRequest', from: publicUser(a!) });
    expect(sent.filter(([e]) => e.endsWith('notify:new')).map(([e]) => e)).toEqual(['b1:notify:new', 'b2:notify:new']);
    expect(n).toMatchObject({ kind: 'friendRequest', from: { username: 'nour' }, read: false });
    await repo.setUsername(a!.id, 'nour_2', 'nour_2');
    expect((await hub.list(b!.id)).items[0]).toMatchObject({ id: n!.id, from: { username: 'nour_2' } });
    repo.users.get(a!.id)!.deleted = true;
    expect(await hub.list(b!.id)).toEqual({ items: [], unread: 0 });
  });

  it('abandoned and restarted matches tell nobody anything', async () => {
    const repo = new MemoryMatchRepository();
    const hub = new SocialHub({ repo, clock: new ManualClock() });
    const humans = [{ userId: uid(1), seat: 0 as Seat, team: 0 as const, left: false, absent: true, feats: {}, partnerId: null }];
    for (const status of ['abandoned', 'restarted'] as const) hub.matchRecorded({ matchId: matchId(9), status, result: null, teamScores: [0, 0], humans, awards: [] });
    await new Promise((r) => setTimeout(r, 10));
    expect(await repo.notifications(uid(1), 100)).toEqual([]);
  });
});

describe('match results and level-ups from a real match (D37)', () => {
  it('only players who were not at the table get the result; a new level is announced', async () => {
    const ctx = setup();
    const hub = new SocialHub({ repo: ctx.repo, clock: ctx.clock });
    const recorded: MatchRecorded[] = [];
    ctx.deps.onMatchRecorded = (m) => {
      recorded.push(m);
      hub.matchRecorded(m);
    };
    const { room, owner, others } = lobbyWith(ctx, 2);
    const [away, leaver] = others as [(typeof others)[0], (typeof others)[0]];
    await ctx.repo.upsertUser({ id: away.id, displayName: away.displayName, isGuest: true });
    ctx.repo.users.get(away.id)!.xp = 90; // one match away from level 2 (100 XP)
    room.start(owner.id);
    room.disconnect(away.id);
    room.leave(leaver.id);
    playToEnd(ctx, room, [owner]);
    await room.flush();
    await new Promise((r) => setTimeout(r, 10));

    expect(recorded).toHaveLength(1);
    const m = recorded[0]!;
    expect(m.status).toBe('completed');
    expect(m.humans.map((h) => [h.userId, h.absent, h.left])).toEqual(
      expect.arrayContaining([
        [owner.id, false, false],
        [away.id, true, false],
        [leaver.id, true, true],
      ]),
    );
    const kinds = async (id: string) => (await hub.list(id)).items.map((n) => n.kind).sort();
    expect(await kinds(away.id)).toEqual(['levelUp', 'matchResult']);
    expect((await kinds(owner.id)).includes('matchResult')).toBe(false);
    const awayResult = (await hub.list(away.id)).items.find((n) => n.kind === 'matchResult') as Extract<AppNotification, { kind: 'matchResult' }>;
    expect(awayResult).toMatchObject({ matchId: m.matchId, left: false, teamScores: m.teamScores });
    expect(awayResult.xp).toBeGreaterThanOrEqual(25);
    const reached = levelFor(m.awards.find((a) => a.userId === away.id)!.after).level;
    expect(reached).toBeGreaterThan(1);
    expect((await hub.list(away.id)).items.find((n) => n.kind === 'levelUp')).toMatchObject({ level: reached });
    // D33: leaving counts as a loss with no XP
    expect((await hub.list(leaver.id)).items).toEqual([expect.objectContaining({ kind: 'matchResult', result: 'loss', left: true, xp: 0 })]);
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

describe('friends over HTTP and sockets (D34–D37)', { timeout: 30_000 }, () => {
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

  /** A new account with a username, like a player who just signed up. */
  async function signUp(n: number, username: string, guestToken?: string): Promise<{ id: string; token: string }> {
    const s = await call('POST', '/auth/session', { json: { accessToken: await supaToken(authUid(n)), ...(guestToken ? { guestToken } : {}) } });
    expect(s.status).toBe(200);
    const p = await call('PATCH', '/me', { token: s.body.token, json: { username } });
    expect(p.status).toBe(200);
    return { id: p.body.user.id, token: p.body.token };
  }

  const notes = async (token: string): Promise<AppNotification[]> => (await call('GET', '/notifications', { token })).body.items;

  async function makeFriends(a: { id: string; token: string }, b: { id: string; token: string }) {
    expect((await call('POST', '/friends/requests', { token: a.token, json: { userId: b.id } })).body).toEqual({ status: 'sent' });
    expect((await call('POST', `/friends/requests/${a.id}/accept`, { token: b.token })).body).toEqual({ status: 'friends' });
  }

  /** A connected device of an account. */
  async function live(who: { id: string; token: string }, name: string): Promise<TestClient> {
    const c = new TestClient(url, name);
    c.token = who.token;
    c.user = { id: who.id, displayName: name };
    await c.connect();
    clients.push(c);
    return c;
  }

  const statuses = (c: TestClient, userId: string): PresenceStatus[] =>
    c.log.filter((e) => e.event === 'friend:status' && (e.payload as { userId: string }).userId === userId).map((e) => (e.payload as { status: PresenceStatus }).status);
  const live_notes = (c: TestClient) => c.log.filter((e) => e.event === 'notify:new').map((e) => e.payload as AppNotification);
  const errorOf = (r: { ok: boolean; error?: { code: string } }) => (r.ok ? 'ok' : r.error!.code);

  it('friends are for accounts only; every route needs a session; notifications work for everyone', async () => {
    const guest = (await call('POST', '/auth/guest', { json: { displayName: 'Guesty' } })).body;
    expect((await call('GET', '/friends', { token: guest.token })).status).toBe(403);
    expect((await call('GET', '/friends/search?q=ab', { token: guest.token })).body.error.code).toBe('GUEST_NOT_ALLOWED');
    expect(await call('GET', '/notifications', { token: guest.token })).toEqual({ status: 200, body: { items: [], unread: 0 } });
    const anonymous: [Method, string][] = [
      ['GET', '/friends'],
      ['GET', '/friends/search?q=ab'],
      ['POST', '/friends/requests'],
      ['POST', `/friends/requests/${uid(1)}/accept`],
      ['POST', `/friends/requests/${uid(1)}/reject`],
      ['DELETE', `/friends/requests/${uid(1)}`],
      ['DELETE', `/friends/${uid(1)}`],
      ['GET', '/notifications'],
      ['POST', '/notifications/read'],
    ];
    for (const [m, p] of anonymous) expect((await call(m, p)).status, `${m} ${p}`).toBe(401);
  });

  it('a new account is welcomed (and told when the guest’s progress came along); opening the list marks it read', async () => {
    const a = await signUp(100, 'welcomed_1');
    expect(await notes(a.token)).toEqual([expect.objectContaining({ kind: 'welcome', keptGuest: false, read: false })]);
    expect((await call('POST', '/notifications/read', { token: a.token })).status).toBe(204);
    expect((await call('GET', '/notifications', { token: a.token })).body.unread).toBe(0);
    const guest = (await call('POST', '/auth/guest', { json: { displayName: 'Was a guest' } })).body;
    const b = await signUp(101, 'welcomed_2', guest.token);
    expect(b.id).toBe(guest.user.id);
    expect(await notes(b.token)).toEqual([expect.objectContaining({ kind: 'welcome', keptGuest: true })]);
  });

  it('search finds accounts by the start of their name (look-alikes too) with public fields only', async () => {
    const me = await signUp(110, 'seeker');
    await signUp(111, 'رامي_400');
    const k = await signUp(112, 'Karim_Find');
    const res = (await call('GET', `/friends/search?q=${encodeURIComponent('رامى')}`, { token: me.token })).body as PlayerSearchResult[];
    expect(res.map((x) => x.user.username)).toEqual(['رامي_400']);
    expect(Object.keys(res[0]!.user).sort()).toEqual(['avatar', 'displayName', 'id', 'isGuest', 'level', 'username', 'xp']);
    expect(res[0]!.relation).toBe('none');
    expect((await call('GET', '/friends/search?q=k', { token: me.token })).body).toEqual([]);
    expect((await call('GET', '/friends/search?q=KARIM_f', { token: me.token })).body.map((x: PlayerSearchResult) => x.user.id)).toEqual([k.id]);
    expect((await call('GET', '/friends/search?q=seek', { token: me.token })).body).toEqual([]);
  });

  it('request → accept: both are friends, the request notification goes, the sender hears back', async () => {
    const a = await signUp(120, 'asker');
    const b = await signUp(121, 'answerer');
    expect((await call('POST', '/friends/requests', { token: a.token, json: { userId: b.id } })).body).toEqual({ status: 'sent' });
    expect((await call('POST', '/friends/requests', { token: a.token, json: { userId: b.id } })).body).toEqual({ status: 'sent' });
    expect((await notes(b.token)).filter((n) => n.kind === 'friendRequest')).toEqual([expect.objectContaining({ from: expect.objectContaining({ id: a.id, username: 'asker' }) })]);
    expect(((await call('GET', '/friends', { token: b.token })).body as FriendsOverview).incoming.map((r) => r.user.id)).toEqual([a.id]);
    expect(((await call('GET', '/friends', { token: a.token })).body as FriendsOverview).outgoing.map((r) => r.user.id)).toEqual([b.id]);
    expect((await call('GET', '/friends/search?q=ask', { token: b.token })).body[0].relation).toBe('incoming');
    expect((await call('GET', '/friends/search?q=answ', { token: a.token })).body[0].relation).toBe('outgoing');

    expect((await call('POST', `/friends/requests/${a.id}/accept`, { token: b.token })).body).toEqual({ status: 'friends' });
    expect((await notes(b.token)).some((n) => n.kind === 'friendRequest')).toBe(false);
    expect((await notes(a.token))[0]).toMatchObject({ kind: 'friendAccepted', by: { id: b.id } });
    const af = (await call('GET', '/friends', { token: a.token })).body as FriendsOverview;
    expect(af.friends.map((f) => [f.user.id, f.status])).toEqual([[b.id, 'offline']]);
    expect(af.outgoing).toEqual([]);
    expect((await call('GET', '/friends/search?q=answ', { token: a.token })).body[0].relation).toBe('friend');
    // a second device accepting again is fine; accepting a request that does not exist is not
    expect((await call('POST', `/friends/requests/${a.id}/accept`, { token: b.token })).status).toBe(200);
    const c = await signUp(122, 'stranger');
    expect((await call('POST', `/friends/requests/${c.id}/accept`, { token: b.token })).body.error.code).toBe('NO_SUCH_REQUEST');
  });

  it('both ask: friends at once; reject and remove tell nobody; cancel takes the notification back', async () => {
    const a = await signUp(130, 'mutual_a');
    const b = await signUp(131, 'mutual_b');
    await call('POST', '/friends/requests', { token: b.token, json: { userId: a.id } });
    expect((await call('POST', '/friends/requests', { token: a.token, json: { userId: b.id } })).body).toEqual({ status: 'friends' });
    expect((await notes(a.token)).some((n) => n.kind === 'friendRequest')).toBe(false);
    expect((await notes(b.token)).find((n) => n.kind === 'friendAccepted')).toMatchObject({ by: { id: a.id } });

    const bBefore = await notes(b.token);
    expect((await call('DELETE', `/friends/${b.id}`, { token: a.token })).status).toBe(204);
    expect((await call('GET', '/friends', { token: b.token })).body.friends).toEqual([]);
    expect(await notes(b.token)).toEqual(bBefore);

    const c = await signUp(132, 'rejected_c');
    await call('POST', '/friends/requests', { token: c.token, json: { userId: a.id } });
    const cBefore = await notes(c.token);
    expect((await call('POST', `/friends/requests/${c.id}/reject`, { token: a.token })).status).toBe(204);
    expect((await notes(a.token)).some((n) => n.kind === 'friendRequest')).toBe(false);
    expect(await notes(c.token)).toEqual(cBefore);
    expect((await call('GET', '/friends', { token: c.token })).body.outgoing).toEqual([]);

    await call('POST', '/friends/requests', { token: c.token, json: { userId: b.id } });
    expect((await notes(b.token)).some((n) => n.kind === 'friendRequest')).toBe(true);
    expect((await call('DELETE', `/friends/requests/${b.id}`, { token: c.token })).status).toBe(204);
    expect((await notes(b.token)).some((n) => n.kind === 'friendRequest')).toBe(false);
  });

  it('limits: not myself, guests or unknown players; 50 waiting requests; 200 friends; 30 requests an hour', async () => {
    const a = await signUp(140, 'limits_a');
    const guest = (await call('POST', '/auth/guest', { json: { displayName: 'Ghost' } })).body;
    const send = async (from: { token: string }, userId: string) => call('POST', '/friends/requests', { token: from.token, json: { userId } });
    expect((await send(a, a.id)).status).toBe(404);
    expect((await send(a, guest.user.id)).status).toBe(404);
    expect((await send(a, uid(999_999))).status).toBe(404);
    expect((await send(a, 'nope')).status).toBe(400);

    const others: string[] = [];
    for (let i = 0; i < 260; i++) {
      const u = await repo.createAccount({ id: uid(5000 + i), authId: authUid(5000 + i), displayName: `p${i}` });
      await repo.setUsername(u.id, `bulk_${i}`, `bulk_${i}`);
      others.push(u.id);
    }
    for (const id of others.slice(0, 50)) await repo.addRequest(a.id, id, new Date());
    expect((await send(a, others[250]!)).body.error.code).toBe('TOO_MANY_REQUESTS');

    const f = await signUp(141, 'limits_f');
    for (const id of others.slice(50, 250)) {
      await repo.addRequest(f.id, id, new Date());
      await repo.acceptRequest(f.id, id, new Date());
    }
    expect((await send(f, others[250]!)).body.error.code).toBe('FRIENDS_FULL');
    await repo.addRequest(others[251]!, f.id, new Date());
    expect((await call('POST', `/friends/requests/${others[251]}/accept`, { token: f.token })).body.error.code).toBe('FRIENDS_FULL');

    const h = await signUp(142, 'limits_h');
    for (let i = 0; i < 30; i++) expect((await send(h, others[i]!)).body).toEqual({ status: 'sent' });
    expect((await send(h, others[30]!)).body.error.code).toBe('RATE_LIMITED');
  });

  it('live: friends see each other come online, sit in a lobby, play and watch — never the room code; strangers see nothing', async () => {
    const a = await signUp(150, 'live_a');
    const b = await signUp(151, 'live_b');
    const w = await signUp(152, 'live_w');
    const s = await signUp(153, 'live_stranger');
    const B = await live(b, 'live_b');
    const S = await live(s, 'live_stranger');

    // a request arrives live, and a cancel takes it back live
    await call('POST', '/friends/requests', { token: a.token, json: { userId: b.id } });
    await B.waitFor(() => live_notes(B).some((n) => n.kind === 'friendRequest'), 5_000, 'request');
    const reqId = live_notes(B).find((n) => n.kind === 'friendRequest')!.id;
    expect(B.log.some((e) => e.event === 'friends:changed')).toBe(true);
    await call('DELETE', `/friends/requests/${b.id}`, { token: a.token });
    await B.waitFor(() => B.log.some((e) => e.event === 'notify:removed' && (e.payload as { id: string }).id === reqId), 5_000, 'removed');

    await makeFriends(a, b);
    await makeFriends(w, b);
    const A = await live(a, 'live_a');
    await B.waitFor(() => statuses(B, a.id).includes('online'), 5_000, 'online');
    const { code } = await A.ok<{ code: string }>('room:create');
    await B.waitFor(() => statuses(B, a.id).at(-1) === 'lobby', 5_000, 'lobby');
    await A.ok('room:fillBots');
    await A.ok('room:start');
    await B.waitFor(() => statuses(B, a.id).at(-1) === 'playing', 5_000, 'playing');
    expect(((await call('GET', '/friends', { token: b.token })).body as FriendsOverview).friends.find((f) => f.user.id === a.id)!.status).toBe('playing');

    // w watches a's match (the owner approves, D7) → b sees «watching»
    const W = await live(w, 'live_w');
    expect(await W.ok('spectate:request', { code })).toEqual({ status: 'pending' });
    await A.ok('spectate:decide', { userId: w.id, approve: true });
    await B.waitFor(() => statuses(B, w.id).at(-1) === 'watching', 5_000, 'watching');

    // a renames: friends' lists are stale → told to fetch again
    const changedBefore = B.log.filter((e) => e.event === 'friends:changed').length;
    await call('PATCH', '/me', { token: a.token, json: { username: 'live_a2' } });
    await B.waitFor(() => B.log.filter((e) => e.event === 'friends:changed').length > changedBefore, 5_000, 'friends:changed');

    A.disconnect();
    await B.waitFor(() => statuses(B, a.id).at(-1) === 'offline', 5_000, 'offline');
    expect(JSON.stringify(B.log.filter((e) => e.event === 'friend:status'))).not.toContain(code);
    expect(JSON.stringify((await call('GET', '/friends', { token: b.token })).body)).not.toContain(code);
    expect(S.log.filter((e) => e.event === 'friend:status')).toEqual([]);
  });

  it('invitations: friends only, to play from a lobby and to watch a match, once a minute per friend per room', async () => {
    const a = await signUp(160, 'host_inv');
    const b = await signUp(161, 'friend_inv');
    const c = await signUp(162, 'watcher_inv');
    const s = await signUp(163, 'not_friend_inv');
    await makeFriends(a, b);
    await makeFriends(a, c);
    const A = await live(a, 'host_inv');
    const B = await live(b, 'friend_inv');
    const C = await live(c, 'watcher_inv');

    expect(errorOf(await A.emit('room:invite', { userId: b.id }))).toBe('NOT_IN_ROOM');
    const { code } = await A.ok<{ code: string }>('room:create');
    expect(await A.ok('room:invite', { userId: b.id })).toEqual({ kind: 'roomInvite' });
    await B.waitFor(() => live_notes(B).some((n) => n.kind === 'roomInvite'), 5_000, 'invite');
    expect(live_notes(B).find((n) => n.kind === 'roomInvite')).toMatchObject({ from: { id: a.id, username: 'host_inv' }, code });
    expect(errorOf(await A.emit('room:invite', { userId: b.id }))).toBe('RATE_LIMITED');
    expect(errorOf(await A.emit('room:invite', { userId: s.id }))).toBe('NOT_FRIENDS');
    expect(errorOf(await A.emit('room:invite', { userId: a.id }))).toBe('BAD_REQUEST');
    expect(errorOf(await A.emit('room:invite', { userId: 'not-a-uuid' }))).toBe('BAD_REQUEST');
    const guest = await TestClient.create(url, 'GuestInv');
    clients.push(guest);
    expect(errorOf(await guest.emit('room:invite', { userId: b.id }))).toBe('GUEST_NOT_ALLOWED');

    await B.ok('room:join', { code });
    expect(errorOf(await A.emit('room:invite', { userId: b.id }))).toBe('ALREADY_IN_ROOM');
    await B.ok('room:ready', { ready: true });
    await A.ok('room:fillBots');
    await A.ok('room:start');
    expect(await B.ok('room:invite', { userId: a.id }).catch((e: Error) => e.message)).toMatch(/ALREADY_IN_ROOM/);
    expect(await A.ok('room:invite', { userId: c.id })).toEqual({ kind: 'gameInvite' });
    await C.waitFor(() => live_notes(C).some((n) => n.kind === 'gameInvite' && n.code === code), 5_000, 'game invite');
    // the invitation is not a pass: the owner still approves each spectator (D7)
    expect(await C.ok('spectate:request', { code })).toEqual({ status: 'pending' });
    expect((await notes(c.token)).find((n) => n.kind === 'gameInvite')).toMatchObject({ code, from: { id: a.id } });
  });

  it('deleting an account: friends are told, and nothing about it is left in their lists', async () => {
    const a = await signUp(170, 'leaving_a');
    const b = await signUp(171, 'staying_b');
    await makeFriends(a, b);
    const B = await live(b, 'staying_b');
    const before = B.log.filter((e) => e.event === 'friends:changed').length;
    expect((await call('DELETE', '/me', { token: a.token })).status).toBe(204);
    await B.waitFor(() => B.log.filter((e) => e.event === 'friends:changed').length > before, 5_000, 'friends:changed');
    expect((await call('GET', '/friends', { token: b.token })).body.friends).toEqual([]);
    expect((await notes(b.token)).some((n) => n.kind === 'friendAccepted' || n.kind === 'friendRequest')).toBe(false);
  });
});
