import { describe, expect, it } from 'vitest';
import { applyAction, createMatch, DEFAULT_CONFIG, seededRng } from '../src';
import { apply, bidAll, dealtMatch } from './helpers';

describe('bidding (spec §5.2, §20.2)', () => {
  it('only the dealer may deal', () => {
    const m = createMatch({ firstDealer: 2 });
    const r = applyAction(m, { type: 'deal', seat: 1 }, seededRng(1));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.code).toBe('NOT_DEALER');
  });

  it('accepts bids 2..11 and rejects anything else', () => {
    const s = dealtMatch(0); // first bidder = seat 1
    for (const bad of [0, 1, 12, 13, 2.5, -3, Number.NaN, '4' as unknown as number]) {
      const r = applyAction(s, { type: 'bid', seat: 1, amount: bad });
      expect(r.ok, `bid ${String(bad)}`).toBe(false);
      if (!r.ok) expect(r.error.code).toBe('INVALID_BID');
    }
    for (const good of [2, 7, 11]) expect(applyAction(s, { type: 'bid', seat: 1, amount: good }).ok).toBe(true);
  });

  it('bids go in turn to the left; out-of-turn and repeated bids are rejected', () => {
    let s = dealtMatch(0);
    const early = applyAction(s, { type: 'bid', seat: 2, amount: 3 });
    expect(!early.ok && early.error.code).toBe('NOT_YOUR_TURN');
    s = apply(s, { type: 'bid', seat: 1, amount: 3 }).state;
    const again = applyAction(s, { type: 'bid', seat: 1, amount: 4 });
    expect(!again.ok && again.error.code).toBe('NOT_YOUR_TURN');
    expect(s.round.turn).toBe(2);
  });

  it('bids are individual and recorded per seat', () => {
    const s = bidAll(dealtMatch(0), [5, 2, 4, 3]);
    expect(s.round.bids).toEqual([5, 2, 4, 3]);
  });

  it('the round is played from a total of 11 (D60; it was 13)', () => {
    expect(DEFAULT_CONFIG.minTotalBids).toBe(11);
  });

  it('total 10 → redeal by the next dealer (to the left)', () => {
    const s0 = dealtMatch(0);
    let s = s0;
    const order = [1, 2, 3, 0] as const;
    const bids = [2, 3, 3, 2]; // total 10
    let events: string[] = [];
    order.forEach((seat, i) => {
      const r = apply(s, { type: 'bid', seat, amount: bids[i] as number });
      s = r.state;
      events = r.events.map((e) => e.type);
    });
    expect(events).toContain('redeal');
    expect(s.phase).toBe('dealing');
    expect(s.round.dealer).toBe(1);
    expect(s.round.number).toBe(1);
    expect(s.round.attempt).toBe(2);
    expect(s.round.bids).toEqual([null, null, null, null]);
    expect(s.scores).toEqual([0, 0, 0, 0]);
    // the new dealer deals and seat 2 (their left) bids first
    s = apply(s, { type: 'deal', seat: 1 }, seededRng(9)).state;
    expect(s.round.turn).toBe(2);
    expect(s.round.hands.flat()).toHaveLength(52);
  });

  it.each([
    [[2, 3, 3, 3], 11],
    [[3, 2, 4, 3], 12],
    [[3, 2, 4, 4], 13],
    [[3, 5, 4, 4], 16],
  ])('total ≥ 11 is accepted (%j → %i) and the player left of the dealer leads', (bids, total) => {
    const s = bidAll(dealtMatch(0), bids);
    expect(bids.reduce((a, b) => a + b, 0)).toBe(total);
    expect(s.phase).toBe('playing');
    expect(s.round.turn).toBe(1);
  });

  it('works for every dealer seat', () => {
    for (const dealer of [0, 1, 2, 3] as const) {
      const s = bidAll(dealtMatch(dealer), [4, 4, 4, 4]);
      expect(s.round.turn).toBe((dealer + 1) % 4);
    }
  });
});
