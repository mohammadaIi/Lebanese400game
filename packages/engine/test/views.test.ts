import { describe, expect, it } from 'vitest';
import {
  chooseBotAction,
  deepClone,
  eventForViewer,
  playerView,
  screenPosition,
  spectatorView,
  type GameEvent,
  type MatchState,
  type Seat,
} from '../src';
import { apply, bidAll, dealtMatch } from './helpers';

const hiddenCardsOf = (s: MatchState, viewer: Seat) =>
  s.round.hands.flatMap((h, i) => (i === viewer ? [] : h));

describe('private cards (spec §8.2, §16)', () => {
  it('a player view contains only their own hand', () => {
    const s = bidAll(dealtMatch(0), [4, 4, 4, 4]);
    for (const seat of [0, 1, 2, 3] as const) {
      const v = playerView(s, seat);
      expect(v.round.hands[seat]).toEqual(s.round.hands[seat]);
      v.round.hands.forEach((h, i) => i !== seat && expect(h).toBeNull());
      expect(v.round.handCounts).toEqual([13, 13, 13, 13]);
      const json = JSON.stringify(v);
      for (const id of hiddenCardsOf(s, seat)) expect(json).not.toMatch(new RegExp(`"${id}"`));
    }
  });

  it('the "dealt" event is redacted per viewer', () => {
    const dealtEvt = apply(
      bidAll(dealtMatch(1), [2, 2, 2, 2]), // total 8 → redeal → dealer 2
      { type: 'deal', seat: 2 },
    ).events.find((e) => e.type === 'dealt') as Extract<GameEvent, { type: 'dealt' }>;
    const forSeat3 = eventForViewer(dealtEvt, { kind: 'player', seat: 3 }) as { hands: (string[] | null)[] };
    expect(forSeat3.hands[3]).toHaveLength(13);
    expect(forSeat3.hands.filter((h) => h === null)).toHaveLength(3);
    const forSpec = eventForViewer(dealtEvt, { kind: 'spectator' }) as { hands: (string[] | null)[] };
    expect(forSpec.hands.every((h) => h?.length === 13)).toBe(true);
  });

  it('swapping hidden hands does not change a player view (nothing leaks)', () => {
    const s = bidAll(dealtMatch(0), [4, 4, 4, 4]);
    const swapped = deepClone(s);
    [swapped.round.hands[1], swapped.round.hands[3]] = [swapped.round.hands[3]!, swapped.round.hands[1]!];
    expect(playerView(swapped, 0)).toEqual(playerView(s, 0));
    expect(playerView(swapped, 2)).toEqual(playerView(s, 2));
    // the bot (seat 0) therefore decides identically whatever the hidden cards are
    expect(chooseBotAction(playerView(swapped, 0))).toEqual(chooseBotAction(playerView(s, 0)));
  });

  it('spectators see all four hands (owner-confirmed) and get no legal moves', () => {
    const s = bidAll(dealtMatch(0), [4, 4, 4, 4]);
    const v = spectatorView(s);
    expect(v.round.hands).toEqual(s.round.hands);
    expect(v.legalCards).toEqual([]);
    expect(chooseBotAction(v)).toBeNull();
  });

  it('bids are public as soon as they are made (owner-confirmed)', () => {
    const s = apply(dealtMatch(0), { type: 'bid', seat: 1, amount: 5 }).state;
    expect(playerView(s, 3).round.bids).toEqual([null, 5, null, null]);
  });

  it('the bot only acts on its own turn and only from its view', () => {
    const s = bidAll(dealtMatch(0), [4, 4, 4, 4]);
    expect(chooseBotAction(playerView(s, 0))).toBeNull();
    const a = chooseBotAction(playerView(s, 1));
    expect(a?.type).toBe('play');
  });
});

describe('screen layout (spec §11.2)', () => {
  it('viewer bottom, left-hand player left, partner top, right-hand player right', () => {
    expect(screenPosition(0, 0)).toBe('bottom');
    expect(screenPosition(0, 1)).toBe('left');
    expect(screenPosition(0, 2)).toBe('top');
    expect(screenPosition(0, 3)).toBe('right');
    expect(screenPosition(3, 1)).toBe('top');
    expect(screenPosition(3, 0)).toBe('left');
  });
});
