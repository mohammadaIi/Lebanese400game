/**
 * Phase 5c — leaderboards (D38).
 *
 * One sorted list per period (this week, this month, all time) is built from
 * the database and kept for a minute; it is dropped as soon as a ranked match
 * is saved, so a finished match shows up at once. The friends board is the
 * same list narrowed to my friends and me, ranked again. Players who switched
 * "Show me in the rankings" off are left out of every board (D42), so the
 * others move up; switching it changes the boards at once.
 *
 * Rows carry public fields only (picture, username, level) — nothing private.
 * Single process, in memory — several servers would share it through Redis (Phase 8).
 */
import {
  assignRanks,
  compareRanked,
  type Leaderboard,
  type LeaderboardRow,
  periodStart,
  type PlayerRanks,
  type PublicUser,
  RANK_PERIODS,
  RANKING,
  type RankedTotals,
  type RankPeriod,
  type RankScope,
} from '@l400/shared';
import type { Store } from '../db/repository';
import { publicUser } from '../http/views';
import type { MatchRecorded } from '../rooms/Room';

type Ranked = RankedTotals & { rank: number };

interface Board {
  builtAt: number;
  since: Date | null;
  rows: Ranked[];
  byUser: Map<string, Ranked>;
}

export interface RankingDeps {
  repo: Store;
  clock?: { now(): number };
  /** How long a board is kept (default 60 s). */
  ttlMs?: number;
}

export class RankingService {
  private readonly now: () => number;
  private readonly ttlMs: number;
  private readonly boards = new Map<RankPeriod, { since: number | null; builtAt: number; board: Promise<Board> }>();

  constructor(private readonly deps: RankingDeps) {
    this.now = deps.clock ? () => deps.clock!.now() : Date.now;
    this.ttlMs = deps.ttlMs ?? 60_000;
  }

  /** The board for a period and scope, with my own row (none while I'm hidden from the rankings, D42). */
  async leaderboard(period: RankPeriod, scope: RankScope, viewerId: string): Promise<Leaderboard> {
    const [board, settings] = await Promise.all([this.board(period), this.deps.repo.getSettings(viewerId)]);
    let list: Ranked[] = board.rows;
    if (scope === 'friends') {
      const mine = new Set([viewerId, ...(await this.deps.repo.friendIds(viewerId))]);
      list = assignRanks(board.rows.filter((r) => mine.has(r.userId)));
    }
    const top = list.slice(0, RANKING.top);
    const me = list.find((r) => r.userId === viewerId) ?? null;
    const people = await this.people([...top, ...(me ? [me] : [])].map((r) => r.userId));
    const row = (r: Ranked): LeaderboardRow | null => {
      const user = people.get(r.userId);
      return user ? { rank: r.rank, user, wins: r.wins, games: r.games } : null;
    };
    return {
      period,
      scope,
      since: board.since?.toISOString() ?? null,
      rows: top.flatMap((r) => row(r) ?? []),
      me: me ? row(me) : null,
      total: list.length,
      hidden: !settings.privacy.rankings,
    };
  }

  /** A player's rank on each board (everyone); null where they are not ranked. */
  async ranksOf(userId: string): Promise<PlayerRanks> {
    const out = {} as PlayerRanks;
    for (const p of RANK_PERIODS) out[p] = (await this.board(p)).byUser.get(userId)?.rank ?? null;
    return out;
  }

  /** D42 — a player switched "Show me in the rankings": rebuild the boards on the next look. */
  settingsChanged(): void {
    this.boards.clear();
  }

  /** A ranked match (another human at the table, D32) was saved: rebuild the boards on the next look. */
  matchRecorded = (m: MatchRecorded): void => {
    if (m.status === 'completed' && m.result && m.humans.length >= 2) this.boards.clear();
  };

  private board(period: RankPeriod): Promise<Board> {
    const now = this.now();
    const since = periodStart(period, new Date(now));
    const key = since ? since.getTime() : null;
    const hit = this.boards.get(period);
    if (hit && hit.since === key && now - hit.builtAt < this.ttlMs) return hit.board;
    const board = this.build(since, now);
    this.boards.set(period, { since: key, builtAt: now, board });
    board.catch(() => {
      if (this.boards.get(period)?.board === board) this.boards.delete(period); // try again next time
    });
    return board;
  }

  private async build(since: Date | null, builtAt: number): Promise<Board> {
    const rows = assignRanks((await this.deps.repo.rankedTotals(since)).sort(compareRanked));
    return { builtAt, since, rows, byUser: new Map(rows.map((r) => [r.userId, r])) };
  }

  /** Current public info; accounts deleted since the board was built are left out. */
  private async people(ids: string[]): Promise<Map<string, PublicUser>> {
    const users = await this.deps.repo.getUsers([...new Set(ids)]);
    return new Map(users.filter((u) => !u.deleted && !u.isGuest && u.username).map((u) => [u.id, publicUser(u)]));
  }
}
