/**
 * Phase 5c — leaderboards over HTTP (D38).
 *
 * - Any session (guest or account) may look at the boards; the friends board
 *   is for accounts (friends are, D34).
 * - Who is asking comes from the game session token only.
 * - Rows carry public fields only (picture, username, level, wins, games).
 */
import type { FastifyInstance } from 'fastify';
import { type Leaderboard, LeaderboardQuerySchema } from '@l400/shared';
import type { TokenService } from '../auth/tokens';
import type { Store } from '../db/repository';
import type { RankingService } from '../rankings/RankingService';
import { HttpError } from './errors';
import { callerOf } from './session';

export interface RankingRouteDeps {
  tokens: TokenService;
  repo: Store;
  rankings: RankingService;
}

export function registerRankingRoutes(app: FastifyInstance, deps: RankingRouteDeps): void {
  const { tokens, repo, rankings } = deps;

  app.get('/leaderboard', { config: { rateLimit: { max: 60, timeWindow: '1 minute' } } }, async (req): Promise<Leaderboard> => {
    const who = await callerOf(tokens, req);
    const q = LeaderboardQuerySchema.safeParse(req.query ?? {});
    if (!q.success) throw new HttpError(400, 'BAD_REQUEST', 'Invalid leaderboard');
    if (q.data.scope === 'friends') {
      const u = await repo.getUser(who.id);
      if (!u || u.deleted || u.isGuest || !u.username) throw new HttpError(403, 'GUEST_NOT_ALLOWED', 'Create an account to rank with friends');
    }
    return rankings.leaderboard(q.data.period, q.data.scope, who.id);
  });
}
