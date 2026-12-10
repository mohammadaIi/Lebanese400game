/**
 * D39 — what one finished match counts toward badges, per seat. Pure, from the
 * engine's round history (server only: the rounds are never sent as a whole).
 */
import { type MatchResult, type RoundResult, type Seat, teamOf } from '@l400/engine';
import { ACHIEVEMENT_RULES, type MatchFeats } from '@l400/shared';

/** The biggest bid this seat made (not broken) in these rounds; 0 = none. */
export function bestBidMade(history: readonly RoundResult[], seat: Seat): number {
  let best = 0;
  for (const r of history) if (!r.broken[seat]) best = Math.max(best, r.bids[seat] ?? 0);
  return best;
}

/** Points of a team (seats 0 + 2, or 1 + 3) in a per-seat score list. */
function teamPoints(scores: readonly number[], team: 0 | 1): number {
  return (scores[team] ?? 0) + (scores[team + 2] ?? 0);
}

/**
 * One-off feats of a completed match for a seat. `friendWin` is left to the
 * caller (it needs the friends list); `fullTable` is the same for the whole table.
 */
export function seatFeats(history: readonly RoundResult[], result: MatchResult, seat: Seat, fullTable: boolean): MatchFeats {
  const team = teamOf(seat) as 0 | 1;
  const won = result.outcome === 'win' && result.winningTeam === team;
  const wasBehind = history.some((r) => teamPoints(r.scoresAfter, (1 - team) as 0 | 1) - teamPoints(r.scoresAfter, team) >= ACHIEVEMENT_RULES.comebackPoints);
  return {
    cleanWin: won && history.length > 0 && history.every((r) => !r.broken[seat]),
    decisiveWin: won && result.by === 'decisive',
    comeback: won && wasBehind,
    fullTable,
  };
}
