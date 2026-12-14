/**
 * Phase 5c — badge names and goals as text (D39), for the profile grid, a
 * badge's details and notifications. Kept free of React so it can be tested.
 */
import { type Achievement, ACHIEVEMENT_RULES, type Tier } from '@l400/shared';
import type { TFunction } from 'i18next';

export type BadgeTier = Tier | 'feat';

export function tierOf(a: Achievement): BadgeTier {
  return a.tier ?? 'feat';
}

/** Bronze ★, silver ★★, gold ★★★; feats have none. */
export function starsOf(a: Achievement): number {
  return a.tier === 'bronze' ? 1 : a.tier === 'silver' ? 2 : a.tier === 'gold' ? 3 : 0;
}

/** The family's or the feat's name: "Winner", "Clean sheet". */
export function badgeTitle(t: TFunction, a: Achievement): string {
  return a.family ? t(`achievements.family.${a.family}.name`) : t(`achievements.feat.${a.id}.name`);
}

/** The full name: "Winner · Silver" (a feat: just its name). */
export function badgeName(t: TFunction, a: Achievement): string {
  return a.tier ? t('achievements.withTier', { name: badgeTitle(t, a), tier: t(`achievements.tier.${a.tier}`) }) : badgeTitle(t, a);
}

/** What it takes: "Win 25 matches"; a goal of 1 reads "Win your first match". */
export function badgeGoal(t: TFunction, a: Achievement): string {
  if (!a.family) return t(`achievements.feat.${a.id}.desc`, { n: ACHIEVEMENT_RULES.comebackPoints });
  return a.goal === 1 ? t(`achievements.family.${a.family}.first`) : t(`achievements.family.${a.family}.desc`, { n: a.goal });
}
