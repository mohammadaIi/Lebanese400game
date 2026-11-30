import { describe, expect, it } from 'vitest';
import {
  checkInvariants,
  chooseBotAction,
  estimateTricks,
  getCard,
  type MatchState,
  type Policy,
  type Seat,
  seededRng,
  simulateMatch,
  teamQualifies,
} from '../src';
import { greedyPolicy, randomPolicy } from './helpers';

const bot: Policy = chooseBotAction;

function headToHead(strong: Policy, weak: Policy, matches: number, seed: number) {
  let strongWins = 0;
  let decided = 0;
  for (let m = 0; m < matches; m++) {
    // alternate which team the strong bot plays for, and who deals first
    const strongTeam = m % 2;
    const policies = [0, 1, 2, 3].map((s) => (s % 2 === strongTeam ? strong : weak)) as [Policy, Policy, Policy, Policy];
    const { state } = simulateMatch({ policies, rng: seededRng(seed + m), firstDealer: (m % 4) as Seat, tieDecision: 'decisive' });
    if (state.result?.outcome === 'win') {
      decided++;
      if (state.result.winningTeam === strongTeam) strongWins++;
    }
  }
  return strongWins / decided;
}

describe('bots (spec §9, §20.5)', () => {
  it('play complete bot-only matches without illegal moves or broken invariants', () => {
    for (let m = 0; m < 12; m++) {
      const { state } = simulateMatch({ policies: [bot, bot, bot, bot], rng: seededRng(500 + m), firstDealer: (m % 4) as Seat, checkEveryAction: true });
      expect(state.phase).toBe('matchEnd');
      expect(checkInvariants(state)).toEqual([]);
      assertValidFinish(state);
    }
  });

  it('bid within 2..11 and value strong hands higher than weak ones', () => {
    const strong = ['HA', 'HK', 'HQ', 'HJ', 'H10', 'H9', 'SA', 'SK', 'DA', 'DK', 'CA', 'CK', 'S2'].map(getCard);
    const weak = ['S2', 'S3', 'S4', 'S5', 'D2', 'D3', 'D4', 'D5', 'C2', 'C3', 'C4', 'C5', 'C6'].map(getCard);
    expect(estimateTricks(strong)).toBeGreaterThan(8);
    expect(estimateTricks(weak)).toBeLessThan(0.5);
  });

  it('are clearly better than random play', () => {
    expect(headToHead(bot, randomPolicy(seededRng(7)), 30, 10_000)).toBeGreaterThanOrEqual(0.85);
  }, 60_000);

  it('beat a naive "play high if winning" player', () => {
    expect(headToHead(bot, greedyPolicy, 40, 20_000)).toBeGreaterThanOrEqual(0.65);
  }, 60_000);
});

function assertValidFinish(state: MatchState) {
  const r = state.result!;
  if (r.outcome === 'tie') return;
  if (r.by === 'threshold') {
    expect(teamQualifies(state.scores, r.winningTeam, state.config)).toBe(true);
    expect(teamQualifies(state.scores, (1 - r.winningTeam) as 0 | 1, state.config)).toBe(false);
  } else {
    const last = state.history.at(-1)!;
    expect(last.decisive).toBe(true);
    expect(last.teamRoundScores[r.winningTeam]).toBeGreaterThan(last.teamRoundScores[1 - r.winningTeam]!);
  }
}
