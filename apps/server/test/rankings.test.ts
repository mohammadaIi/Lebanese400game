/**
 * Phase 5c — rankings (D38), achievements (D39), win streaks (D40).
 */
import { SignJWT } from 'jose';
import type { MatchResult, RoundResult, Seat } from '@l400/engine';
import { type AppNotification, defaultAccountSettings, type Leaderboard, type NotificationBody, type PublicProfile, type RankedTotals, usernameKey } from '@l400/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AchievementService } from '../src/achievements/AchievementService';
import { bestBidMade, seatFeats } from '../src/achievements/feats';
import { createServer, type GameServer } from '../src/app';
import { SupabaseVerifier } from '../src/auth/supabase';
import { loadConfig } from '../src/config';
import { DrizzleMatchRepository } from '../src/db/drizzleRepository';
import { type AccountRecord, MemoryMatchRepository, type Store } from '../src/db/repository';
import { RankingService } from '../src/rankings/RankingService';
import { ManualClock } from '../src/rooms/clock';
import type { MatchRecorded } from '../src/rooms/Room';
import { SocialHub } from '../src/social/SocialHub';
import { pgliteDb } from './pgliteDb';
import { lobbyWith, playToEnd, setup } from './roomHelpers';

const pad = (n: number) => String(n).padStart(12, '0');
const uid = (n: number) => `00000000-0000-4000-8000-${pad(n)}`;
const authUid = (n: number) => `a0000000-0000-4000-8000-${pad(n)}`;
const matchId = (n: number) => `f0000000-0000-4000-8000-${pad(n)}`;
const WIN = (team: 0 | 1, by: 'threshold' | 'decisive' = 'threshold') => ({ outcome: 'win', winningTeam: team, by }) as MatchResult;
const day = (d: number, h: number) => new Date(`2026-12-${String(d).padStart(2, '0')}T${String(h).padStart(2, '0')}:00:00Z`);

/** A finished match: `seats[s]` is a user id, or null for a bot. Seats 0 + 2 are team 0. */
async function finished(
  repo: Store,
  id: string,
  seats: (string | null)[],
  opts: { result?: MatchResult | null; status?: 'completed' | 'abandoned' | 'restarted'; left?: Seat[]; endedAt: Date; best?: number[]; ace?: number[] },
): Promise<void> {
  await repo.createMatch({
    id,
    roomCode: 'ROOMAB',
    startedAt: new Date(opts.endedAt.getTime() - 30 * 60_000),
    players: seats.map((u, s) => ({ seat: s as Seat, userId: u, isBot: u === null, displayName: u ? `P${s}` : 'Bot', team: (s % 2) as 0 | 1 })),
  });
  for (const s of opts.left ?? []) await repo.markPlayerLeft(id, s, new Date(opts.endedAt.getTime() - 60_000));
  await repo.finishMatch(id, {
    status: opts.status ?? 'completed',
    endedAt: opts.endedAt,
    result: opts.result === undefined ? WIN(0) : opts.result,
    finalScores: [41, 10, 5, 2],
    roundsPlayed: 5,
    decisiveRounds: 0,
    players: seats.map((_, s) => ({
      seat: s as Seat,
      finalScore: 0,
      bidsMade: 2,
      bidsBroken: 1,
      botTakeovers: 0,
      bestBidMade: opts.best?.[s] ?? 0,
      aceOfHearts: opts.ace?.[s] ?? 0,
    })),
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
  describe(`rankings and badges store — ${label}`, () => {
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

    const A = uid(1);
    const B = uid(2);
    const G = uid(3); // a guest
    const N = uid(4); // an account still choosing a username
    const D = uid(5); // an account deleted later

    it('ranked wins: only matches with another human (D32), listed accounts only (D38), within the period', async () => {
      await account(1, 'ali');
      await account(2, 'rami');
      await repo.upsertUser({ id: G, displayName: 'Guest', isGuest: true });
      await account(4, null);
      await account(5, 'dana');
      // 1 Dec: A beats B
      await finished(repo, matchId(1), [A, B, null, null], { endedAt: day(1, 10), best: [7, 0, 0, 0], ace: [2, 1, 0, 0] });
      // 1 Dec: A wins against bots only — not ranked
      await finished(repo, matchId(2), [A, null, null, null], { endedAt: day(1, 11), best: [9, 0, 0, 0], ace: [1, 0, 0, 0] });
      // 8 Dec: the guest beats A (a guest is a human, but never listed)
      await finished(repo, matchId(3), [A, G, null, null], { result: WIN(1), endedAt: day(8, 10) });
      // 8 Dec: B beats D
      await finished(repo, matchId(4), [B, D, null, null], { endedAt: day(8, 11) });
      // 8 Dec: N (no username yet) beats A
      await finished(repo, matchId(5), [N, A, null, null], { endedAt: day(8, 12) });
      // 8 Dec: an abandoned match counts for nobody
      await finished(repo, matchId(6), [B, A, null, null], { status: 'abandoned', result: null, endedAt: day(8, 13) });
      // 8 Dec: A and B are partners and win, but A left — a loss for A (D33)
      await finished(repo, matchId(7), [A, null, B, null], { left: [0], endedAt: day(8, 14), best: [11, 0, 0, 0], ace: [3, 0, 0, 0] });

      const byUser = (rows: RankedTotals[]) => Object.fromEntries(rows.map((r) => [r.username, [r.wins, r.games]]));
      // dana lost her only match: no win, not listed; the guest and the account with no username never are
      expect(byUser(await repo.rankedTotals(null))).toEqual({ ali: [1, 4], rami: [2, 3] });
      // the week of 7 Dec: A lost everything (not listed), B won twice
      expect(byUser(await repo.rankedTotals(new Date('2026-12-06T22:00:00Z')))).toEqual({ rami: [2, 2] });
      await repo.deleteAccount(B);
      expect(byUser(await repo.rankedTotals(null))).toEqual({ ali: [1, 4] });
    });

    it('badge totals count only matches finished at the table; the best streak sees a match left as a loss (D39, D40)', async () => {
      // A, oldest first: win (1), win (2), loss (3), loss (5), left (7 — would have been a win)
      expect(await repo.achievementFacts(A)).toEqual({ games: 4, wins: 2, bestStreak: 2, bestBidMade: 9, aceOfHearts: 3 });
      expect(await repo.stats(A)).toMatchObject({ games: 5, wins: 2, losses: 3, ties: 0, streak: 0, bestStreak: 2, bidRate: 67 });
      expect(await repo.achievementFacts(uid(99))).toEqual({ games: 0, wins: 0, bestStreak: 0, bestBidMade: 0, aceOfHearts: 0 });
    });

    it('a badge is stored once, with its match and date; deleting the account removes them', async () => {
      const at = day(9, 9);
      expect(await repo.unlockAchievements(A, ['played-1', 'wins-1', 'wins-1'], matchId(1), at)).toEqual(['played-1', 'wins-1']);
      expect(await repo.unlockAchievements(A, ['wins-1', 'streak-1'], matchId(2), day(9, 10))).toEqual(['streak-1']);
      expect(await repo.unlockAchievements(A, [], null, at)).toEqual([]);
      const mine = (await repo.achievements(A)).sort((a, b) => a.id.localeCompare(b.id));
      expect(mine).toEqual([
        { id: 'played-1', at, matchId: matchId(1) },
        { id: 'streak-1', at: day(9, 10), matchId: matchId(2) },
        { id: 'wins-1', at, matchId: matchId(1) },
      ]);
      await repo.deleteAccount(A);
      expect(await repo.achievements(A)).toEqual([]);
    });
  });
}

// ---------------------------------------------------------------------------
// One match's feats (pure)
// ---------------------------------------------------------------------------

describe('feats of a match (D39)', () => {
  const round = (n: number, bids: number[], broken: boolean[], scoresAfter: number[]): RoundResult => ({
    number: n,
    decisive: false,
    dealer: 0,
    bids,
    tricksWon: [3, 3, 3, 4],
    roundScores: [0, 0, 0, 0],
    broken,
    teamRoundScores: [0, 0],
    scoresAfter,
  });
  const history = [
    round(1, [4, 7, 2, 3], [false, false, false, true], [4, 7, 2, -3]),
    // team 1 leads team 0 by 16 at the end of round 2
    round(2, [3, 9, 2, 8], [false, false, true, false], [7, 16, 0, 7]),
    round(3, [11, 2, 3, 2], [false, true, false, true], [29, 14, 3, 5]),
  ];

  it('best made bid: the biggest bid not broken', () => {
    expect(bestBidMade(history, 0)).toBe(11);
    expect(bestBidMade(history, 1)).toBe(9); // 2 was broken in round 3
    expect(bestBidMade(history, 3)).toBe(8);
    expect(bestBidMade([], 0)).toBe(0);
  });

  it('clean sheet, decider and comeback need a win; a full table is the whole table', () => {
    expect(seatFeats(history, WIN(0), 0, false)).toEqual({ cleanWin: true, decisiveWin: false, comeback: true, fullTable: false });
    expect(seatFeats(history, WIN(0), 2, true)).toEqual({ cleanWin: false, decisiveWin: false, comeback: true, fullTable: true });
    expect(seatFeats(history, WIN(0, 'decisive'), 0, false)).toMatchObject({ decisiveWin: true });
    // the losers get none of the winners' feats; team 1 was never behind by 15
    expect(seatFeats(history, WIN(0), 1, true)).toEqual({ cleanWin: false, decisiveWin: false, comeback: false, fullTable: true });
    expect(seatFeats(history.slice(0, 1), WIN(0), 0, false).comeback).toBe(false);
    expect(seatFeats(history, { outcome: 'tie' } as MatchResult, 0, false)).toEqual({ cleanWin: false, decisiveWin: false, comeback: false, fullTable: false });
  });
});

// ---------------------------------------------------------------------------
// Badges from real matches (room → store → service → notification)
// ---------------------------------------------------------------------------

describe('badges from a real match (D39)', () => {
  it('counts the player’s own Ace of Hearts plays and best made bid; one notification lists the new badges; leaving earns nothing', async () => {
    const ctx = setup();
    const hub = new SocialHub({ repo: ctx.repo, clock: ctx.clock });
    const badges = new AchievementService({ repo: ctx.repo, notify: (u, b) => hub.notify(u, b), clock: ctx.clock });
    const recorded: MatchRecorded[] = [];
    const checked: Promise<void>[] = [];
    ctx.deps.onMatchRecorded = (m) => {
      recorded.push(m);
      checked.push(badges.matchRecorded(m));
    };
    const { room, owner, others } = lobbyWith(ctx, 1);
    const leaver = others[0]!;
    room.start(owner.id);
    room.leave(leaver.id);
    playToEnd(ctx, room, [owner]);
    await room.flush();
    await Promise.all(checked);

    const m = recorded[0]!;
    const seat = m.humans.find((h) => h.userId === owner.id)!.seat;
    const stored = ctx.repo.matches.get(m.matchId)!;
    // every move of the owner's seat was the owner's own (no timer ran out), so every Ace of Hearts counts
    const aces = stored.events.filter((e) => e.payload.type === 'cardPlayed' && e.payload.seat === seat && e.payload.cardId === 'HA').length;
    const mine = stored.finished!.players.find((p) => p.seat === seat)!;
    expect(mine.aceOfHearts).toBe(aces);
    expect(mine.bestBidMade).toBe(bestBidMade(stored.rounds, seat));
    // the leaver's seat was played by a bot after they left: none of those plays are theirs
    const leftSeat = m.humans.find((h) => h.userId === leaver.id)!.seat;
    expect(stored.finished!.players.find((p) => p.seat === leftSeat)!.aceOfHearts).toBe(0);

    const notes = (await hub.list(owner.id)).items.filter((n): n is Extract<AppNotification, { kind: 'achievement' }> => n.kind === 'achievement');
    expect(notes).toHaveLength(1);
    expect(notes[0]!.matchId).toBe(m.matchId);
    expect(notes[0]!.ids[0]).toBe('played-1');
    const won = m.result?.outcome === 'win' && m.result.winningTeam === seat % 2;
    expect(notes[0]!.ids.includes('wins-1')).toBe(won);
    expect(notes[0]!.ids.includes('aceOfHearts-1')).toBe(aces > 0);
    expect(notes[0]!.ids).not.toContain('fullTable');
    expect((await ctx.repo.achievements(owner.id)).map((a) => a.id).sort()).toEqual([...notes[0]!.ids].sort());
    // D39: the player who left gets no badge from this match
    expect((await hub.list(leaver.id)).items.some((n) => n.kind === 'achievement')).toBe(false);
    expect(await ctx.repo.achievements(leaver.id)).toEqual([]);

    // the same match saved again announces nothing new
    await badges.matchRecorded(m);
    expect((await hub.list(owner.id)).items.filter((n) => n.kind === 'achievement')).toHaveLength(1);
  });

  it('four people: everyone gets “Full table”; partners who are friends and win get “Better together”', async () => {
    const ctx = setup();
    const sent: { userId: string; body: NotificationBody }[] = [];
    const badges = new AchievementService({ repo: ctx.repo, notify: async (userId, body) => sent.push({ userId, body }), clock: ctx.clock });
    const checked: Promise<void>[] = [];
    let rec: MatchRecorded | null = null;
    ctx.deps.onMatchRecorded = (m) => {
      rec = m;
      checked.push(badges.matchRecorded(m));
    };
    const { room, humans } = lobbyWith(ctx, 3);
    for (const h of humans) await ctx.repo.upsertUser({ id: h.id, displayName: h.displayName, isGuest: false });
    const seatOf = (id: string) => room.snapshotFor(id).seats.findIndex((s) => s.occupant.kind === 'human' && s.occupant.userId === id);
    // the owner and their partner (two seats on) are friends
    const partner = humans.find((h) => seatOf(h.id) === (seatOf(humans[0]!.id) + 2) % 4)!;
    await ctx.repo.addRequest(humans[0]!.id, partner.id, new Date());
    expect(await ctx.repo.acceptRequest(humans[0]!.id, partner.id, new Date())).toBe(true);
    room.start(humans[0]!.id);
    playToEnd(ctx, room, humans);
    await room.flush();
    await Promise.all(checked);

    const m = rec as unknown as MatchRecorded;
    const ids = (userId: string) => (sent.find((s) => s.userId === userId)?.body as Extract<NotificationBody, { kind: 'achievement' }> | undefined)?.ids ?? [];
    for (const h of humans) expect(ids(h.id)).toContain('fullTable');
    expect(sent).toHaveLength(4); // one notification each
    const ownerTeamWon = m.result?.outcome === 'win' && m.result.winningTeam === seatOf(humans[0]!.id) % 2;
    expect(ids(humans[0]!.id).includes('friendWin')).toBe(ownerTeamWon);
    expect(ids(partner.id).includes('friendWin')).toBe(ownerTeamWon);
    // the other two are not friends
    for (const h of humans.filter((x) => x !== humans[0] && x !== partner)) expect(ids(h.id)).not.toContain('friendWin');
  });

  it('abandoned and restarted matches give no badges', async () => {
    const repo = new MemoryMatchRepository();
    const sent: unknown[] = [];
    const badges = new AchievementService({ repo, notify: async (_u, b) => sent.push(b) });
    await repo.upsertUser({ id: uid(1), displayName: 'A', isGuest: false });
    const humans = [{ userId: uid(1), seat: 0 as Seat, team: 0 as const, left: false, absent: false, feats: { fullTable: true }, partnerId: null }];
    for (const status of ['abandoned', 'restarted'] as const) await badges.matchRecorded({ matchId: matchId(1), status, result: null, teamScores: [0, 0], humans, awards: [] });
    expect(sent).toEqual([]);
    expect(await repo.achievements(uid(1))).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Boards (D38)
// ---------------------------------------------------------------------------

describe('leaderboards (D38)', () => {
  /** A store that only answers what boards need. */
  function fakeRepo(totals: RankedTotals[], extra: { deleted?: string[]; friends?: Record<string, string[]> } = {}) {
    const calls = { totals: 0 };
    const repo = {
      async rankedTotals() {
        calls.totals += 1;
        return totals.map((t) => ({ ...t }));
      },
      async getUsers(ids: readonly string[]): Promise<AccountRecord[]> {
        return ids.flatMap((id) => {
          const t = totals.find((x) => x.userId === id);
          return t ? [{ id, authId: null, username: t.username, displayName: t.username, avatar: null, xp: 120, isGuest: false, deleted: extra.deleted?.includes(id) ?? false }] : [];
        });
      },
      async friendIds(id: string) {
        return extra.friends?.[id] ?? [];
      },
      async getSettings() {
        return defaultAccountSettings();
      },
    } as unknown as Store;
    return { repo, calls };
  }
  const player = (n: number, wins: number, games: number): RankedTotals => ({ userId: uid(n), username: `p${String(n).padStart(3, '0')}`, wins, games });

  it('top 100, my row pinned below; ties share a rank; public fields only', async () => {
    const totals = Array.from({ length: 105 }, (_, i) => player(i + 1, 200 - i, 300));
    totals.push(player(200, 200, 300)); // same wins and games as #1 → also #1
    const { repo } = fakeRepo(totals);
    const boards = new RankingService({ repo, clock: new ManualClock(Date.parse('2026-12-10T12:00:00Z')) });
    const b = await boards.leaderboard('all', 'all', uid(104));
    expect(b.rows).toHaveLength(100);
    expect(b.rows.slice(0, 3).map((r) => [r.user.username, r.rank])).toEqual([
      ['p001', 1],
      ['p200', 1],
      ['p002', 3],
    ]);
    expect(b.me).toMatchObject({ rank: 105, wins: 97, user: { username: 'p104' } });
    expect(b.total).toBe(106);
    expect(b.since).toBeNull();
    expect(Object.keys(b.rows[0]!.user).sort()).toEqual(['avatar', 'displayName', 'id', 'isGuest', 'level', 'username', 'xp']);
    expect((await boards.leaderboard('all', 'all', uid(999))).me).toBeNull();
    expect(await boards.ranksOf(uid(2))).toEqual({ week: 3, month: 3, all: 3 });
    expect(await boards.ranksOf(uid(999))).toEqual({ week: null, month: null, all: null });
  });

  it('the week starts on Monday in Beirut; the friends board is my friends and me, ranked again; deleted accounts are left out', async () => {
    const { repo } = fakeRepo([player(1, 9, 9), player(2, 8, 9), player(3, 7, 9), player(4, 6, 9)], { deleted: [uid(1)], friends: { [uid(4)]: [uid(2)] } });
    const boards = new RankingService({ repo, clock: new ManualClock(Date.parse('2026-12-10T12:00:00Z')) });
    const week = await boards.leaderboard('week', 'all', uid(4));
    expect(week.since).toBe('2026-12-06T22:00:00.000Z');
    expect(week.rows.map((r) => [r.user.username, r.rank])).toEqual([
      ['p002', 2],
      ['p003', 3],
      ['p004', 4],
    ]);
    const friends = await boards.leaderboard('week', 'friends', uid(4));
    expect(friends.rows.map((r) => [r.user.username, r.rank])).toEqual([
      ['p002', 1],
      ['p004', 2],
    ]);
    expect(friends.me?.rank).toBe(2);
    expect(friends.total).toBe(2);
  });

  it('a board is kept for a minute, rebuilt after a ranked match, and when a new week starts', async () => {
    const { repo, calls } = fakeRepo([player(1, 3, 4)]);
    const clock = new ManualClock(Date.parse('2026-12-13T21:59:00Z')); // Sunday 23:59 in Beirut
    const boards = new RankingService({ repo, clock });
    await boards.leaderboard('week', 'all', uid(1));
    await boards.leaderboard('week', 'all', uid(1));
    expect(calls.totals).toBe(1);
    const rec = (humans: number): MatchRecorded => ({
      matchId: matchId(1),
      status: 'completed',
      result: WIN(0),
      teamScores: [41, 3],
      humans: Array.from({ length: humans }, (_, i) => ({ userId: uid(i + 1), seat: i as Seat, team: (i % 2) as 0 | 1, left: false, absent: false, feats: {}, partnerId: null })),
      awards: [],
    });
    boards.matchRecorded(rec(1)); // against bots only: not ranked, nothing to rebuild
    await boards.leaderboard('week', 'all', uid(1));
    expect(calls.totals).toBe(1);
    clock.advance(30_000); // 23:59:30 — still fresh
    await boards.leaderboard('week', 'all', uid(1));
    expect(calls.totals).toBe(1);
    boards.matchRecorded(rec(2)); // a ranked match: rebuilt at once
    await boards.leaderboard('week', 'all', uid(1));
    expect(calls.totals).toBe(2);
    clock.advance(40_000); // Monday 00:00:10 in Beirut — only 40 s old, but a new week
    const monday = await boards.leaderboard('week', 'all', uid(1));
    expect(calls.totals).toBe(3);
    expect(monday.since).toBe('2026-12-13T22:00:00.000Z');
    clock.advance(30_000);
    await boards.leaderboard('week', 'all', uid(1));
    expect(calls.totals).toBe(3);
    clock.advance(31_000); // a minute old
    await boards.leaderboard('week', 'all', uid(1));
    expect(calls.totals).toBe(4);
  });
});

// ---------------------------------------------------------------------------
// HTTP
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

describe('leaderboard and profiles over HTTP (D38–D40)', { timeout: 30_000 }, () => {
  let srv: GameServer;
  let repo: MemoryMatchRepository;
  beforeAll(async () => {
    repo = new MemoryMatchRepository();
    srv = await createServer({
      config: loadConfig({ NODE_ENV: 'test', LOG_LEVEL: 'silent', JWT_SECRET: 'j'.repeat(40) }),
      repo,
      logger: false,
      supabase: { verifier: new SupabaseVerifier({ url: SUPA, jwtSecret: HS }), admin: null },
    });
  });
  afterAll(async () => srv.close());

  let ip = 0;
  const call = async (method: 'GET' | 'POST' | 'PATCH', path: string, opts: { token?: string; json?: unknown } = {}) => {
    ip += 1;
    const res = await srv.app.inject({
      method,
      url: path,
      remoteAddress: `10.9.${(ip >> 8) & 255}.${ip & 255}`,
      headers: opts.token ? { authorization: `Bearer ${opts.token}` } : {},
      ...(opts.json !== undefined ? { payload: opts.json as object } : {}),
    });
    return { status: res.statusCode, body: res.body ? JSON.parse(res.body) : null };
  };

  async function signUp(n: number, username: string): Promise<{ id: string; token: string }> {
    const s = await call('POST', '/auth/session', { json: { accessToken: await supaToken(authUid(n)) } });
    const p = await call('PATCH', '/me', { token: s.body.token, json: { username } });
    expect(p.status).toBe(200);
    return { id: p.body.user.id, token: p.body.token };
  }

  it('boards for any session, friends boards for accounts, my own row; profiles show badges, ranks and streaks', async () => {
    const a = await signUp(1, 'سامي');
    const b = await signUp(2, 'rami');
    const guest = await call('POST', '/auth/guest', { json: { displayName: 'Guest' } });
    // A beat B a moment ago (a ranked match: two people), and B also played the bots
    await finished(repo, matchId(1), [a.id, b.id, null, null], { endedAt: new Date(), best: [8, 0, 0, 0], ace: [1, 0, 0, 0] });
    await finished(repo, matchId(2), [b.id, null, null, null], { endedAt: new Date() });

    expect((await call('GET', '/leaderboard')).status).toBe(401);
    expect((await call('GET', '/leaderboard?period=year', { token: a.token })).status).toBe(400);
    expect((await call('GET', '/leaderboard?period=week&limit=5000', { token: a.token })).status).toBe(400);

    const mine = (await call('GET', '/leaderboard', { token: a.token })).body as Leaderboard;
    expect(mine).toMatchObject({ period: 'week', scope: 'all', total: 1, me: { rank: 1, wins: 1, games: 1, user: { username: 'سامي' } } });
    expect(mine.rows.map((r) => r.user.username)).toEqual(['سامي']);
    expect(JSON.stringify(mine)).not.toMatch(/email|authId|example\.com/);

    // B lost the ranked match (their win was against bots only): not ranked
    const theirs = (await call('GET', '/leaderboard?period=all', { token: b.token })).body as Leaderboard;
    expect(theirs.me).toBeNull();
    expect(theirs.rows).toHaveLength(1);

    // guests may look, but are never listed and have no friends board
    expect((await call('GET', '/leaderboard?period=month', { token: guest.body.token })).body).toMatchObject({ total: 1, me: null });
    expect((await call('GET', '/leaderboard?scope=friends', { token: guest.body.token })).body.error.code).toBe('GUEST_NOT_ALLOWED');

    // friends board: nobody but me until we are friends
    expect((await call('GET', '/leaderboard?scope=friends', { token: b.token })).body).toMatchObject({ rows: [], total: 0 });
    expect((await call('POST', '/friends/requests', { token: a.token, json: { userId: b.id } })).status).toBe(200);
    expect((await call('POST', `/friends/requests/${a.id}/accept`, { token: b.token })).status).toBe(200);
    expect(((await call('GET', '/leaderboard?scope=friends', { token: b.token })).body as Leaderboard).rows.map((r) => r.rank)).toEqual([1]);

    // profiles: badges reached (stored or not yet), ranks, streaks and bid rate
    const pa = (await call('GET', `/users/${encodeURIComponent('سامي')}`)).body as PublicProfile;
    expect(pa.achievements.unlocked.map((x) => x.id)).toEqual(['played-1', 'wins-1', 'bigBid-1', 'aceOfHearts-1']);
    expect(pa.achievements.progress).toEqual({ games: 1, wins: 1, bestStreak: 1, bestBidMade: 8, aceOfHearts: 1 });
    expect(pa.ranks).toEqual({ week: 1, month: 1, all: 1 });
    expect(pa.stats).toMatchObject({ streak: 1, bestStreak: 1, bidRate: 67 });
    const pb = (await call('GET', '/me/profile', { token: b.token })).body as PublicProfile;
    expect(pb.ranks).toEqual({ week: null, month: null, all: null });
    expect(pb.stats).toMatchObject({ games: 2, wins: 1, streak: 1, bestStreak: 1 });
    expect((await call('GET', '/me/profile', { token: guest.body.token })).body.ranks).toBeNull();

    // a new ranked match shows up at once (the boards are rebuilt when one is saved)
    await finished(repo, matchId(3), [b.id, a.id, null, null], { endedAt: new Date() });
    srv.rankings.matchRecorded({
      matchId: matchId(3),
      status: 'completed',
      result: WIN(0),
      teamScores: [46, 12],
      humans: [
        { userId: b.id, seat: 0, team: 0, left: false, absent: false, feats: {}, partnerId: null },
        { userId: a.id, seat: 1, team: 1, left: false, absent: false, feats: {}, partnerId: null },
      ],
      awards: [],
    });
    // one win in two ranked matches each: they share first place (listed by username)
    const after = (await call('GET', '/leaderboard', { token: b.token })).body as Leaderboard;
    expect(after.rows.map((r) => [r.user.username, r.rank, r.wins, r.games])).toEqual([
      ['rami', 1, 1, 2],
      ['سامي', 1, 1, 2],
    ]);
    expect(after.me).toMatchObject({ rank: 1, user: { username: 'rami' } });
  });
});
