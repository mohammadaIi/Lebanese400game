import { describe, expect, it } from 'vitest';
import { createMatch, expectedActor } from '../src';
import { allHeartsHands, apply, bidAll, dealtMatch, playOutFirstLegal, withHands } from './helpers';

describe('expectedActor', () => {
  it('follows the match through deal → bid → play → tie decision → end', () => {
    const m = createMatch({ firstDealer: 2 });
    expect(expectedActor(m)).toEqual({ kind: 'seat', seat: 2, action: 'deal' });

    const s = dealtMatch(0);
    expect(expectedActor(s)).toEqual({ kind: 'seat', seat: 1, action: 'bid' });
    const p = bidAll(s, [4, 4, 4, 4]);
    expect(expectedActor(p)).toEqual({ kind: 'seat', seat: 1, action: 'play' });

    const t0 = dealtMatch(0);
    t0.scores = [43, 30, 2, 2];
    const tie = playOutFirstLegal(bidAll(withHands(t0, allHeartsHands(1)), [2, 11, 2, 2]));
    expect(expectedActor(tie)).toEqual({ kind: 'owner', action: 'decideTie' });
    const end = apply(tie, { type: 'decideTie', decision: 'tie' }).state;
    expect(expectedActor(end)).toEqual({ kind: 'none' });
  });
});
