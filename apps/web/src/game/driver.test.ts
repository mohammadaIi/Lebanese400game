import { applyAction, createMatch, type MatchState, playerView, seededRng, spectatorView, type Seat, eventForViewer, type GameEvent, type Viewer, legalCardsFor } from '@l400/engine';
import type { GameSnapshot, SoundCue } from '@l400/shared';
import { describe, expect, it } from 'vitest';
import { DUR, GameDriver } from './driver';

/** Virtual-time scheduler. */
function fakeTime() {
  let now = 0;
  let q: { at: number; fn: () => void; id: number }[] = [];
  let id = 0;
  return {
    schedule: (fn: () => void, ms: number) => q.push({ at: now + ms, fn, id: ++id }),
    advance(ms: number) {
      const end = now + ms;
      for (;;) {
        const next = q.filter((x) => x.at <= end).sort((a, b) => a.at - b.at || a.id - b.id)[0];
        if (!next) break;
        q = q.filter((x) => x !== next);
        now = next.at;
        next.fn();
      }
      now = end;
    },
    get now() {
      return now;
    },
  };
}

function setup() {
  const time = fakeTime();
  const cues: { cue: SoundCue; at: number }[] = [];
  const driver = new GameDriver({ playSound: (cue) => cues.push({ cue, at: time.now }), schedule: time.schedule });
  return { time, cues, driver };
}

const snap = (state: MatchState, viewer: Viewer, events: GameEvent[] = []): GameSnapshot => ({
  view: viewer.kind === 'player' ? playerView(state, viewer.seat) : spectatorView(state),
  events: events.map((e) => eventForViewer(e, viewer)),
  timer: null,
  serverTime: 0,
});

/** Play until the Ace of Hearts is about to be played; returns state + the seat holding it. */
function untilAceTurn(seed: number): { state: MatchState; seat: Seat } | null {
  let s = createMatch({ firstDealer: 0 });
  const rng = seededRng(seed);
  const step = (a: Parameters<typeof applyAction>[1]) => {
    const r = applyAction(s, a, rng);
    if (!r.ok) throw new Error(r.error.code);
    s = r.state;
  };
  step({ type: 'deal', seat: 0 });
  for (const seat of [1, 2, 3, 0] as const) step({ type: 'bid', seat, amount: 4 });
  for (let i = 0; i < 52; i++) {
    const seat = s.round.turn as Seat;
    const legal = legalCardsFor(s, seat);
    if (legal.includes('HA')) return { state: s, seat };
    step({ type: 'play', seat, cardId: legal[0]! });
  }
  return null;
}

describe('GameDriver', () => {
  it('first snapshot syncs instantly with no sounds', () => {
    const { driver, cues } = setup();
    const s = createMatch({ firstDealer: 0 });
    driver.push(snap(s, { kind: 'player', seat: 1 }));
    expect(driver.state.ready).toBe(true);
    expect(driver.state.perspective).toBe(1);
    expect(cues).toEqual([]);
  });

  it('plays the Ace of Hearts sound exactly once, when the card lands — for players and spectators', () => {
    let found: ReturnType<typeof untilAceTurn> = null;
    for (let seed = 1; !found; seed++) found = untilAceTurn(seed);
    const { state, seat } = found;
    const res = applyAction(state, { type: 'play', seat, cardId: 'HA' });
    if (!res.ok) throw new Error(res.error.code);

    for (const viewer of [{ kind: 'player', seat: ((seat + 1) % 4) as Seat }, { kind: 'player', seat }, { kind: 'spectator' }] as Viewer[]) {
      const { driver, cues, time } = setup();
      driver.push(snap(state, viewer));
      driver.push(snap(res.state, viewer, res.events));
      expect(driver.state.table.some((p) => p.cardId === 'HA')).toBe(true); // card is flying
      time.advance(DUR.play - 1);
      expect(cues.filter((c) => c.cue === 'aceOfHearts')).toHaveLength(0);
      time.advance(1);
      time.advance(5_000);
      expect(cues.filter((c) => c.cue === 'aceOfHearts')).toHaveLength(1);
      expect(cues.filter((c) => c.cue === 'cardPlay')).toHaveLength(0); // replaces the normal sound
      // a resync (same view, no events) must not replay it
      driver.push(snap(res.state, viewer));
      time.advance(5_000);
      expect(cues.filter((c) => c.cue === 'aceOfHearts')).toHaveLength(1);
    }
  });

  it('runs a full trick in order: land → hold → sweep → sync', () => {
    let s = createMatch({ firstDealer: 0 });
    const rng = seededRng(3);
    const { driver, cues, time } = setup();
    const viewer: Viewer = { kind: 'player', seat: 0 };
    driver.push(snap(s, viewer));
    const act = (a: Parameters<typeof applyAction>[1]) => {
      const r = applyAction(s, a, rng);
      if (!r.ok) throw new Error(r.error.code);
      s = r.state;
      driver.push(snap(s, viewer, r.events));
    };
    act({ type: 'deal', seat: 0 });
    expect(driver.state.dealing).toBe(true);
    time.advance(DUR.deal);
    expect(driver.state.dealing).toBe(false);
    expect(driver.state.hands[0]).toHaveLength(13);
    expect(driver.state.hands[1]).toBeNull();
    for (const seat of [1, 2, 3, 0] as const) act({ type: 'bid', seat, amount: 4 });
    time.advance(5_000);
    for (let i = 0; i < 4; i++) {
      const seat = s.round.turn as Seat;
      act({ type: 'play', seat, cardId: legalCardsFor(s, seat)[0]! });
    }
    // all 4 plays + trick queued; speed-up may apply, so just run time forward step by step
    time.advance(10_000);
    expect(driver.state.table).toEqual([]);
    expect(driver.state.piles.reduce((a, b) => a + b, 0)).toBe(1);
    expect(driver.idle).toBe(true);
    const order = cues.map((c) => c.cue).filter((c) => c === 'cardPlay' || c === 'aceOfHearts' || c === 'trickWon');
    expect(order.at(-1)).toBe('trickWon');
    expect(order.length).toBe(5);
  });
});
