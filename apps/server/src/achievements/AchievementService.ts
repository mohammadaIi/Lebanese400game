/**
 * Phase 5c — badges (D39).
 *
 * When a completed match is saved, every human who stayed to the end is checked
 * against the shared catalogue: totals over all their finished matches plus
 * this match's feats. New badges are stored once (with the match and date) and
 * announced in ONE notification (D37). Leaving a match earns nothing from it.
 */
import { ACHIEVEMENTS, type AchievementId, type MatchFeats, type NotificationBody, reachedAchievements } from '@l400/shared';
import type { Store } from '../db/repository';
import type { Logger, MatchRecorded } from '../rooms/Room';

export interface AchievementDeps {
  repo: Store;
  /** Stores and pushes a notification (SocialHub.notify). */
  notify: (userId: string, body: NotificationBody) => Promise<unknown>;
  clock?: { now(): number };
  log?: Logger;
}

export class AchievementService {
  private readonly now: () => number;

  constructor(private readonly deps: AchievementDeps) {
    this.now = deps.clock ? () => deps.clock!.now() : Date.now;
  }

  /** A match was saved. Resolves once every player's badges are stored and announced. */
  matchRecorded = (m: MatchRecorded): Promise<void> => {
    const result = m.result;
    if (m.status !== 'completed' || !result) return Promise.resolve();
    const at = new Date(this.now());
    return (async () => {
      for (const h of m.humans) {
        if (h.left) continue; // D39: a player who left earns nothing from this match
        try {
          const feats: MatchFeats = { ...h.feats };
          const won = result.outcome === 'win' && result.winningTeam === h.team;
          if (won && h.partnerId) feats.friendWin = await this.deps.repo.areFriends(h.userId, h.partnerId);
          const facts = await this.deps.repo.achievementFacts(h.userId);
          const fresh = new Set(await this.deps.repo.unlockAchievements(h.userId, reachedAchievements(facts, feats), m.matchId, at));
          if (fresh.size === 0) continue;
          const ids: AchievementId[] = ACHIEVEMENTS.filter((a) => fresh.has(a.id)).map((a) => a.id);
          await this.deps.notify(h.userId, { kind: 'achievement', ids, matchId: m.matchId });
        } catch (err) {
          this.deps.log?.error({ err, userId: h.userId, matchId: m.matchId }, 'could not check badges');
        }
      }
    })();
  };
}
