import { describe, expect, it } from 'vitest';
import {
  ACHIEVEMENTS,
  achievementById,
  achievementsView,
  assignRanks,
  compareRanked,
  emptyFacts,
  isAchievementId,
  LeaderboardQuerySchema,
  NOTIFICATION_KINDS,
  periodStart,
  progressOf,
  reachedAchievements,
  streaks,
} from '../src';

describe('achievements (D39)', () => {
  it('has 20 badges: 5 families × bronze · silver · gold, and 5 feats', () => {
    expect(ACHIEVEMENTS).toHaveLength(20);
    expect(new Set(ACHIEVEMENTS.map((a) => a.id)).size).toBe(20);
    const families = ACHIEVEMENTS.filter((a) => a.family);
    expect(families).toHaveLength(15);
    for (const a of families) expect(a.id).toMatch(/^[a-zA-Z]+-[123]$/);
    // each family's goals grow with the tier
    for (const f of ['played', 'wins', 'streak', 'bigBid', 'aceOfHearts']) {
      const goals = [1, 2, 3].map((t) => achievementById(`${f}-${t}`)?.goal ?? NaN);
      expect(goals[0]! < goals[1]! && goals[1]! < goals[2]!).toBe(true);
      expect([1, 2, 3].map((t) => achievementById(`${f}-${t}`)?.tier)).toEqual(['bronze', 'silver', 'gold']);
    }
    expect(ACHIEVEMENTS.filter((a) => !a.family).map((a) => a.id)).toEqual(['cleanWin', 'decisiveWin', 'comeback', 'friendWin', 'fullTable']);
    expect(isAchievementId('wins-1')).toBe(true);
    expect(isAchievementId('wins-4')).toBe(false);
    expect(NOTIFICATION_KINDS).toContain('achievement');
  });

  it('the catalogue goals match the owner-facing table', () => {
    const goals = (f: string) => [1, 2, 3].map((t) => achievementById(`${f}-${t}`)?.goal);
    expect(goals('played')).toEqual([1, 50, 200]);
    expect(goals('wins')).toEqual([1, 25, 100]);
    expect(goals('streak')).toEqual([3, 5, 10]);
    expect(goals('bigBid')).toEqual([7, 9, 11]);
    expect(goals('aceOfHearts')).toEqual([1, 25, 100]);
  });

  it('reaches a family badge at its goal, and a feat only in the match that earned it', () => {
    expect(reachedAchievements(emptyFacts())).toEqual([]);
    expect(reachedAchievements({ ...emptyFacts(), games: 1 })).toEqual(['played-1']);
    expect(reachedAchievements({ ...emptyFacts(), games: 49 })).toEqual(['played-1']);
    expect(reachedAchievements({ ...emptyFacts(), games: 50, wins: 25 })).toEqual(['played-1', 'played-2', 'wins-1', 'wins-2']);
    expect(reachedAchievements({ ...emptyFacts(), bestStreak: 10 })).toEqual(['streak-1', 'streak-2', 'streak-3']);
    expect(reachedAchievements({ ...emptyFacts(), bestBidMade: 9 })).toEqual(['bigBid-1', 'bigBid-2']);
    expect(reachedAchievements({ ...emptyFacts(), bestBidMade: 6 })).toEqual([]);
    expect(reachedAchievements({ ...emptyFacts(), aceOfHearts: 100 })).toEqual(['aceOfHearts-1', 'aceOfHearts-2', 'aceOfHearts-3']);
    expect(reachedAchievements(emptyFacts(), { cleanWin: true, friendWin: false, fullTable: true })).toEqual(['cleanWin', 'fullTable']);
  });

  it('progress toward a family badge, capped at its goal; feats have none', () => {
    const facts = { ...emptyFacts(), games: 37, wins: 130 };
    expect(progressOf('played-2', facts)).toEqual({ value: 37, goal: 50 });
    expect(progressOf('wins-3', facts)).toEqual({ value: 100, goal: 100 });
    expect(progressOf('comeback', facts)).toBeNull();
  });

  it('a profile shows stored badges with their dates and anything the totals already reach, in catalogue order', () => {
    const at = new Date('2026-12-09T20:00:00Z');
    const view = achievementsView(
      [
        { id: 'cleanWin', at },
        { id: 'wins-1', at },
        { id: 'retired-badge', at },
      ],
      { ...emptyFacts(), games: 3, wins: 1 },
    );
    expect(view.unlocked).toEqual([
      { id: 'played-1', at: null },
      { id: 'wins-1', at: at.toISOString() },
      { id: 'cleanWin', at: at.toISOString() },
    ]);
    expect(view.progress.games).toBe(3);
  });
});

describe('rankings (D38)', () => {
  it('weeks start on Monday 00:00 and months on the 1st, Beirut time (UTC+2 in winter)', () => {
    const now = new Date('2026-12-10T12:00:00Z'); // Thursday
    expect(periodStart('week', now)?.toISOString()).toBe('2026-12-06T22:00:00.000Z');
    expect(periodStart('month', now)?.toISOString()).toBe('2026-11-30T22:00:00.000Z');
    expect(periodStart('all', now)).toBeNull();
    // around Monday's midnight in Beirut
    expect(periodStart('week', new Date('2026-12-06T22:30:00Z'))?.toISOString()).toBe('2026-12-06T22:00:00.000Z');
    expect(periodStart('week', new Date('2026-12-06T21:59:00Z'))?.toISOString()).toBe('2026-11-29T22:00:00.000Z');
    // a week can start in the month before
    expect(periodStart('week', new Date('2027-01-01T10:00:00Z'))?.toISOString()).toBe('2026-12-27T22:00:00.000Z');
  });

  it('follows daylight saving (UTC+3 in summer, the switch on the last Sunday of March)', () => {
    expect(periodStart('week', new Date('2026-07-15T12:00:00Z'))?.toISOString()).toBe('2026-07-12T21:00:00.000Z');
    expect(periodStart('month', new Date('2026-07-15T12:00:00Z'))?.toISOString()).toBe('2026-06-30T21:00:00.000Z');
    // Sunday 29 March 2026 is the switch day: that week began in winter time
    expect(periodStart('week', new Date('2026-03-29T12:00:00Z'))?.toISOString()).toBe('2026-03-22T22:00:00.000Z');
    // the next Monday is in summer time
    expect(periodStart('week', new Date('2026-03-30T10:00:00Z'))?.toISOString()).toBe('2026-03-29T21:00:00.000Z');
    // October: the month began in summer time, the week after the switch in winter time
    expect(periodStart('month', new Date('2026-10-28T10:00:00Z'))?.toISOString()).toBe('2026-09-30T21:00:00.000Z');
    expect(periodStart('week', new Date('2026-10-28T10:00:00Z'))?.toISOString()).toBe('2026-10-25T22:00:00.000Z');
  });

  it('orders by wins, then fewer games, then username; equal wins and games share a rank (1, 2, 2, 4)', () => {
    const rows = [
      { userId: 'e', username: 'Zed', wins: 1, games: 1 },
      { userId: 'b', username: 'nour', wins: 3, games: 4 },
      { userId: 'a', username: 'Karim', wins: 5, games: 6 },
      { userId: 'd', username: 'ali', wins: 3, games: 5 },
      { userId: 'c', username: 'Hala', wins: 3, games: 4 },
    ].sort(compareRanked);
    expect(rows.map((r) => r.username)).toEqual(['Karim', 'Hala', 'nour', 'ali', 'Zed']);
    expect(assignRanks(rows).map((r) => r.rank)).toEqual([1, 2, 2, 4, 5]);
    expect(assignRanks([])).toEqual([]);
  });

  it('the leaderboard query: this week for everyone by default; nothing else accepted', () => {
    expect(LeaderboardQuerySchema.parse({})).toEqual({ period: 'week', scope: 'all' });
    expect(LeaderboardQuerySchema.parse({ period: 'all', scope: 'friends' })).toEqual({ period: 'all', scope: 'friends' });
    expect(LeaderboardQuerySchema.safeParse({ period: 'year' }).success).toBe(false);
    expect(LeaderboardQuerySchema.safeParse({ period: 'week', limit: '1000' }).success).toBe(false);
  });
});

describe('win streaks (D40)', () => {
  it('a tie or a loss ends a run', () => {
    expect(streaks([])).toEqual({ current: 0, best: 0 });
    expect(streaks(['win', 'win', 'loss', 'win', 'win', 'win', 'tie'])).toEqual({ current: 0, best: 3 });
    expect(streaks(['loss', 'win', 'win'])).toEqual({ current: 2, best: 2 });
  });
});
