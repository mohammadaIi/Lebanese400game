import { io } from 'socket.io-client';
import { afterEach, describe, expect, it } from 'vitest';
import { closeAll, FAST, startServer, TestClient } from './socketHarness';

type Started = Awaited<ReturnType<typeof startServer>>;
let srv: Started | null = null;
let clients: TestClient[] = [];

afterEach(async () => {
  await closeAll(clients);
  clients = [];
  await srv?.server.close();
  srv = null;
});

async function boot(timing = FAST, realtime?: Parameters<typeof startServer>[1]) {
  srv = await startServer(timing, realtime);
  return srv;
}

async function client(name: string): Promise<TestClient> {
  const c = await TestClient.create(srv!.url, name);
  clients.push(c);
  return c;
}

/** Owner creates a room; `n` more humans join and get ready; the rest are bots. */
async function lobby(humans: number) {
  const owner = await client('Owner');
  const { code } = await owner.ok<{ code: string }>('room:create');
  const others: TestClient[] = [];
  for (let i = 1; i < humans; i++) {
    const c = await client(`Guest${i}`);
    await c.ok('room:join', { code });
    await c.ok('room:ready', { ready: true });
    others.push(c);
  }
  if (humans < 4) await owner.ok('room:fillBots');
  return { owner, others, all: [owner, ...others], code };
}

async function playFullMatch(humans: number) {
  await boot();
  const { owner, all, code } = await lobby(humans);
  for (const c of all) c.autoPlay = true;
  await owner.ok('room:start');
  await owner.waitFor(() => owner.room?.status === 'finished', 120_000, 'match end');
  for (const c of all) {
    expect(c.leaks, `${c.name} leaks`).toEqual([]);
    expect(c.actionErrors, `${c.name} rejected actions`).toEqual([]);
    await c.waitFor(() => c.game?.view.phase === 'matchEnd', 5_000, 'final state');
  }
  const final = owner.game!.view;
  expect(final.result).not.toBeNull();
  const room = srv!.server.manager.get(code)!;
  await room.flush();
  const rec = srv!.repo.matches.get(room.matchId!)!;
  expect(rec.finished?.status).toBe('completed');
  expect(rec.players.filter((p) => !p.isBot)).toHaveLength(humans);
  return { owner, all };
}

describe('full matches over sockets', () => {
  it('4 humans', async () => {
    await playFullMatch(4);
  }, 180_000);
  it('3 humans + 1 bot', async () => {
    await playFullMatch(3);
  }, 180_000);
  it('2 humans + 2 bots', async () => {
    await playFullMatch(2);
  }, 180_000);
  it('1 human + 3 bots', async () => {
    await playFullMatch(1);
  }, 180_000);
});

describe('security', () => {
  it('rejects connections without a valid token', async () => {
    await boot();
    for (const auth of [{}, { token: 'nope' }, { token: 'a'.repeat(3000) }]) {
      const s = io(srv!.url, { auth, transports: ['websocket'], forceNew: true, reconnection: false });
      const err = await new Promise<Error>((resolve) => s.once('connect_error', resolve));
      expect(err.message).toBe('UNAUTHENTICATED');
      s.disconnect();
    }
  });

  it('validates every message and never lets a client choose a seat', async () => {
    await boot();
    const { owner, others } = await lobby(2);
    const p2 = others[0]!;
    await owner.ok('room:start');
    await owner.waitFor(() => owner.game?.view.phase === 'dealing', 5_000, 'dealing');
    const seq = owner.game!.view.seq;

    const bad = [
      ['game:action', { seq, action: { type: 'deal', seat: 1 } }],
      ['game:action', { seq: 'x', action: { type: 'deal' } }],
      ['game:action', { action: { type: 'deal' } }],
      ['room:addBot', { seat: 9 }],
      ['room:join', { code: 'lol' }],
      ['game:action', null],
    ] as const;
    for (const [ev, payload] of bad) {
      const r = await owner.emit(ev, payload);
      expect(r.ok, `${ev} ${JSON.stringify(payload)}`).toBe(false);
      if (!r.ok) expect(r.error.code).toBe('BAD_REQUEST');
    }
    // p2 tries to deal for the owner
    const notDealer = await p2.emit('game:action', { seq, action: { type: 'deal' } });
    expect(!notDealer.ok && notDealer.error.code).toBe('NOT_DEALER');
    await owner.ok('game:action', { seq, action: { type: 'deal' } });
    // replaying the same action (old seq) is rejected
    const replay = await owner.emit('game:action', { seq, action: { type: 'deal' } });
    expect(!replay.ok && replay.error.code).toBe('STALE_SEQ');
    // out of turn: seat 1 (p2) bids first, not the owner
    await owner.waitFor(() => owner.game?.view.phase === 'bidding', 5_000, 'bidding');
    const outOfTurn = await owner.emit('game:action', { seq: owner.game!.view.seq, action: { type: 'bid', amount: 4 } });
    expect(!outOfTurn.ok && outOfTurn.error.code).toBe('NOT_YOUR_TURN');
    expect(owner.leaks).toEqual([]);
    expect(p2.leaks).toEqual([]);
  });

  it('rate-limits floods', async () => {
    await boot(FAST, { rateLimit: { capacity: 5, perSecond: 1 } });
    const c = await client('Flooder');
    const results = await Promise.all(Array.from({ length: 12 }, () => c.emit('me:activeRoom')));
    expect(results.filter((r) => !r.ok && r.error.code === 'RATE_LIMITED').length).toBeGreaterThanOrEqual(6);
  });

  it('non-owners cannot manage the room', async () => {
    await boot();
    const { others } = await lobby(2);
    for (const [ev, payload] of [
      ['room:fillBots', {}],
      ['room:start', {}],
      ['room:lock', { locked: true }],
      ['room:kick', { seat: 0 }],
    ] as const) {
      const r = await others[0]!.emit(ev, payload);
      expect(!r.ok && r.error.code, ev).toBe('NOT_OWNER');
    }
  });
});

describe('spectators over sockets (D7)', () => {
  it('owner approves; spectator sees all four hands; cannot act', async () => {
    await boot({ ...FAST, botDelayMinMs: 200, botDelayMaxMs: 300 });
    const { owner, code } = await lobby(1);
    await owner.ok('room:start');
    await owner.ok('game:action', { seq: owner.game!.view.seq, action: { type: 'deal' } });
    const fan = await client('Fan');
    const req = await fan.ok<{ status: string }>('spectate:request', { code });
    expect(req.status).toBe('pending');
    await owner.waitFor(() => (owner.room?.pendingSpectators.length ?? 0) === 1, 5_000, 'pending request');
    expect(fan.game).toBeNull(); // nothing before approval
    await owner.ok('spectate:decide', { userId: fan.user.id, approve: true });
    // frames arrive with the spectator delay (D23); wait for the dealt hands to reach the spectator
    await fan.waitFor(() => fan.game?.view.round.hands.every((h) => h?.length === 13) ?? false, 5_000, 'spectator view');
    expect(fan.game!.view.viewer).toEqual({ kind: 'spectator' });
    expect(fan.game!.view.round.hands.every((h) => h?.length === 13)).toBe(true);
    const act = await fan.emit('game:action', { seq: fan.game!.view.seq, action: { type: 'bid', amount: 3 } });
    expect(!act.ok && act.error.code).toBe('NOT_A_PLAYER');
    expect(owner.leaks).toEqual([]);
  });

  it('spectators are delayed (D23): every move reaches them at least the delay after the players, never earlier', async () => {
    const delay = 600;
    await boot({ ...FAST, spectatorDelayMs: delay, botDelayMinMs: 150, botDelayMaxMs: 200 });
    const { owner, code } = await lobby(1);
    const playerAt = new Map<number, number>();
    const fanAt = new Map<number, number>();
    owner.socket.on('game:state', (g: { view: { seq: number } }) => {
      if (!playerAt.has(g.view.seq)) playerAt.set(g.view.seq, Date.now());
    });
    owner.autoPlay = true;
    await owner.ok('room:start');
    const fan = await client('Watcher');
    fan.socket.on('game:state', (g: { view: { seq: number } }) => {
      // never newer than what the players had `delay` ms ago
      const newestOldEnough = Math.max(-1, ...[...playerAt].filter(([, t]) => t <= Date.now() - delay + 60).map(([seq]) => seq));
      expect(g.view.seq).toBeLessThanOrEqual(newestOldEnough);
      if (!fanAt.has(g.view.seq)) fanAt.set(g.view.seq, Date.now());
    });
    await fan.ok('spectate:request', { code });
    await owner.waitFor(() => (owner.room?.pendingSpectators.length ?? 0) === 1, 5_000, 'request');
    await owner.ok('spectate:decide', { userId: fan.user.id, approve: true });
    await fan.waitFor(() => fanAt.size >= 8, 20_000, 'delayed frames');
    for (const [seq, t] of fanAt) {
      const p = playerAt.get(seq);
      if (p !== undefined) expect(t - p).toBeGreaterThanOrEqual(delay - 60);
    }
    expect(fan.game!.view.viewer).toEqual({ kind: 'spectator' });
    expect(fan.room!.spectatorDelayMs).toBe(delay);
  });

  it('stickers (D26): live to the other players, delayed to spectators, players only', async () => {
    const delay = 500;
    await boot({ ...FAST, spectatorDelayMs: delay, botDelayMinMs: 300, botDelayMaxMs: 400 });
    const { owner, others, code } = await lobby(2);
    const guest = others[0]!;
    await owner.ok('room:start');
    const fan = await client('StickerFan');
    await fan.ok('spectate:request', { code });
    await owner.waitFor(() => (owner.room?.pendingSpectators.length ?? 0) === 1, 5_000, 'request');
    await owner.ok('spectate:decide', { userId: fan.user.id, approve: true });
    await fan.waitFor(() => fan.room?.you.role === 'spectator', 5_000, 'approved');
    const waiting = await client('StillWaiting'); // asked to watch, not approved yet
    await waiting.ok('spectate:request', { code });
    await owner.waitFor(() => (owner.room?.pendingSpectators.length ?? 0) === 1, 5_000, 'second request');

    const got = (c: TestClient) => c.log.filter((l) => l.event === 'room:sticker').map((l) => l.payload as { seat: number; stickerId: string });
    const t0 = Date.now();
    await owner.ok('game:sticker', { stickerId: 's2' });
    await guest.waitFor(() => got(guest).length === 1, 3_000, 'guest sticker');
    const guestMs = Date.now() - t0;
    expect(got(guest)[0]).toEqual({ seat: 0, stickerId: 's2' });
    expect(got(owner)[0]).toEqual({ seat: 0, stickerId: 's2' }); // the sender sees it too
    expect(got(fan)).toHaveLength(0); // not yet: spectators are delayed
    await fan.waitFor(() => got(fan).length === 1, 5_000, 'spectator sticker');
    expect(Date.now() - t0).toBeGreaterThanOrEqual(delay - 50);
    expect(guestMs).toBeLessThan(delay);
    await new Promise((r) => setTimeout(r, 100));
    expect(got(waiting)).toHaveLength(0); // someone still waiting for approval gets no stickers

    const again = await owner.emit('game:sticker', { stickerId: 's3' });
    expect(!again.ok && again.error.code).toBe('RATE_LIMITED');
    const fromFan = await fan.emit('game:sticker', { stickerId: 's1' });
    expect(!fromFan.ok && fromFan.error.code).toBe('NOT_A_PLAYER');
    const bogus = await guest.emit('game:sticker', { stickerId: 'evil' });
    expect(!bogus.ok && bogus.error.code).toBe('BAD_REQUEST');
  });

  it('restart (D28): only the owner, enforced by the server; players switch at once, spectators after the delay', async () => {
    const delay = 500;
    await boot({ ...FAST, spectatorDelayMs: delay });
    const { owner, others, code } = await lobby(2);
    const guest = others[0]!;
    await owner.ok('room:start');
    const fan = await client('RestartFan');
    await fan.ok('spectate:request', { code });
    await owner.waitFor(() => (owner.room?.pendingSpectators.length ?? 0) === 1, 5_000, 'request');
    await owner.ok('spectate:decide', { userId: fan.user.id, approve: true });
    await fan.waitFor(() => fan.room?.you.role === 'spectator', 5_000, 'approved');
    await owner.ok('game:action', { seq: owner.game!.view.seq, action: { type: 'deal' } });
    await guest.waitFor(() => guest.game?.view.phase === 'bidding', 5_000, 'bidding');
    const oldId = owner.game!.matchId;
    await fan.waitFor(() => fan.game?.matchId === oldId, 3_000, 'spectator on the old match');

    // straight to the server: nobody but the owner, whatever the client sends
    for (const c of [guest, fan]) {
      const r = await c.emit('game:restart', {});
      expect(!r.ok && r.error.code, c.name).toBe('NOT_OWNER');
    }
    const forged = await guest.emit('game:restart', { asOwner: true, userId: owner.user.id });
    expect(!forged.ok && forged.error.code).toBe('BAD_REQUEST');
    expect(owner.game!.matchId).toBe(oldId);

    const staleSeq = guest.game!.view.seq;
    const t0 = Date.now();
    await owner.ok('game:restart', {});
    for (const c of [owner, guest]) {
      await c.waitFor(() => c.game?.matchId !== oldId, 2_000, `${c.name} on the new match`);
      const g = c.game!;
      expect(g.restartedBy).toBe('Owner');
      expect(g.view.phase).toBe('dealing');
      expect(g.view.scores).toEqual([0, 0, 0, 0]);
      expect(g.view.round.number).toBe(1);
      expect(g.view.round.dealer).toBe(0);
      expect(g.view.round.bids).toEqual([null, null, null, null]);
      expect(g.view.history).toEqual([]);
    }
    expect(Date.now() - t0).toBeLessThan(delay);
    expect(fan.game!.matchId).toBe(oldId); // spectators: not yet (D23)
    expect(owner.room!.matchId).toBe(owner.game!.matchId);
    const stale = await guest.emit('game:action', { seq: staleSeq, action: { type: 'bid', amount: 3 } });
    expect(!stale.ok && stale.error.code).toBe('STALE_SEQ');

    await fan.waitFor(() => fan.game?.matchId === owner.game!.matchId, 3_000, 'spectator on the new match');
    expect(Date.now() - t0).toBeGreaterThanOrEqual(delay - 50);
    expect(fan.game!.restartedBy).toBe('Owner');
    expect(owner.leaks).toEqual([]);
    expect(guest.leaks).toEqual([]);
  });

  it('denied spectators receive nothing', async () => {
    await boot({ ...FAST, botDelayMinMs: 200, botDelayMaxMs: 300 });
    const { owner, code } = await lobby(1);
    await owner.ok('room:start');
    const fan = await client('Fan');
    await fan.ok('spectate:request', { code });
    await owner.waitFor(() => (owner.room?.pendingSpectators.length ?? 0) === 1, 5_000, 'pending request');
    await owner.ok('spectate:decide', { userId: fan.user.id, approve: false });
    await fan.waitFor(() => fan.log.some((l) => l.event === 'spectate:result'), 5_000, 'result');
    owner.autoPlay = true;
    owner.maybeAct();
    await new Promise((r) => setTimeout(r, 300));
    expect(fan.log.filter((l) => l.event === 'game:state')).toHaveLength(0);
  });
});

describe('disconnects, AFK and leaving (D6, D14)', () => {
  it('disconnected player → bot plays after the timer → reconnect → player continues', async () => {
    await boot({ ...FAST, bidMs: 400, playMs: 400, dealMs: 400 });
    const { owner, others, code } = await lobby(2);
    const p2 = others[0]!;
    owner.autoPlay = true;
    await owner.ok('room:start');
    await p2.waitFor(() => p2.game?.view.phase === 'bidding', 5_000, 'bidding');
    p2.disconnect(); // p2 (seat 1) must bid first
    await owner.waitFor(() => {
      const occ = owner.room?.seats[1]?.occupant;
      return occ?.kind === 'human' && occ.control === 'bot';
    }, 5_000, 'bot takeover');
    await owner.waitFor(() => (owner.game?.view.round.bids[1] ?? null) !== null || owner.game?.view.phase === 'playing', 5_000, 'bot bid');

    const p2b = new TestClient(srv!.url, 'Guest1-again');
    p2b.token = p2.token;
    p2b.user = p2.user;
    clients.push(p2b);
    await p2b.connect();
    await p2b.ok('room:join', { code });
    await owner.waitFor(() => {
      const occ = owner.room?.seats[1]?.occupant;
      return occ?.kind === 'human' && occ.control === 'human' && occ.connected;
    }, 5_000, 'control back');
    await p2b.waitFor(() => p2b.game !== null, 5_000, 'resync');
    expect(p2b.game!.view.round.hands.filter((h) => h !== null)).toHaveLength(1);
    p2b.autoPlay = true;
    p2b.maybeAct();
    await owner.waitFor(() => owner.room?.status === 'finished', 120_000, 'match end');
    expect(p2b.leaks).toEqual([]);
  }, 150_000);

  it('AFK player (still connected) → bot makes that one move only', async () => {
    await boot({ ...FAST, bidMs: 400, botDelayMinMs: 100, botDelayMaxMs: 100 });
    const { owner, others } = await lobby(2);
    const p2 = others[0]!;
    await owner.ok('room:start');
    await owner.ok('game:action', { seq: owner.game!.view.seq, action: { type: 'deal' } });
    await p2.waitFor(() => (p2.game?.view.round.bids[1] ?? null) !== null, 5_000, 'auto bid');
    const occ = p2.room!.seats[1]!.occupant;
    expect(occ.kind === 'human' && occ.control).toBe('human');
    expect(occ.kind === 'human' && occ.connected).toBe(true);
  });

  it('leaving on purpose is final; the bot keeps the seat', async () => {
    await boot({ ...FAST, botDelayMinMs: 50, botDelayMaxMs: 60 });
    const { owner, others, code } = await lobby(2);
    const p2 = others[0]!;
    await owner.ok('room:start');
    await p2.ok('room:leave');
    const before = p2.log.filter((l) => l.event === 'game:state').length;
    owner.autoPlay = true;
    owner.maybeAct();
    await owner.waitFor(() => (owner.game?.view.seq ?? 0) > 8, 10_000, 'progress');
    expect(p2.log.filter((l) => l.event === 'game:state').length).toBe(before); // no more player data
    const back = await p2.emit('room:join', { code });
    expect(!back.ok && back.error.code).toBe('LEFT_MATCH');
    const occ = owner.room!.seats[1]!.occupant;
    expect(occ.kind === 'human' && occ.left && occ.control).toBe('bot');
  });

  it('owner drops → ownership passes to the next connected human on the left', async () => {
    await boot({ ...FAST, ownerGraceMs: 300, botDelayMinMs: 200, botDelayMaxMs: 300 });
    const { owner, others } = await lobby(3); // seats: owner 0, g1 1, g2 2
    await owner.ok('room:start');
    owner.disconnect();
    const g1 = others[0]!;
    await g1.waitFor(() => g1.room?.ownerUserId === g1.user.id, 5_000, 'ownership');
    expect(g1.room!.you.isOwner).toBe(true);
  });

  it('owner must name a new owner before leaving', async () => {
    await boot();
    const { owner, others } = await lobby(2);
    const r = await owner.emit('room:leave');
    expect(!r.ok && r.error.code).toBe('NEW_OWNER_REQUIRED');
    await owner.ok('room:leave', { newOwnerUserId: others[0]!.user.id });
    await others[0]!.waitFor(() => others[0]!.room?.you.isOwner === true, 5_000, 'new owner');
  });

  it('me:activeRoom finds the room to return to after an app restart', async () => {
    await boot();
    const { owner, code } = await lobby(1);
    expect(await owner.ok('me:activeRoom')).toMatchObject({ code });
  });
});

describe('leak detector self-check', () => {
  it('flags hidden cards planted in a player payload', () => {
    const c = new TestClient('http://unused', 'Checker');
    const check = (g: unknown) => (c as unknown as { checkLeaks: (g: unknown) => void }).checkLeaks(g);
    // another seat's hand exposed
    check({ view: { viewer: { kind: 'player', seat: 0 }, round: { hands: [['HA'], ['CK'], null, null], completedTricks: [], currentTrick: null }, legalCards: [] }, events: [] });
    expect(c.leaks).toContain('seat 1 hand visible');
    expect(c.leaks).toContain('saw hidden card CK');
    // a stray hidden card id anywhere in the payload
    check({ view: { viewer: { kind: 'player', seat: 0 }, round: { hands: [['HA'], null, null, null], completedTricks: [], currentTrick: null }, legalCards: [], debug: { id: 'D9' } }, events: [] });
    expect(c.leaks).toContain('saw hidden card D9');
    // own cards and played cards are fine
    expect(c.leaks.some((l) => l.includes('HA'))).toBe(false);
  });
});
