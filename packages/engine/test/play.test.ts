import { describe, expect, it } from 'vitest';
import { applyAction, beats, legalCards, trickWinner, type CardId, type Seat, type GameEvent } from '../src';
import { apply, bidAll, dealtMatch, playOutFirstLegal, suitCards, withHands } from './helpers';

const p = (seat: Seat, cardId: CardId) => ({ seat, cardId });

describe('trick winner (spec §5.6, §20.3)', () => {
  it('highest card of the led suit wins when no heart is played', () => {
    expect(trickWinner([p(0, 'S5'), p(1, 'SK'), p(2, 'S9'), p(3, 'SQ')])).toBe(1);
  });
  it('an off-suit high card does not win', () => {
    expect(trickWinner([p(0, 'S5'), p(1, 'DA'), p(2, 'CA'), p(3, 'S2')])).toBe(0);
  });
  it('any heart beats non-hearts', () => {
    expect(trickWinner([p(0, 'SA'), p(1, 'H2'), p(2, 'SK'), p(3, 'SQ')])).toBe(1);
  });
  it('highest heart wins when several hearts are played', () => {
    expect(trickWinner([p(0, 'SA'), p(1, 'H2'), p(2, 'HJ'), p(3, 'H10')])).toBe(2);
    expect(trickWinner([p(0, 'H3'), p(1, 'HA'), p(2, 'HK'), p(3, 'H2')])).toBe(1);
  });
  it('rank order is A K Q J 10 9 … 2', () => {
    expect(beats('DA', 'DK', 'diamonds')).toBe(true);
    expect(beats('DK', 'DQ', 'diamonds')).toBe(true);
    expect(beats('DQ', 'DJ', 'diamonds')).toBe(true);
    expect(beats('DJ', 'D10', 'diamonds')).toBe(true);
    expect(beats('D10', 'D9', 'diamonds')).toBe(true);
    expect(beats('D3', 'D2', 'diamonds')).toBe(true);
  });
});

describe('following suit (spec §5.5)', () => {
  it('must follow if able; otherwise any card; no forced trumping', () => {
    const hand = ['S3', 'H9', 'D4'];
    expect(legalCards(hand, [p(0, 'SA')])).toEqual(['S3']);
    expect(legalCards(hand, [p(0, 'CA')]).sort()).toEqual(['D4', 'H9', 'S3']);
    expect(legalCards(hand, [])).toEqual(hand);
  });
});

describe('playing a round through the engine', () => {
  // Dealer 0 → seat 1 bids and leads first.
  const hands: CardId[][] = [
    suitCards('clubs'),
    [...suitCards('spades', ['2', '3', '4', '5', '6', '7']), ...suitCards('hearts', ['2', '3', '4', '5', '6', '7', '8'])],
    [...suitCards('spades', ['8', '9', '10', 'J', 'Q', 'K', 'A']), ...suitCards('diamonds', ['2', '3', '4', '5', '6', '7'])],
    [...suitCards('hearts', ['9', '10', 'J', 'Q', 'K', 'A']), ...suitCards('diamonds', ['8', '9', '10', 'J', 'Q', 'K', 'A'])],
  ];
  const start = () => bidAll(withHands(dealtMatch(0), hands), [3, 3, 3, 4]);

  it('enforces follow-suit, turn order and ownership server-side', () => {
    let s = start();
    expect(s.round.turn).toBe(1);
    const outOfTurn = applyAction(s, { type: 'play', seat: 2, cardId: 'S8' });
    expect(!outOfTurn.ok && outOfTurn.error.code).toBe('NOT_YOUR_TURN');
    const notMine = applyAction(s, { type: 'play', seat: 1, cardId: 'SA' });
    expect(!notMine.ok && notMine.error.code).toBe('CARD_NOT_IN_HAND');
    const bogus = applyAction(s, { type: 'play', seat: 1, cardId: 'X99' });
    expect(!bogus.ok && bogus.error.code).toBe('UNKNOWN_CARD');

    s = apply(s, { type: 'play', seat: 1, cardId: 'S2' }).state;
    const replay = applyAction(s, { type: 'play', seat: 1, cardId: 'S3' });
    expect(!replay.ok && replay.error.code).toBe('NOT_YOUR_TURN');
    const revoke = applyAction(s, { type: 'play', seat: 2, cardId: 'D2' });
    expect(!revoke.ok && revoke.error.code).toBe('MUST_FOLLOW_SUIT');
    s = apply(s, { type: 'play', seat: 2, cardId: 'S8' }).state;
    // seat 3 is void in spades and holds hearts: may discard a diamond (no forced trump)
    s = apply(s, { type: 'play', seat: 3, cardId: 'DA' }).state;
    const r = apply(s, { type: 'play', seat: 0, cardId: 'CA' });
    const done = r.events.find((e) => e.type === 'trickCompleted') as Extract<GameEvent, { type: 'trickCompleted' }>;
    expect(done.winner).toBe(2); // S8 is the highest spade; DA and CA are off-suit
    expect(r.state.round.turn).toBe(2); // winner leads next
    expect(r.state.round.tricksWon).toEqual([0, 0, 1, 0]);

    // trick 2: seat 3 ruffs a spade lead and wins
    s = r.state;
    s = apply(s, { type: 'play', seat: 2, cardId: 'S9' }).state;
    s = apply(s, { type: 'play', seat: 3, cardId: 'H9' }).state;
    s = apply(s, { type: 'play', seat: 0, cardId: 'C2' }).state;
    const t2 = apply(s, { type: 'play', seat: 1, cardId: 'S3' });
    expect(t2.state.round.tricksWon).toEqual([0, 0, 1, 1]);
    expect(t2.state.round.turn).toBe(3);
  });

  it('seq increments once per accepted action and not on rejected ones', () => {
    const s = start();
    const bad = applyAction(s, { type: 'play', seat: 0, cardId: 'C2' });
    expect(bad.ok).toBe(false);
    const good = apply(s, { type: 'play', seat: 1, cardId: 'S2' });
    expect(good.state.seq).toBe(s.seq + 1);
  });

  it('never mutates the input state', () => {
    const s = start();
    const snapshot = JSON.stringify(s);
    apply(s, { type: 'play', seat: 1, cardId: 'S2' });
    expect(JSON.stringify(s)).toBe(snapshot);
  });

  it('a round has exactly 13 tricks and each winner leads the next', () => {
    for (let seed = 1; seed <= 25; seed++) {
      let s = bidAll(dealtMatch(seed % 4 as Seat, seed), [4, 4, 4, 4]);
      const leaders: Seat[] = [];
      const winners: Seat[] = [];
      while (s.phase === 'playing') {
        if (!s.round.currentTrick) leaders.push(s.round.turn as Seat);
        const r = apply(s, { type: 'play', seat: s.round.turn as Seat, cardId: legalOf(s) });
        for (const e of r.events) if (e.type === 'trickCompleted') winners.push(e.winner);
        s = r.state;
      }
      expect(winners).toHaveLength(13);
      expect(leaders.slice(1)).toEqual(winners.slice(0, 12));
      expect(s.history[0]?.tricksWon.reduce((a, b) => a + b, 0)).toBe(13);
    }
  });

  it('playOutFirstLegal completes a round', () => {
    const s = playOutFirstLegal(start());
    expect(s.history).toHaveLength(1);
  });
});

function legalOf(s: ReturnType<typeof dealtMatch>): CardId {
  const seat = s.round.turn as Seat;
  const hand = s.round.hands[seat] as CardId[];
  return legalCards(hand, s.round.currentTrick?.plays ?? [])[0] as CardId;
}
