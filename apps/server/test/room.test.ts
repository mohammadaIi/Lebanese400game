import { expectedActor, type Seat } from '@l400/engine';
import { describe, expect, it } from 'vitest';
import { RoomError } from '../src/rooms/errors';
import { clientMove, humanToAct, lobbyWith, playToEnd, setup, user } from './roomHelpers';

const code = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    return (e as RoomError).code;
  }
  return 'NO_ERROR';
};

const seatOcc = (room: ReturnType<typeof lobbyWith>['room'], viewer: string, seat: number) =>
  room.snapshotFor(viewer).seats[seat]!.occupant;

describe('lobby (D5)', () => {
  it('owner sits first; joiners fill seats; full and locked rooms refuse', () => {
    const ctx = setup();
    const room = ctx.manager.create(user(1));
    expect(room.inviteUrl).toBe(`https://l400.test/join/${room.code}`);
    expect(room.join(user(2)).seat).toBe(1);
    room.setLocked(user(1).id, true);
    expect(code(() => room.join(user(3)))).toBe('ROOM_LOCKED');
    room.setLocked(user(1).id, false);
    room.join(user(3));
    room.join(user(4));
    expect(code(() => room.join(user(5)))).toBe('ROOM_FULL');
    // rejoining your own seat is always allowed (reconnect)
    expect(room.join(user(2)).seat).toBe(1);
  });

  it('only the owner manages the room', () => {
    const ctx = setup();
    const room = ctx.manager.create(user(1));
    room.join(user(2));
    for (const f of [
      () => room.addBot(user(2).id, 2),
      () => room.fillBots(user(2).id),
      () => room.kick(user(2).id, 0),
      () => room.setLocked(user(2).id, true),
      () => room.swapSeats(user(2).id, 0, 1),
      () => room.start(user(2).id),
      () => room.transferOwner(user(2).id, user(2).id),
    ]) {
      expect(code(f)).toBe('NOT_OWNER');
    }
  });

  it('bots, kick (no rejoin), swap seats', () => {
    const ctx = setup();
    const room = ctx.manager.create(user(1));
    room.join(user(2));
    room.addBot(user(1).id, 2);
    expect(code(() => room.addBot(user(1).id, 2))).toBe('SEAT_OCCUPIED');
    expect(seatOcc(room as never, user(1).id, 2).kind).toBe('bot');
    room.removeBot(user(1).id, 2);
    expect(code(() => room.removeBot(user(1).id, 2))).toBe('NOT_A_BOT');
    room.kick(user(1).id, 1);
    expect(code(() => room.join(user(2)))).toBe('KICKED');
    room.join(user(3));
    room.swapSeats(user(1).id, 0, 1);
    expect(room.activeSeatOf(user(1).id)).toBe(1);
    expect(room.activeSeatOf(user(3).id)).toBe(0);
  });

  it('start needs four filled seats and every human ready; owner deals first', () => {
    const ctx = setup();
    const room = ctx.manager.create(user(1));
    room.join(user(2));
    expect(code(() => room.start(user(1).id))).toBe('SEATS_NOT_FILLED');
    room.fillBots(user(1).id);
    expect(code(() => room.start(user(1).id))).toBe('NOT_READY');
    room.setReady(user(2).id, true);
    room.swapSeats(user(1).id, 0, 2); // owner now at seat 2
    room.start(user(1).id);
    expect(room.status).toBe('playing');
    expect(expectedActor(room.match!)).toEqual({ kind: 'seat', seat: 2, action: 'deal' });
    expect(code(() => room.addBot(user(1).id, 0))).toBe('NOT_IN_LOBBY');
    expect(code(() => room.join(user(9)))).toBe('MATCH_IN_PROGRESS');
  });

  it('owner must choose a new owner to leave (D12); alone, leaving closes the lobby', () => {
    const ctx = setup();
    const room = ctx.manager.create(user(1));
    room.join(user(2));
    expect(code(() => room.leave(user(1).id))).toBe('NEW_OWNER_REQUIRED');
    expect(code(() => room.leave(user(1).id, user(7).id))).toBe('INVALID_NEW_OWNER');
    room.leave(user(1).id, user(2).id);
    expect(room.ownerUserId).toBe(user(2).id);
    room.leave(user(2).id);
    expect(room.status).toBe('closed');
  });

  it('lobby: owner drops → ownership passes left after 30 s; a later joiner can inherit it', () => {
    const ctx = setup();
    const room = ctx.manager.create(user(1));
    room.disconnect(user(1).id);
    ctx.clock.advance(30_000);
    expect(room.ownerUserId).toBe(user(1).id); // nobody else to take it yet
    room.join(user(2));
    expect(room.ownerUserId).toBe(user(2).id);
  });

  it('sweep removes idle empty lobbies and old finished rooms', () => {
    const ctx = setup();
    const room = ctx.manager.create(user(1));
    room.disconnect(user(1).id);
    ctx.clock.advance(599_000);
    expect(ctx.manager.sweep()).toBe(0);
    ctx.clock.advance(1_000);
    expect(ctx.manager.sweep()).toBe(1);
    expect(ctx.manager.get(room.code)).toBeUndefined();
  });

  it('a user can hold a seat in only one active room', () => {
    const ctx = setup();
    ctx.manager.create(user(1));
    expect(code(() => ctx.manager.create(user(1)))).toBe('ALREADY_SEATED');
  });
});

describe('match flow and timers (D13)', () => {
  it('1 human + 3 bots plays to the end and is persisted', async () => {
    const ctx = setup();
    const { room, humans } = lobbyWith(ctx, 0);
    room.start(humans[0]!.id);
    playToEnd(ctx, room, humans);
    expect(room.status).toBe('finished');
    expect(room.match!.result).not.toBeNull();
    await room.flush();
    const rec = ctx.repo.matches.get(room.matchId!)!;
    expect(rec.players).toHaveLength(4);
    expect(rec.players.filter((p) => p.isBot)).toHaveLength(3);
    expect(rec.rounds.length).toBe(room.match!.history.length);
    expect(rec.events.some((e) => e.type === 'dealt')).toBe(true);
    expect(rec.finished?.status).toBe('completed');
    expect(rec.finished?.finalScores).toEqual(room.match!.scores);
  });

  it('4 humans play a full match', () => {
    const ctx = setup();
    const { room, humans } = lobbyWith(ctx, 3);
    room.start(humans[0]!.id);
    playToEnd(ctx, room, humans);
    expect(room.status).toBe('finished');
  });

  it('timers: 10 s to deal, 40 s to bid, 30 s to play', () => {
    const ctx = setup();
    const { room, owner } = lobbyWith(ctx, 3);
    room.start(owner.id);
    let t = room.gameSnapshotFor(owner.id)!.timer!;
    expect(t.actor).toEqual({ kind: 'seat', seat: 0, action: 'deal' });
    expect(t.deadline - t.startsAt).toBe(10_000);
    clientMove(room, owner.id); // deal
    t = room.gameSnapshotFor(owner.id)!.timer!;
    expect(t.actor).toMatchObject({ action: 'bid', seat: 1 });
    expect(t.deadline - t.startsAt).toBe(40_000);
    for (const n of [2, 3, 4, 1]) clientMove(room, user(n).id);
    t = room.gameSnapshotFor(owner.id)!.timer!;
    if (room.match!.phase === 'playing') {
      expect(t.actor).toMatchObject({ action: 'play', seat: 1 });
      expect(t.deadline - t.startsAt).toBe(30_000);
    }
  });

  it('the very first snapshot after Start already carries the dealer’s timer', () => {
    const ctx = setup();
    const owner = user(1);
    const room = ctx.manager.create(owner);
    room.fillBots(owner.id);
    let first: unknown;
    ctx.deps.onChange = (r, c) => {
      if (c.type === 'game' && first === undefined) first = r.gameSnapshotFor(owner.id)?.timer ?? null;
    };
    room.start(owner.id);
    expect(first).toMatchObject({ actor: { kind: 'seat', seat: 0, action: 'deal' } });
  });

  it('rejects stale seq, out-of-turn and foreign cards', () => {
    const ctx = setup();
    const { room, owner } = lobbyWith(ctx, 1);
    room.start(owner.id);
    const seq = room.match!.seq;
    expect(code(() => room.act(user(2).id, seq, { type: 'deal' }))).toBe('NOT_DEALER');
    room.act(owner.id, seq, { type: 'deal' });
    expect(code(() => room.act(user(2).id, seq, { type: 'bid', amount: 3 }))).toBe('STALE_SEQ');
    expect(code(() => room.act(owner.id, room.match!.seq, { type: 'bid', amount: 3 }))).toBe('NOT_YOUR_TURN');
    expect(code(() => room.act(user(2).id, room.match!.seq, { type: 'bid', amount: 1 }))).toBe('INVALID_BID');
    expect(code(() => room.act(user(99).id, room.match!.seq, { type: 'bid', amount: 3 }))).toBe('NOT_A_PLAYER');
  });
});

describe('AFK, disconnect, reconnect, leave (D6, D14)', () => {
  it('AFK (connected) → bot makes that one move only', () => {
    const ctx = setup();
    const { room, owner } = lobbyWith(ctx, 1); // owner seat 0, user2 seat 1 (bids first)
    room.start(owner.id);
    clientMove(room, owner.id); // deal
    expect(expectedActor(room.match!)).toMatchObject({ seat: 1, action: 'bid' });
    ctx.clock.advance(39_999);
    expect(room.match!.round.bids[1]).toBeNull();
    ctx.clock.advance(1);
    expect(room.match!.round.bids[1]).not.toBeNull(); // bot bid for them
    const occ = seatOcc(room, owner.id, 1);
    expect(occ.kind === 'human' && occ.control).toBe('human'); // still their seat
  });

  it('timeout while disconnected → bot plays until reconnect, then the player continues', () => {
    const ctx = setup();
    const { room, owner } = lobbyWith(ctx, 1);
    const p2 = user(2);
    room.start(owner.id);
    clientMove(room, owner.id); // deal → seat 1 (p2) bids first
    room.disconnect(p2.id);
    ctx.clock.advance(40_000); // p2's bid timer runs out while disconnected
    let occ = seatOcc(room, owner.id, 1);
    expect(occ.kind === 'human' && occ.control).toBe('bot');
    expect(room.match!.round.bids[1]).not.toBeNull();

    // Drive until it's p2's turn again: the bot must act within ~2 s, not 30/40 s.
    for (let i = 0; i < 200; i++) {
      const a = expectedActor(room.match!);
      if (a.kind === 'seat' && a.seat === 0) clientMove(room, owner.id);
      else if (a.kind === 'seat' && a.seat === 1) break;
      else {
        const current = (a as { seat?: Seat }).seat;
        ctx.clock.runUntil(() => (expectedActor(room.match!) as { seat?: Seat }).seat !== current);
      }
    }
    const seqBefore = room.match!.seq;
    ctx.clock.advance(7_000); // trick/round pause + bot delay
    expect(room.match!.seq).toBeGreaterThan(seqBefore); // bot played p2's turn quickly

    room.join(p2); // reconnect
    occ = seatOcc(room, owner.id, 1);
    expect(occ.kind === 'human' && occ.control).toBe('human');
    expect(occ.kind === 'human' && occ.connected).toBe(true);
    // p2's view shows only their own hand
    const v = room.gameSnapshotFor(p2.id)!.view;
    expect(v.round.hands.filter((h) => h !== null)).toHaveLength(1);
  });

  it('reconnecting on your own turn cancels the bot and gives a fresh timer', () => {
    const ctx = setup();
    const { room, owner } = lobbyWith(ctx, 1);
    const p2 = user(2);
    room.start(owner.id);
    clientMove(room, owner.id); // deal
    room.disconnect(p2.id);
    ctx.clock.advance(40_000); // bot takes over and bids for p2
    // walk to p2's next turn (owner acts, bots by clock)
    for (let i = 0; i < 400; i++) {
      const a = expectedActor(room.match!);
      if (a.kind === 'seat' && a.seat === 1) break;
      if (a.kind === 'seat' && a.seat === 0) clientMove(room, owner.id);
      else ctx.clock.advance(100);
    }
    const seq = room.match!.seq;
    room.join(p2); // back during the bot's thinking delay
    const t = room.gameSnapshotFor(p2.id)!.timer!;
    expect(t.actor).toMatchObject({ kind: 'seat', seat: 1 });
    expect(t.deadline - ctx.clock.now()).toBeGreaterThanOrEqual(30_000);
    ctx.clock.advance(5_000);
    expect(room.match!.seq).toBe(seq); // the bot did NOT play
    clientMove(room, p2.id);
    expect(room.match!.seq).toBe(seq + 1);
  });

  it('leaving on purpose is final; the bot keeps the seat (D6)', () => {
    const ctx = setup();
    const { room, owner } = lobbyWith(ctx, 1);
    const p2 = user(2);
    room.start(owner.id);
    room.leave(p2.id);
    const occ = seatOcc(room, owner.id, 1);
    expect(occ.kind === 'human' && occ.left).toBe(true);
    expect(occ.kind === 'human' && occ.control).toBe('bot');
    expect(code(() => room.join(p2))).toBe('LEFT_MATCH');
    expect(room.gameSnapshotFor(p2.id)).toBeNull();
    expect(room.requestSpectate(p2)).toBe('pending'); // may still ask to watch
    playToEnd(ctx, room, [owner]);
    expect(room.status).toBe('finished');
  });

  it('no human connected → paused; abandoned after 10 minutes', async () => {
    const ctx = setup();
    const { room, owner } = lobbyWith(ctx, 0);
    room.start(owner.id);
    room.disconnect(owner.id);
    expect(room.paused).toBe(true);
    const seq = room.match!.seq;
    ctx.clock.advance(599_000);
    expect(room.match!.seq).toBe(seq); // nothing happens while paused
    room.join(owner); // back in time → resumes
    expect(room.paused).toBe(false);
    room.disconnect(owner.id);
    ctx.clock.advance(600_000);
    expect(room.status).toBe('abandoned');
    await room.flush();
    expect(ctx.repo.matches.get(room.matchId!)!.finished?.status).toBe('abandoned');
  });
});

describe('ownership (D12) and tie decision (D15)', () => {
  it('owner drops → after 30 s the next connected human on the left becomes owner', () => {
    const ctx = setup();
    const { room, owner } = lobbyWith(ctx, 2); // owner 0, user2 seat 1, user3 seat 2
    room.start(owner.id);
    room.disconnect(owner.id);
    ctx.clock.advance(29_999);
    expect(room.ownerUserId).toBe(owner.id);
    ctx.clock.advance(1);
    expect(room.ownerUserId).toBe(user(2).id); // seat 1 is on the owner's left
    room.join(owner); // ownership does not come back automatically
    expect(room.ownerUserId).toBe(user(2).id);
  });

  it('skips disconnected humans when passing ownership', () => {
    const ctx = setup();
    const { room, owner } = lobbyWith(ctx, 2);
    room.start(owner.id);
    room.disconnect(user(2).id);
    room.disconnect(owner.id);
    ctx.clock.advance(30_000);
    expect(room.ownerUserId).toBe(user(3).id);
  });

  it('owner leaving mid-match must name a new owner; alone → abandoned', () => {
    const ctx = setup();
    const { room, owner } = lobbyWith(ctx, 1);
    room.start(owner.id);
    expect(code(() => room.leave(owner.id))).toBe('NEW_OWNER_REQUIRED');
    room.leave(owner.id, user(2).id);
    expect(room.ownerUserId).toBe(user(2).id);

    const ctx2 = setup();
    const solo = lobbyWith(ctx2, 0);
    solo.room.start(solo.owner.id);
    solo.room.leave(solo.owner.id);
    expect(solo.room.status).toBe('abandoned');
  });

  function reachTie() {
    const ctx = setup();
    const { room, owner, humans } = lobbyWith(ctx, 1);
    room.start(owner.id);
    room.match!.scores = [100, 100, 100, 100]; // test-only: any round result now qualifies both teams
    for (let i = 0; i < 5000 && room.match!.phase !== 'awaitingTieDecision'; i++) {
      const a = expectedActor(room.match!);
      if (a.kind === 'seat' && (a.seat === 0 || a.seat === 1)) clientMove(room, humans[a.seat]!.id);
      else ctx.clock.advance(250);
    }
    expect(room.match!.phase).toBe('awaitingTieDecision');
    return { ctx, room, owner };
  }

  it('only the owner decides; no answer in 60 s → decisive round', () => {
    const { ctx, room } = reachTie();
    expect(code(() => room.act(user(2).id, room.match!.seq, { type: 'decideTie', decision: 'tie' }))).toBe('NOT_OWNER');
    const t = room.gameSnapshotFor(user(2).id)!.timer!;
    expect(t.actor).toEqual({ kind: 'owner', action: 'decideTie' });
    expect(t.deadline - t.startsAt).toBe(60_000);
    ctx.clock.advance(5_000 + 59_999);
    expect(room.match!.phase).toBe('awaitingTieDecision');
    ctx.clock.advance(1);
    expect(room.match!.round.decisive).toBe(true);
    expect(room.match!.phase).toBe('dealing');
  });

  it('owner can end the match as a tie', () => {
    const { room, owner } = reachTie();
    room.act(owner.id, room.match!.seq, { type: 'decideTie', decision: 'tie' });
    expect(room.status).toBe('finished');
    expect(room.match!.result).toEqual({ outcome: 'tie' });
  });
});

describe('spectators (D7)', () => {
  it('owner approval required; spectators see all hands but cannot act', () => {
    const ctx = setup();
    const { room, owner } = lobbyWith(ctx, 1);
    const fan = user(50);
    expect(code(() => room.requestSpectate(fan))).toBe('NOT_PLAYING');
    room.start(owner.id);
    clientMove(room, owner.id); // deal
    expect(code(() => room.requestSpectate(user(2)))).toBe('ALREADY_SEATED');
    expect(room.requestSpectate(fan)).toBe('pending');
    expect(room.gameSnapshotFor(fan.id)).toBeNull(); // nothing before approval
    expect(room.snapshotFor(owner.id).pendingSpectators.map((p) => p.userId)).toEqual([fan.id]);
    expect(room.snapshotFor(user(2).id).pendingSpectators).toEqual([]); // only the owner sees requests
    expect(code(() => room.decideSpectator(user(2).id, fan.id, true))).toBe('NOT_OWNER');
    room.decideSpectator(owner.id, fan.id, true);
    expect(room.gameSnapshotFor(fan.id)).toBeNull(); // D23: nothing until 30 s have passed
    ctx.clock.advance(30_000);
    const spec = room.gameSnapshotFor(fan.id)!.view;
    expect(spec.round.hands.every((h) => h?.length === 13)).toBe(true);
    const player = room.gameSnapshotFor(user(2).id)!.view;
    expect(player.round.hands.filter((h) => h !== null)).toHaveLength(1);
    expect(code(() => room.act(fan.id, room.match!.seq, { type: 'bid', amount: 3 }))).toBe('NOT_A_PLAYER');
  });

  it('requests expire after 60 s', () => {
    const ctx = setup();
    const { room, owner } = lobbyWith(ctx, 0);
    room.start(owner.id);
    room.requestSpectate(user(60));
    ctx.clock.advance(60_000);
    expect(room.roleOf(user(60).id).role).toBe('none');
    expect(ctx.changes.some((c) => c.change.type === 'spectateResult' && !c.change.approved)).toBe(true);
  });
});

describe('spectator delay (D23 — 30 s behind)', () => {
  /** Owner + 1 human + 2 bots, started; records when each live move and each spectator frame happened. */
  function watched() {
    const ctx = setup();
    const { room, owner, humans } = lobbyWith(ctx, 1);
    const live: { seq: number; at: number; deadline: number | null }[] = [];
    const frames: { seq: number; at: number; deadline: number | null; events: number }[] = [];
    ctx.deps.onChange = (r, c) => {
      if (c.type === 'game') {
        const t = r.gameSnapshotFor(owner.id)!.timer;
        live.push({ seq: r.match!.seq, at: ctx.clock.now(), deadline: t ? t.deadline : null });
      }
      if (c.type === 'spectatorGame') {
        frames.push({ seq: c.snapshot.view.seq, at: ctx.clock.now(), deadline: c.snapshot.timer?.deadline ?? null, events: c.snapshot.events.length });
      }
    };
    room.start(owner.id);
    return { ctx, room, owner, humans, live, frames };
  }

  it('a spectator approved mid-match never gets anything newer than 30 s', () => {
    const { ctx, room, owner, humans, live } = watched();
    clientMove(room, owner.id); // deal
    const fan = user(70);
    for (let i = 0; i < 400 && room.match!.seq < 12; i++) {
      const h = humanToAct(room, humans);
      if (h) clientMove(room, h.id);
      else ctx.clock.advance(500);
    }
    room.requestSpectate(fan);
    room.decideSpectator(owner.id, fan.id, true);
    for (let k = 0; k < 120; k++) {
      ctx.clock.advance(997);
      const h = humanToAct(room, humans);
      if (h && k % 3 === 0) clientMove(room, h.id);
      const seen = room.gameSnapshotFor(fan.id);
      if (!seen) continue;
      // the newest live move that is at least 30 s old
      const due = live.filter((l) => l.at <= ctx.clock.now() - 30_000).at(-1);
      expect(due).toBeDefined();
      expect(seen.view.seq).toBe(due!.seq);
      expect(seen.view.round.hands.every((hand) => hand !== null)).toBe(true); // still all four hands
    }
  });

  it('each frame is released exactly 30 s after its move, in order, with the timer shifted by 30 s', () => {
    const { ctx, room, owner, humans, live, frames } = watched();
    clientMove(room, owner.id);
    for (let i = 0; i < 300 && room.match!.seq < 20; i++) {
      const h = humanToAct(room, humans);
      if (h) clientMove(room, h.id);
      else ctx.clock.advance(400);
    }
    ctx.clock.advance(31_000);
    expect(frames.length).toBeGreaterThanOrEqual(live.length - 2);
    frames.forEach((f, i) => {
      expect(f.at).toBe(live[i]!.at + 30_000);
      expect(f.seq).toBe(live[i]!.seq);
      if (live[i]!.deadline !== null) expect(f.deadline).toBe(live[i]!.deadline! + 30_000);
    });
    expect(frames.some((f) => f.events > 0)).toBe(true); // frames carry the events for animations
  });

  it('spectators still see the end of the match; closing a room stops the feed', () => {
    const { ctx, room, humans, frames } = watched();
    playToEnd(ctx, room, humans);
    const endSeq = room.match!.seq;
    ctx.clock.advance(30_000);
    expect(frames.at(-1)!.seq).toBe(endSeq); // final frame released after the match finished

    const b = watched();
    clientMove(b.room, b.owner.id);
    const before = b.frames.length;
    b.room.abandon();
    b.ctx.clock.advance(60_000);
    expect(b.frames.length).toBe(before);
  });

  it('players are not delayed', () => {
    const { room, owner, live } = watched();
    clientMove(room, owner.id);
    expect(room.gameSnapshotFor(owner.id)!.view.seq).toBe(room.match!.seq);
    expect(live.at(-1)!.seq).toBe(room.match!.seq);
  });
});

describe('video stickers (D26)', () => {
  type Stk = { type: string; seat?: number; stickerId?: string; at: number };
  function withLog(ctx: ReturnType<typeof setup>) {
    const log: Stk[] = [];
    ctx.deps.onChange = (_r, c) => {
      if (c.type === 'sticker' || c.type === 'spectatorSticker') log.push({ type: c.type, seat: c.seat, stickerId: c.stickerId, at: ctx.clock.now() });
    };
    return log;
  }

  it('players can send (one every 3 s each); spectators and outsiders cannot', () => {
    const ctx = setup();
    const { room, owner } = lobbyWith(ctx, 1);
    const log = withLog(ctx);
    room.sendSticker(owner.id, 's1'); // works in the lobby too
    room.start(owner.id);
    expect(code(() => room.sendSticker(owner.id, 's2'))).toBe('RATE_LIMITED');
    room.sendSticker(user(2).id, 's2'); // separate cooldown per player
    ctx.clock.advance(3_000);
    room.sendSticker(owner.id, 's3');
    const fan = user(80);
    room.requestSpectate(fan);
    room.decideSpectator(owner.id, fan.id, true);
    expect(code(() => room.sendSticker(fan.id, 's1'))).toBe('NOT_A_PLAYER');
    expect(code(() => room.sendSticker(user(99).id, 's1'))).toBe('NOT_A_PLAYER');
    expect(code(() => room.sendSticker(owner.id, 'zz' as never))).not.toBe('NO_ERROR');
    const live = log.filter((l) => l.type === 'sticker');
    expect(live.map((l) => [l.seat, l.stickerId])).toEqual([
      [0, 's1'],
      [1, 's2'],
      [0, 's3'],
    ]);
  });

  it('players get a sticker at once; spectators exactly 30 s later', () => {
    const ctx = setup();
    const { room, owner } = lobbyWith(ctx, 1);
    room.start(owner.id);
    const log = withLog(ctx);
    const t0 = ctx.clock.now();
    room.sendSticker(owner.id, 's4');
    expect(log).toEqual([{ type: 'sticker', seat: 0, stickerId: 's4', at: t0 }]);
    ctx.clock.advance(29_999);
    expect(log.filter((l) => l.type === 'spectatorSticker')).toHaveLength(0);
    ctx.clock.advance(1);
    expect(log.filter((l) => l.type === 'spectatorSticker')).toEqual([{ type: 'spectatorSticker', seat: 0, stickerId: 's4', at: t0 + 30_000 }]);
  });

  it('bots sometimes react — after winning a trick with the Ace of Hearts, at most once per 20 s per room', () => {
    const ctx = setup();
    const { room, owner } = lobbyWith(ctx, 0); // seats 1–3 are bots
    room.start(owner.id);
    const log = withLog(ctx);
    const react = (events: unknown[]) => (room as unknown as { maybeBotReact(e: unknown[]): void }).maybeBotReact(events);
    const aceTrick = (winner: number) => ({
      type: 'trickCompleted',
      trickNumber: 1,
      winner,
      trick: { leader: 0, winner, plays: [{ seat: 0, cardId: 'S2' }, { seat: 1, cardId: 'S5' }, { seat: 2, cardId: 'HA' }, { seat: 3, cardId: 'S9' }] },
    });

    ctx.deps.jitter = () => 0.99; // dice say no
    react([aceTrick(2)]);
    ctx.clock.advance(2_000);
    expect(log).toHaveLength(0);

    ctx.deps.jitter = () => 0; // dice say yes
    react([aceTrick(0)]); // seat 0 is a human: never reacts for them
    ctx.clock.advance(2_000);
    expect(log).toHaveLength(0);

    react([aceTrick(2)]);
    ctx.clock.advance(799);
    expect(log).toHaveLength(0); // bots "think" ~0.8–1.5 s before reacting
    ctx.clock.advance(1);
    expect(log.filter((l) => l.type === 'sticker')).toEqual([expect.objectContaining({ seat: 2 })]);

    react([aceTrick(2)]); // within 20 s: room cap
    ctx.clock.advance(5_000);
    expect(log.filter((l) => l.type === 'sticker')).toHaveLength(1);
    ctx.clock.advance(15_000);
    react([aceTrick(2)]);
    ctx.clock.advance(2_000);
    expect(log.filter((l) => l.type === 'sticker')).toHaveLength(2);
  });

  it('after a round: a bot that made its bid celebrates or teases a broken opponent; broken bots stay quiet', async () => {
    const ctx = setup();
    const { room, owner } = lobbyWith(ctx, 0); // seats 1–3 are bots; seat 0 (human) and seat 1 are broken
    room.start(owner.id);
    const log = withLog(ctx);
    const dice: number[] = [];
    ctx.deps.jitter = () => dice.shift() ?? 0.99;
    const result = { number: 1, decisive: false, dealer: 0, bids: [3, 4, 3, 3], tricksWon: [1, 2, 6, 4], roundScores: [-3, -4, 3, 3], broken: [true, true, false, false], teamRoundScores: [0, -1], scoresAfter: [-3, -4, 3, 3] };
    const react = () => (room as unknown as { maybeBotReact(e: unknown[]): void }).maybeBotReact([{ type: 'roundScored', result }]);
    // seat 2 made its bid: no celebration (0.5 ≥ 0.25), then tease (0.1 < 0.2) — opponent seat 1 is broken; then sticker + delay dice
    dice.push(0.5, 0.1, 0, 0);
    react();
    ctx.clock.advance(2_000);
    const sent = log.filter((l) => l.type === 'sticker');
    expect(sent).toHaveLength(1);
    expect(sent[0]!.seat).toBe(2); // never seat 1, which was broken itself
    const { STICKERS } = await import('@l400/shared');
    expect(['tease', 'any']).toContain(STICKERS.find((st) => st.id === sent[0]!.stickerId)!.mood);
  });
});

describe('restart match (D28 — owner only)', () => {
  /** Humans act at once; bots and timers run on the clock — until `done()` holds. */
  function playUntil(ctx: ReturnType<typeof setup>, room: ReturnType<typeof lobbyWith>['room'], humans: ReturnType<typeof user>[], done: () => boolean) {
    for (let i = 0; i < 20_000 && !done(); i++) {
      const h = humanToAct(room, humans);
      if (h) {
        clientMove(room, h.id);
        continue;
      }
      const before = room.match!.seq;
      ctx.clock.runUntil(() => room.match!.seq !== before || done());
    }
    if (!done()) throw new Error('condition never reached');
  }

  it('only the owner can restart, and only while a match is in progress', () => {
    const ctx = setup();
    const { room, owner, others, humans } = lobbyWith(ctx, 1);
    expect(code(() => room.restart(owner.id))).toBe('NOT_PLAYING'); // lobby
    room.start(owner.id);
    const fan = user(80);
    room.requestSpectate(fan);
    room.decideSpectator(owner.id, fan.id, true);
    const before = room.matchId;
    expect(code(() => room.restart(others[0]!.id))).toBe('NOT_OWNER'); // another player
    expect(code(() => room.restart(fan.id))).toBe('NOT_OWNER'); // a spectator
    expect(code(() => room.restart(user(99).id))).toBe('NOT_OWNER'); // an outsider
    expect(room.matchId).toBe(before); // nothing happened
    playToEnd(ctx, room, humans);
    expect(code(() => room.restart(owner.id))).toBe('NOT_PLAYING'); // the match is over
  });

  it('same seats and spectators; scores, round, bids and tricks start over; the owner deals a fresh 52-card deck', async () => {
    const ctx = setup();
    const { room, owner, others, humans } = lobbyWith(ctx, 1);
    room.start(owner.id);
    const fan = user(81);
    room.requestSpectate(fan);
    room.decideSpectator(owner.id, fan.id, true);
    // well into the match: a round scored and a trick of the next round won
    playUntil(ctx, room, humans, () => room.match!.history.length >= 1 && room.match!.round.tricksWon.some((n) => n > 0));
    ctx.clock.advance(30_000); // the spectator's delayed view catches up with the old match
    const fanBefore = room.gameSnapshotFor(fan.id)!;
    const old = { id: room.matchId!, seq: room.match!.seq, seats: room.snapshotFor(owner.id).seats, scores: [...room.match!.scores] };
    expect(old.scores.some((s) => s !== 0)).toBe(true);

    const changesBefore = ctx.changes.length;
    room.restart(owner.id);

    const m = room.match!;
    expect(room.matchId).not.toBe(old.id);
    expect(room.restartedBy).toBe('Player1');
    expect(room.status).toBe('playing');
    expect(m.phase).toBe('dealing');
    expect(m.scores).toEqual([0, 0, 0, 0]);
    expect(m.history).toEqual([]);
    expect(m.result).toBeNull();
    expect(m.decisiveRoundsPlayed).toBe(0);
    expect(m.round.number).toBe(1);
    expect(m.round.dealer).toBe(0); // the owner's seat deals first
    expect(m.round.bids).toEqual([null, null, null, null]);
    expect(m.round.tricksWon).toEqual([0, 0, 0, 0]);
    expect(m.round.currentTrick).toBeNull();
    expect(m.seq).toBe(old.seq + 1); // the sequence continues: no old move can land in the new match
    expect(room.snapshotFor(owner.id).seats).toEqual(old.seats);
    expect(room.snapshotFor(owner.id).spectators.map((s) => s.userId)).toEqual([fan.id]);
    // everyone is told: the room and the new game state
    expect(ctx.changes.slice(changesBefore).map((c) => c.change.type)).toEqual(['room', 'game']);

    // players see the new match at once — the owner's turn to deal, with a fresh timer
    for (const h of humans) {
      const snap = room.gameSnapshotFor(h.id)!;
      expect(snap.matchId).toBe(room.matchId);
      expect(snap.restartedBy).toBe('Player1');
      expect(snap.view.scores).toEqual([0, 0, 0, 0]);
      expect(snap.timer?.actor).toEqual({ kind: 'seat', seat: 0, action: 'deal' });
    }
    // spectators only after their 30 s delay (D23)
    expect(room.gameSnapshotFor(fan.id)!.matchId).toBe(fanBefore.matchId);
    expect(fanBefore.matchId).toBe(old.id);

    // a move from before the restart is refused; the owner deals a fresh deck
    expect(code(() => room.act(others[0]!.id, old.seq, { type: 'bid', amount: 3 }))).toBe('STALE_SEQ');
    expect(code(() => room.act(owner.id, old.seq, { type: 'deal' }))).toBe('STALE_SEQ');
    expect(code(() => room.act(others[0]!.id, m.seq, { type: 'deal' }))).toBe('NOT_DEALER');
    room.act(owner.id, m.seq, { type: 'deal' });
    const hands = room.match!.round.hands;
    expect(hands.map((h) => h.length)).toEqual([13, 13, 13, 13]);
    expect(new Set(hands.flat()).size).toBe(52);

    ctx.clock.advance(30_000);
    const fanAfter = room.gameSnapshotFor(fan.id)!;
    expect(fanAfter.matchId).toBe(room.matchId);
    expect(fanAfter.restartedBy).toBe('Player1');

    // the old match is kept as 'restarted' (no result); the new one has the same players
    await room.flush();
    const oldRec = ctx.repo.matches.get(old.id)!;
    expect(oldRec.finished?.status).toBe('restarted');
    expect(oldRec.finished?.result).toBeNull();
    const newRec = ctx.repo.matches.get(room.matchId!)!;
    expect(newRec.finished).toBeFalsy();
    expect(newRec.players.map((p) => [p.seat, p.userId, p.isBot])).toEqual(oldRec.players.map((p) => [p.seat, p.userId, p.isBot]));
  });

  it('a new owner restarts and deals first; a player who left stays replaced by a bot', async () => {
    const ctx = setup();
    const { room, owner, others } = lobbyWith(ctx, 2);
    const [second, third] = others as [ReturnType<typeof user>, ReturnType<typeof user>];
    room.start(owner.id);
    clientMove(room, owner.id); // deal
    room.leave(third.id); // leaving is final (D6)
    room.transferOwner(owner.id, second.id);
    expect(code(() => room.restart(owner.id))).toBe('NOT_OWNER'); // no longer the owner
    room.restart(second.id);
    expect(room.match!.round.dealer).toBe(1); // the current owner's seat
    expect(room.restartedBy).toBe('Player2');
    const left = seatOcc(room, owner.id, 2);
    expect(left).toMatchObject({ kind: 'human', userId: third.id, left: true, control: 'bot' });
    expect(code(() => room.join(third))).toBe('LEFT_MATCH');
    await room.flush();
    expect(ctx.repo.matches.get(room.matchId!)!.leftAt[2]).toBeTruthy(); // recorded as gone in the new match too
  });
});
