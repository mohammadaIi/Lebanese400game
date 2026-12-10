/**
 * Phase 5a — accounts and profiles (D29–D33).
 */
import { exportJWK, generateKeyPair, type JWK, SignJWT, createLocalJWKSet } from 'jose';
import type { MatchResult, Seat } from '@l400/engine';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createServer, type GameServer } from '../src/app';
import { SupabaseAdmin, SupabaseVerifier } from '../src/auth/supabase';
import { loadConfig } from '../src/config';
import { DrizzleMatchRepository } from '../src/db/drizzleRepository';
import { MemoryMatchRepository, type Store } from '../src/db/repository';
import { pgliteDb } from './pgliteDb';
import { lobbyWith, playToEnd, setup } from './roomHelpers';

const SUPA = 'https://test-project.supabase.co';
const ISS = `${SUPA}/auth/v1`;
const HS_SECRET = 's'.repeat(40);
const uid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const authUid = (n: number) => `a0000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

let es: { privateKey: CryptoKey; jwk: JWK };
beforeAll(async () => {
  const { privateKey, publicKey } = await generateKeyPair('ES256', { extractable: true });
  es = { privateKey: privateKey as CryptoKey, jwk: { ...(await exportJWK(publicKey)), kid: 'k1', alg: 'ES256' } };
});

function verifier() {
  return new SupabaseVerifier({ url: SUPA, jwtSecret: HS_SECRET, jwks: createLocalJWKSet({ keys: [es.jwk] }) });
}

/** A Supabase-style access token. */
async function supaToken(
  sub: string,
  opts: { email?: string; name?: string; iss?: string; aud?: string; exp?: string; role?: string; anon?: boolean; hs?: boolean } = {},
): Promise<string> {
  const jwt = new SignJWT({
    email: opts.email ?? 'player@example.com',
    role: opts.role ?? 'authenticated',
    is_anonymous: opts.anon ?? false,
    user_metadata: opts.name ? { full_name: opts.name } : {},
  })
    .setSubject(sub)
    .setIssuer(opts.iss ?? ISS)
    .setAudience(opts.aud ?? 'authenticated')
    .setIssuedAt()
    .setExpirationTime(opts.exp ?? '1h');
  return opts.hs
    ? jwt.setProtectedHeader({ alg: 'HS256' }).sign(new TextEncoder().encode(HS_SECRET))
    : jwt.setProtectedHeader({ alg: 'ES256', kid: 'k1' }).sign(es.privateKey);
}

describe('Supabase sign-in check (D29)', () => {
  it('accepts tokens signed with the project keys (JWKS) or the legacy shared secret', async () => {
    const v = verifier();
    expect(await v.verify(await supaToken(authUid(1), { name: 'Mohammad Ali' }))).toEqual({ authId: authUid(1), email: 'player@example.com', name: 'Mohammad Ali' });
    expect((await v.verify(await supaToken(authUid(2), { hs: true }))).authId).toBe(authUid(2));
  });

  it('refuses another project, another audience, expired, anonymous and unsigned-in tokens', async () => {
    const v = verifier();
    for (const bad of [
      await supaToken(authUid(1), { iss: 'https://evil.supabase.co/auth/v1' }),
      await supaToken(authUid(1), { aud: 'anon' }),
      await supaToken(authUid(1), { exp: '-1m' }),
      await supaToken(authUid(1), { role: 'anon' }),
      await supaToken(authUid(1), { anon: true }),
      await supaToken('not-a-uuid'),
    ]) {
      await expect(v.verify(bad)).rejects.toThrow();
    }
    const noSecret = new SupabaseVerifier({ url: SUPA, jwks: createLocalJWKSet({ keys: [es.jwk] }) });
    await expect(noSecret.verify(await supaToken(authUid(1), { hs: true }))).rejects.toThrow(/SUPABASE_JWT_SECRET/);
    const off = new SupabaseVerifier({ url: null });
    expect(off.enabled).toBe(false);
    await expect(off.verify(await supaToken(authUid(1)))).rejects.toThrow();
  });
});

// ---------------------------------------------------------------------------
// The account store — the same contract for memory and Postgres
// ---------------------------------------------------------------------------

/** Store a finished match: seats 0,2 = team 0; 1,3 = team 1. */
async function finishedMatch(
  repo: Store,
  id: string,
  players: { seat: Seat; userId: string | null; name: string }[],
  opts: { status?: 'completed' | 'abandoned' | 'restarted'; result?: MatchResult | null; scores?: number[]; made?: number[]; broken?: number[]; left?: Seat[]; endedAt?: Date } = {},
): Promise<void> {
  await repo.createMatch({
    id,
    roomCode: 'ROOMAB',
    startedAt: new Date('2026-12-01T10:00:00Z'),
    players: players.map((p) => ({ seat: p.seat, userId: p.userId, isBot: p.userId === null, displayName: p.name, team: (p.seat % 2) as 0 | 1 })),
  });
  for (const s of opts.left ?? []) await repo.markPlayerLeft(id, s, new Date('2026-12-01T10:05:00Z'));
  const scores = opts.scores ?? [42, 10, 3, -4];
  await repo.finishMatch(id, {
    status: opts.status ?? 'completed',
    endedAt: opts.endedAt ?? new Date('2026-12-01T10:30:00Z'),
    result: opts.result === undefined ? ({ outcome: 'win', winningTeam: 0, by: 'threshold' } as MatchResult) : opts.result,
    finalScores: scores,
    roundsPlayed: 6,
    decisiveRounds: 0,
    players: players.map((p) => ({ seat: p.seat, finalScore: scores[p.seat] ?? 0, bidsMade: opts.made?.[p.seat] ?? 3, bidsBroken: opts.broken?.[p.seat] ?? 1, botTakeovers: 0, bestBidMade: 0, aceOfHearts: 0 })),
  });
}

const four = (a: string, b: string | null = null) => [
  { seat: 0 as Seat, userId: a, name: 'Ali' },
  { seat: 1 as Seat, userId: b, name: b ? 'Rami' : 'Karim' },
  { seat: 2 as Seat, userId: null, name: 'Maya' },
  { seat: 3 as Seat, userId: null, name: 'Nadim' },
];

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
  describe(`account store — ${label}`, () => {
    let repo: Store;
    let close: () => Promise<void>;
    beforeAll(async () => {
      ({ repo, close } = await make());
    }, 60_000);
    afterAll(async () => close());

    it('a guest who signs up keeps their matches and XP (D30); a login links only once', async () => {
      await repo.upsertUser({ id: uid(1), displayName: 'Ali', isGuest: true });
      await finishedMatch(repo, uid(901), four(uid(1)));
      const before = await repo.getUser(uid(1));
      expect(before?.xp).toBe(130); // win 100 + 3 made bids × 10
      expect(await repo.linkGuest(uid(1), authUid(1))).toBe(true);
      expect(await repo.findByAuthId(authUid(1))).toMatchObject({ id: uid(1), isGuest: false, xp: 130 });
      expect((await repo.stats(uid(1))).games).toBe(1);
      expect(await repo.linkGuest(uid(1), authUid(2))).toBe(false); // no longer a guest
      await repo.upsertUser({ id: uid(2), displayName: 'Other', isGuest: true });
      expect(await repo.linkGuest(uid(2), authUid(1))).toBe(false); // that login is taken
      const fresh = await repo.createAccount({ id: uid(3), authId: authUid(3), displayName: 'Rami' });
      expect(fresh).toMatchObject({ isGuest: false, xp: 0, username: null });
    });

    it('usernames are unique without regard to look-alikes (D31)', async () => {
      expect(await repo.setUsername(uid(1), 'محمد', 'محمد')).toBe(true);
      expect(await repo.setUsername(uid(3), 'مُحمّد', 'محمد')).toBe(false);
      expect(await repo.setUsername(uid(3), 'rami_400', 'rami_400')).toBe(true);
      expect(await repo.setUsername(uid(1), 'محمد', 'محمد')).toBe(true); // keeping your own name is fine
      expect((await repo.findByUsernameKey('محمد'))?.id).toBe(uid(1));
      expect((await repo.getUser(uid(1)))?.displayName).toBe('محمد');
    });

    it('XP: win 100 / tie 50 / loss 25 + 10 per made bid; leaving = loss with no XP; abandoned or restarted = nothing (D33)', async () => {
      const at = (h: number) => new Date(`2026-12-01T${h}:00:00Z`);
      await finishedMatch(repo, uid(902), four(uid(1), uid(3)), { result: { outcome: 'win', winningTeam: 1, by: 'threshold' } as MatchResult, made: [2, 4, 0, 0], endedAt: at(11) });
      await finishedMatch(repo, uid(903), four(uid(1), uid(3)), { result: { outcome: 'tie' } as MatchResult, made: [1, 1, 0, 0], endedAt: at(12) });
      await finishedMatch(repo, uid(904), four(uid(1), uid(3)), { left: [1], made: [0, 5, 0, 0], endedAt: at(13) });
      await finishedMatch(repo, uid(905), four(uid(1), uid(3)), { status: 'restarted', result: null });
      await finishedMatch(repo, uid(906), four(uid(1), uid(3)), { status: 'abandoned', result: null });
      // uid(1): 130 + loss 25+20 + tie 50+10 + win 100+0 = 335 ; uid(3): win 100+40 + tie 50+10 + left 0 = 200
      expect((await repo.getUser(uid(1)))?.xp).toBe(335);
      expect((await repo.getUser(uid(3)))?.xp).toBe(200);
      // D40: oldest first win, loss, tie, win → streak 1 (best 1); bids 6 made of 10 → 60 %
      expect(await repo.stats(uid(1))).toEqual({ games: 4, wins: 2, losses: 1, ties: 1, winRate: 50, bidsMade: 3 + 2 + 1 + 0, bidsBroken: 4, bidRate: 60, streak: 1, bestStreak: 1 });
      expect(await repo.stats(uid(3))).toMatchObject({ games: 3, wins: 1, losses: 1, ties: 1 }); // left 904 → loss
    });

    it('match history: newest first, result, team scores, partner and opponents', async () => {
      const h = await repo.history(uid(3), { limit: 10 });
      expect(h.map((m) => m.matchId)).toEqual([uid(904), uid(903), uid(902)]);
      const left = h[0]!;
      expect(left).toMatchObject({ result: 'loss', left: true, xp: 0, team: 1, teamScores: [45, 6] });
      expect(left.partner).toMatchObject({ displayName: 'Nadim', isBot: true, userId: null });
      expect(left.opponents.map((o) => o.displayName)).toEqual(['محمد', 'Maya']);
      expect(left.opponents[0]).toMatchObject({ username: 'محمد', isBot: false, deleted: false });
      expect(h[2]).toMatchObject({ result: 'win', xp: 140, bidsMade: 4 });
      const older = await repo.history(uid(1), { limit: 10, before: new Date('2026-12-01T10:30:00Z') });
      expect(older).toEqual([]);
    });

    it('photos are versioned; deleting an account removes everything personal', async () => {
      expect(await repo.savePhoto(uid(3), 'image/jpeg', Buffer.from([0xff, 0xd8, 0xff, 1]))).toBe(1);
      expect(await repo.savePhoto(uid(3), 'image/png', Buffer.from([0x89, 2]))).toBe(2);
      expect((await repo.getPhoto(uid(3)))?.contentType).toBe('image/png');
      await repo.setAvatar(uid(3), 'photo:2');
      await repo.deleteAccount(uid(3));
      expect(await repo.getPhoto(uid(3))).toBeNull();
      expect(await repo.findByUsernameKey('rami_400')).toBeNull();
      expect(await repo.findByAuthId(authUid(3))).toBeNull();
      const gone = await repo.getUser(uid(3));
      expect(gone).toMatchObject({ deleted: true, username: null, avatar: null, authId: null });
      const h = await repo.history(uid(1), { limit: 1 });
      expect(h[0]!.opponents[0]).toMatchObject({ displayName: 'Deleted player', deleted: true, username: null, avatar: null });
    });
  });
}

describe('XP from a real match (room + store)', () => {
  it('a player who finishes a match against bots earns XP and gets the match in their history (D32)', async () => {
    const ctx = setup();
    const { room, humans } = lobbyWith(ctx, 0);
    room.start(humans[0]!.id);
    playToEnd(ctx, room, humans);
    await room.flush();
    const s = await ctx.repo.stats(humans[0]!.id);
    expect(s.games).toBe(1);
    const xp = (await ctx.repo.getUser(humans[0]!.id))!.xp;
    expect(xp).toBeGreaterThanOrEqual(25);
    expect((await ctx.repo.history(humans[0]!.id, { limit: 5 }))[0]!.xp).toBe(xp);
  });
});

// ---------------------------------------------------------------------------
// HTTP routes
// ---------------------------------------------------------------------------

describe('account routes', () => {
  let srv: GameServer;
  let repo: MemoryMatchRepository;
  const deleted: string[] = [];
  beforeAll(async () => {
    repo = new MemoryMatchRepository();
    const fakeFetch = (async (url: string) => {
      deleted.push(String(url));
      return new Response(null, { status: 200 });
    }) as unknown as typeof fetch;
    srv = await createServer({
      config: loadConfig({ JWT_SECRET: 'j'.repeat(40) }),
      repo,
      logger: false,
      supabase: { verifier: verifier(), admin: new SupabaseAdmin(SUPA, 'service-role-key-test', fakeFetch) },
    });
  });
  afterAll(async () => srv.close());

  const call = async (method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE', url: string, opts: { token?: string; json?: unknown; body?: Buffer; type?: string } = {}) => {
    const headers: Record<string, string> = {};
    if (opts.token) headers.authorization = `Bearer ${opts.token}`;
    if (opts.type) headers['content-type'] = opts.type;
    const res = await srv.app.inject({ method, url, headers, ...(opts.json !== undefined ? { payload: opts.json as object } : opts.body ? { payload: opts.body } : {}) });
    return { status: res.statusCode, body: res.body ? (res.headers['content-type']?.toString().includes('json') ? JSON.parse(res.body) : res.rawPayload) : null, headers: res.headers };
  };

  it('signing in: the guest on this device becomes the account; the same login comes back to it', async () => {
    const guest = await call('POST', '/auth/guest', { json: { displayName: 'Ali' } });
    const guestId = guest.body.user.id;
    const first = await call('POST', '/auth/session', { json: { accessToken: await supaToken(authUid(10), { name: 'Ali Hassan' }), guestToken: guest.body.token } });
    expect(first.status).toBe(200);
    expect(first.body).toMatchObject({ needsUsername: true, user: { id: guestId, isGuest: false, email: 'player@example.com' } });
    const again = await call('POST', '/auth/session', { json: { accessToken: await supaToken(authUid(10)) } });
    expect(again.body.user.id).toBe(guestId);
    const other = await call('POST', '/auth/session', { json: { accessToken: await supaToken(authUid(11), { name: 'Rami' }), guestToken: guest.body.token } });
    expect(other.body.user.id).not.toBe(guestId); // that guest is already an account — a new account starts
    expect((await call('POST', '/auth/session', { json: { accessToken: 'x'.repeat(40) } })).status).toBe(401);
    expect((await call('POST', '/auth/session', { json: { accessToken: await supaToken(authUid(12), { iss: 'https://evil.co/auth/v1' }) } })).status).toBe(401);
  });

  it('choosing a username: accounts only, valid, unique; preset avatars for everyone', async () => {
    const s = await call('POST', '/auth/session', { json: { accessToken: await supaToken(authUid(20)) } });
    let token: string = s.body.token;
    const r1 = await call('PATCH', '/me', { token, json: { username: 'أبو_علي' } });
    expect(r1.status).toBe(200);
    expect(r1.body.user).toMatchObject({ username: 'أبو_علي', displayName: 'أبو_علي', level: 1 });
    token = r1.body.token;
    expect((await srv.tokens.verify(token)).displayName).toBe('أبو_علي'); // rooms now show the username

    const s2 = await call('POST', '/auth/session', { json: { accessToken: await supaToken(authUid(21)) } });
    expect((await call('PATCH', '/me', { token: s2.body.token, json: { username: 'ابو_علي' } })).body.error.code).toBe('USERNAME_TAKEN');
    expect((await call('PATCH', '/me', { token: s2.body.token, json: { username: 'a b' } })).body.error.code).toBe('USERNAME_INVALID');
    expect((await call('PATCH', '/me', { token: s2.body.token, json: { username: 'admin' } })).status).toBe(400);
    expect((await call('PATCH', '/me', { token: s2.body.token, json: { xp: 99999 } })).status).toBe(400);

    const guest = await call('POST', '/auth/guest', { json: { displayName: 'Lina' } });
    expect((await call('PATCH', '/me', { token: guest.body.token, json: { username: 'lina' } })).body.error.code).toBe('GUEST_NOT_ALLOWED');
    const av = await call('PATCH', '/me', { token: guest.body.token, json: { avatar: 'preset:cat' } });
    expect(av.body.user.avatar).toBe('preset:cat');
    expect((await srv.tokens.verify(av.body.token)).avatar).toBe('preset:cat');
    expect((await call('PATCH', '/me', { token: guest.body.token, json: { avatar: 'preset:mickey' } })).status).toBe(400);
  });

  it('photos: accounts only, real images only, size-limited, served safely', async () => {
    const s = await call('POST', '/auth/session', { json: { accessToken: await supaToken(authUid(30)) } });
    const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(2000, 7)]);
    const up = await call('PUT', '/me/photo', { token: s.body.token, body: jpeg, type: 'image/jpeg' });
    expect(up.status).toBe(200);
    expect(up.body.user.avatar).toBe('photo:1');
    const id = up.body.user.id;
    const got = await call('GET', `/photos/${id}?v=1`);
    expect(got.status).toBe(200);
    expect(got.headers['content-type']).toBe('image/jpeg');
    expect(got.headers['x-content-type-options']).toBe('nosniff');
    expect(String(got.headers['content-security-policy'])).toContain('sandbox');
    expect(Buffer.compare(got.body as Buffer, jpeg)).toBe(0);

    expect((await call('PUT', '/me/photo', { token: s.body.token, body: Buffer.from('<svg onload=alert(1)>'), type: 'image/png' })).body.error.code).toBe('PHOTO_INVALID');
    expect((await call('PUT', '/me/photo', { token: s.body.token, body: jpeg, type: 'image/png' })).body.error.code).toBe('PHOTO_INVALID'); // bytes say JPEG
    const big = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(210 * 1024, 1)]);
    expect((await call('PUT', '/me/photo', { token: s.body.token, body: big, type: 'image/jpeg' })).body.error.code).toBe('PHOTO_INVALID');
    const guest = await call('POST', '/auth/guest', { json: { displayName: 'Lina' } });
    expect((await call('PUT', '/me/photo', { token: guest.body.token, body: jpeg, type: 'image/jpeg' })).status).toBe(403);
    expect((await call('GET', '/photos/not-a-uuid')).status).toBe(404);
  });

  it('public profiles show nothing private; history pages; unknown players 404', async () => {
    const s = await call('POST', '/auth/session', { json: { accessToken: await supaToken(authUid(40), { email: 'secret@example.com' }) } });
    const named = await call('PATCH', '/me', { token: s.body.token, json: { username: 'Nadia' } });
    await finishedMatch(repo, uid(940), four(named.body.user.id));
    const p = await call('GET', `/users/${encodeURIComponent('NADIA')}`);
    expect(p.status).toBe(200);
    expect(p.body.user).toMatchObject({ username: 'Nadia', level: 2, xp: 130 });
    expect(p.body.stats).toMatchObject({ games: 1, wins: 1, winRate: 100 });
    expect(p.body.recent).toHaveLength(1);
    const text = JSON.stringify(p.body);
    expect(text).not.toContain('secret@example.com');
    expect(text).not.toContain(authUid(40));
    expect(text).not.toContain('email');
    expect((await call('GET', '/users/Nadia/matches?limit=5')).body).toHaveLength(1);
    expect((await call('GET', '/users/nobody_here')).status).toBe(404);
    const mine = await call('GET', '/me/profile', { token: named.body.token });
    expect(mine.body.stats.games).toBe(1);
  });

  it('every /me route needs a valid session', async () => {
    expect((await call('GET', '/me')).status).toBe(401);
    expect((await call('GET', '/me', { token: 'nope' })).status).toBe(401);
    const forged = await new SignJWT({ name: 'x', guest: false }).setProtectedHeader({ alg: 'HS256' }).setSubject(uid(1)).setIssuer('lebanese400').setExpirationTime('1h').sign(new TextEncoder().encode('k'.repeat(40)));
    expect((await call('PATCH', '/me', { token: forged, json: { avatar: 'preset:sun' } })).status).toBe(401);
    expect((await call('DELETE', '/me')).status).toBe(401);
  });

  it('deleting an account removes the profile and the Supabase login', async () => {
    const s = await call('POST', '/auth/session', { json: { accessToken: await supaToken(authUid(50)) } });
    const named = await call('PATCH', '/me', { token: s.body.token, json: { username: 'temp_user' } });
    expect((await call('DELETE', '/me', { token: named.body.token })).status).toBe(204);
    expect(deleted.some((u) => u.endsWith(`/auth/v1/admin/users/${authUid(50)}`))).toBe(true);
    expect((await call('GET', '/users/temp_user')).status).toBe(404);
    expect((await call('GET', '/me', { token: named.body.token })).status).toBe(401);
    const again = await call('POST', '/auth/session', { json: { accessToken: await supaToken(authUid(50)) } });
    expect(again.body.needsUsername).toBe(true); // a fresh account if they ever come back
  });

  it('accounts stay off until the Supabase project is configured', async () => {
    const off = await createServer({ config: loadConfig({ JWT_SECRET: 'j'.repeat(40) }), repo: new MemoryMatchRepository(), logger: false });
    const res = await off.app.inject({ method: 'POST', url: '/auth/session', payload: { accessToken: await supaToken(authUid(60)) } });
    expect(res.statusCode).toBe(503);
    expect(JSON.parse(res.body).error.code).toBe('ACCOUNTS_DISABLED');
    await off.close();
  });
});
