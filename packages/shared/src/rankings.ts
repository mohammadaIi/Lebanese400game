/**
 * Phase 5c — rankings (D38) and win streaks (D40), shared by the server and the apps.
 */
import { z } from 'zod';
import { type MatchOutcome, type PublicUser, usernameKey } from './accounts';

export const RANK_PERIODS = ['week', 'month', 'all'] as const;
export type RankPeriod = (typeof RANK_PERIODS)[number];

export const RANK_SCOPES = ['all', 'friends'] as const;
export type RankScope = (typeof RANK_SCOPES)[number];

export const RANKING = {
  /** Rows shown; my own row is added below when I'm not among them. */
  top: 100,
  /** Weeks start on Monday 00:00 and months on the 1st, Beirut time. */
  timeZone: 'Asia/Beirut',
} as const;

/** GET /leaderboard?period=&scope= */
export const LeaderboardQuerySchema = z
  .object({
    period: z.enum(RANK_PERIODS).default('week'),
    scope: z.enum(RANK_SCOPES).default('all'),
  })
  .strict();

export interface LeaderboardRow {
  /** Players with the same wins and games share a rank (1, 2, 2, 4). */
  rank: number;
  user: PublicUser;
  /** Ranked wins: completed matches with at least one other human (D32). */
  wins: number;
  /** Ranked matches played. */
  games: number;
}

export interface Leaderboard {
  period: RankPeriod;
  scope: RankScope;
  /** Start of the period (ISO); null for all time. */
  since: string | null;
  /** The top `RANKING.top`. */
  rows: LeaderboardRow[];
  /** My row (also when it is in `rows`); null when I'm not ranked (no ranked win yet, or a guest). */
  me: LeaderboardRow | null;
  /** How many players are ranked on this board. */
  total: number;
  /** D42 — I switched "Show me in the rankings" off: I'm left out of every board. */
  hidden: boolean;
}

/** A player's rank on each board; null = not ranked there. */
export type PlayerRanks = Record<RankPeriod, number | null>;

// ---------------------------------------------------------------------------
// Order and ranks
// ---------------------------------------------------------------------------

export interface RankedTotals {
  userId: string;
  username: string;
  wins: number;
  games: number;
}

/** D38: most wins, then fewer ranked games, then username. */
export function compareRanked(a: RankedTotals, b: RankedTotals): number {
  if (a.wins !== b.wins) return b.wins - a.wins;
  if (a.games !== b.games) return a.games - b.games;
  const ka = usernameKey(a.username);
  const kb = usernameKey(b.username);
  return ka < kb ? -1 : ka > kb ? 1 : 0;
}

/** Ranks for a list sorted with `compareRanked`: equal wins and games share a rank (1, 2, 2, 4). */
export function assignRanks<T extends { wins: number; games: number }>(sorted: readonly T[]): (T & { rank: number })[] {
  let rank = 0;
  return sorted.map((r, i) => {
    const prev = sorted[i - 1];
    if (!prev || prev.wins !== r.wins || prev.games !== r.games) rank = i + 1;
    return { ...r, rank };
  });
}

// ---------------------------------------------------------------------------
// Periods in Beirut time
// ---------------------------------------------------------------------------

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
let wallFormat: Intl.DateTimeFormat | null = null;

/** The wall clock in Beirut at an instant. */
function wall(ms: number) {
  wallFormat ??= new Intl.DateTimeFormat('en-US', {
    timeZone: RANKING.timeZone,
    hourCycle: 'h23',
    weekday: 'short',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  const p: Record<string, string> = {};
  for (const part of wallFormat.formatToParts(new Date(ms))) p[part.type] = part.value;
  return { y: +p.year!, m: +p.month!, d: +p.day!, h: +p.hour! % 24, min: +p.minute!, s: +p.second!, weekday: WEEKDAYS.indexOf(p.weekday!) };
}

/** Beirut's offset from UTC at an instant, in ms. */
function offsetAt(ms: number): number {
  const w = wall(ms);
  return Date.UTC(w.y, w.m - 1, w.d, w.h, w.min, w.s) - Math.floor(ms / 1000) * 1000;
}

/** 00:00 Beirut time on a calendar day (daylight saving included). */
function beirutMidnight(y: number, m: number, d: number): Date {
  const guess = Date.UTC(y, m - 1, d);
  const first = guess - offsetAt(guess);
  return new Date(guess - offsetAt(first));
}

/** When the board's period started: this week (Monday) or month (the 1st), Beirut time; null for all time. */
export function periodStart(period: RankPeriod, now: Date): Date | null {
  if (period === 'all') return null;
  const w = wall(now.getTime());
  if (period === 'month') return beirutMidnight(w.y, w.m, 1);
  const monday = new Date(Date.UTC(w.y, w.m - 1, w.d - w.weekday));
  return beirutMidnight(monday.getUTCFullYear(), monday.getUTCMonth() + 1, monday.getUTCDate());
}

// ---------------------------------------------------------------------------
// Win streaks (D40)
// ---------------------------------------------------------------------------

/** Current and best run of wins, from outcomes oldest first: a tie or a loss ends a run. */
export function streaks(outcomes: readonly MatchOutcome[]): { current: number; best: number } {
  let current = 0;
  let best = 0;
  for (const o of outcomes) {
    current = o === 'win' ? current + 1 : 0;
    if (current > best) best = current;
  }
  return { current, best };
}
