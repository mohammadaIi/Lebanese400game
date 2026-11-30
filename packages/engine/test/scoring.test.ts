import { describe, expect, it } from 'vitest';
import { applyAction, isBroken, scoreForBid, teamQualifies, teamTotals, type MatchState } from '../src';
import { allHeartsHands, apply, bidAll, dealtMatch, playOutFirstLegal, withHands } from './helpers';

describe('round scoring (spec §6.1, §6.2, §20.4)', () => {
  it.each([
    [2, 2, 2], [2, 3, 2], [4, 4, 4], [4, 5, 4], [6, 8, 6],
  ])('bid %i, won %i → +%i (extra tricks give nothing)', (bid, won, score) => {
    expect(scoreForBid(bid, won)).toBe(score);
    expect(isBroken(bid, won)).toBe(false);
  });

  it.each([
    [4, 3, -4], [4, 2, -4], [4, 1, -4], [4, 0, -4], [6, 5, -6], [6, 0, -6], [2, 1, -2],
  ])('bid %i, won %i → %i (full bid penalty)', (bid, won, score) => {
    expect(scoreForBid(bid, won)).toBe(score);
    expect(isBroken(bid, won)).toBe(true);
  });

  it('team score is the sum of the two partners', () => {
    expect(teamTotals([5, -3, 7, 2])).toEqual([12, -1]);
  });
});

/** Seat 1 holds every heart and therefore wins all 13 tricks. Dealer 0 → order 1,2,3,0. */
function heartsRound(startScores: number[], bids: number[], firstDealer: 0 | 1 | 2 | 3 = 0, trumpSeat: 0 | 1 | 2 | 3 = 1): MatchState {
  const s0 = dealtMatch(firstDealer);
  s0.scores = [...startScores];
  return playOutFirstLegal(bidAll(withHands(s0, allHeartsHands(trumpSeat)), bids));
}

describe('full round scoring through the engine', () => {
  it('individual scores: made bid +bid, broken players −bid', () => {
    const s = heartsRound([0, 0, 0, 0], [2, 11, 2, 2]);
    const h = s.history[0]!;
    expect(h.tricksWon).toEqual([0, 13, 0, 0]);
    expect(h.roundScores).toEqual([-2, 11, -2, -2]);
    expect(h.broken).toEqual([true, false, true, true]);
    expect(h.teamRoundScores).toEqual([-4, 9]);
    expect(s.scores).toEqual([-2, 11, -2, -2]);
    expect(s.phase).toBe('dealing');
    expect(s.round.dealer).toBe(1); // deal passes to the left
    expect(s.round.number).toBe(2);
  });
});

describe('winning (spec §6.4–6.6, §7, §20.4)', () => {
  it('qualification needs one player ≥ 41 and a non-negative partner', () => {
    expect(teamQualifies([41, 0, 0, 0], 0)).toBe(true);
    expect(teamQualifies([41, 0, -1, 0], 0)).toBe(false);
    expect(teamQualifies([40, 0, 40, 0], 0)).toBe(false); // combined 80 is not enough
    expect(teamQualifies([0, 5, 0, 45], 1)).toBe(true);
    expect(teamQualifies([50, 0, 45, 0], 0)).toBe(true);
  });

  it('reaching 41 with a non-negative partner wins at round end', () => {
    const s = heartsRound([0, 30, 0, 2], [2, 11, 2, 2]); // seat1 → 41, seat3 → 0
    expect(s.phase).toBe('matchEnd');
    expect(s.result).toEqual({ outcome: 'win', winningTeam: 1, by: 'threshold' });
  });

  it('a negative partner blocks the win — the match continues', () => {
    const s = heartsRound([0, 30, 0, 1], [2, 11, 2, 2]); // seat1 → 41, seat3 → −1
    expect(s.scores[1]).toBe(41);
    expect(s.scores[3]).toBe(-1);
    expect(s.phase).toBe('dealing');
    expect(s.result).toBeNull();
  });

  it('victory is not checked mid-round', () => {
    // seat1 starts at 40; after its first trick it would "have" 41 if checked early — it must not end.
    const s0 = bidAll(withHands(dealtMatch(0), allHeartsHands(1)), [2, 11, 2, 2]);
    s0.scores = [0, 40, 0, 5];
    let s = s0;
    for (let i = 0; i < 4 * 12; i++) {
      const seat = s.round.turn!;
      s = apply(s, { type: 'play', seat, cardId: s.round.hands[seat]!.find((c) => legal(s, c))! }).state;
      expect(s.phase).toBe('playing');
    }
  });

  it('both teams qualifying → owner decides; "tie" ends the match as a tie', () => {
    const s = heartsRound([43, 30, 2, 2], [2, 11, 2, 2]); // → [41, 41, 0, 0]
    expect(s.scores).toEqual([41, 41, 0, 0]);
    expect(s.phase).toBe('awaitingTieDecision');
    const bad = applyAction(s, { type: 'decideTie', decision: 'maybe' as 'tie' });
    expect(bad.ok).toBe(false);
    const t = apply(s, { type: 'decideTie', decision: 'tie' }).state;
    expect(t.phase).toBe('matchEnd');
    expect(t.result).toEqual({ outcome: 'tie' });
  });

  it('decisive round: exactly one round, higher team round total wins', () => {
    const s = heartsRound([43, 30, 2, 2], [2, 11, 2, 2]);
    let d = apply(s, { type: 'decideTie', decision: 'decisive' }).state;
    expect(d.phase).toBe('dealing');
    expect(d.round.decisive).toBe(true);
    expect(d.round.dealer).toBe(1);
    d = apply(d, { type: 'deal', seat: 1 }).state; // dealer 1 → order 2,3,0,1
    // seat 0 holds every heart: team 0 wins every trick.
    d = playOutFirstLegal(bidAll(withHands(d, allHeartsHands(0)), [7, 2, 2, 2]));
    expect(d.history.at(-1)!.teamRoundScores).toEqual([5, -4]);
    expect(d.phase).toBe('matchEnd');
    expect(d.result).toEqual({ outcome: 'win', winningTeam: 0, by: 'decisive' });
    expect(d.decisiveRoundsPlayed).toBe(1);
  });

  it('decisive round with even team totals → another decisive round (owner-confirmed)', () => {
    const s = heartsRound([43, 30, 2, 2], [2, 11, 2, 2]);
    let d = apply(s, { type: 'decideTie', decision: 'decisive' }).state;
    d = apply(d, { type: 'deal', seat: 1 }).state;
    // seat 0 wins all 13: team0 = +3 −7 = −4, team1 = −2 −2 = −4
    d = playOutFirstLegal(bidAll(withHands(d, allHeartsHands(0)), [3, 2, 7, 2]));
    expect(d.history.at(-1)!.teamRoundScores).toEqual([-4, -4]);
    expect(d.phase).toBe('dealing');
    expect(d.round.decisive).toBe(true);
    expect(d.round.dealer).toBe(2);
    expect(d.result).toBeNull();
  });

  it('decisive-round redeal stays decisive', () => {
    const s = heartsRound([43, 30, 2, 2], [2, 11, 2, 2]);
    let d = apply(s, { type: 'decideTie', decision: 'decisive' }).state;
    d = apply(d, { type: 'deal', seat: 1 }).state;
    d = bidAll(d, [2, 2, 2, 2]);
    expect(d.phase).toBe('dealing');
    expect(d.round.decisive).toBe(true);
    expect(d.round.dealer).toBe(2);
  });
});

function legal(s: MatchState, c: string): boolean {
  return applyAction(s, { type: 'play', seat: s.round.turn!, cardId: c }).ok;
}
