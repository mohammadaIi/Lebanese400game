/**
 * Phase 5c — achievements (D39): 5 families with bronze · silver · gold tiers and
 * 5 one-off feats. Shared so the server unlocks exactly what the app shows.
 * Ids are stored in the database: never rename one.
 */

export const TIERS = ['bronze', 'silver', 'gold'] as const;
export type Tier = (typeof TIERS)[number];

/** A player's totals over all their completed matches (D39: bots included, as for XP). */
export interface AchievementFacts {
  /** Completed matches (the same count as the profile's games). */
  games: number;
  wins: number;
  /** Longest run of wins in a row (D40). */
  bestStreak: number;
  /** Biggest bid made (not broken) in any round; 0 = none yet. */
  bestBidMade: number;
  /** Times the player played the Ace of Hearts (قص كبة). */
  aceOfHearts: number;
}

export function emptyFacts(): AchievementFacts {
  return { games: 0, wins: 0, bestStreak: 0, bestBidMade: 0, aceOfHearts: 0 };
}

/** Families: a total (or best) that grows over many matches; bronze · silver · gold goals (tunable). */
export const ACHIEVEMENT_FAMILIES = {
  played: { icon: '🃏', fact: 'games', goals: [1, 50, 200] },
  wins: { icon: '🏆', fact: 'wins', goals: [1, 25, 100] },
  streak: { icon: '🔥', fact: 'bestStreak', goals: [3, 5, 10] },
  bigBid: { icon: '🎯', fact: 'bestBidMade', goals: [7, 9, 11] },
  aceOfHearts: { icon: '❤️‍🔥', fact: 'aceOfHearts', goals: [1, 25, 100] },
} as const satisfies Record<string, { icon: string; fact: keyof AchievementFacts; goals: readonly [number, number, number] }>;

export type AchievementFamily = keyof typeof ACHIEVEMENT_FAMILIES;

/** One-off feats, earned in a single match by a player who stayed to the end. */
export const ACHIEVEMENT_FEATS = {
  /** Win without breaking one of your own bids. */
  cleanWin: { icon: '✨' },
  /** Win a match settled by a decisive round. */
  decisiveWin: { icon: '⚔️' },
  /** Win after your team was `ACHIEVEMENT_RULES.comebackPoints`+ behind at the end of a round. */
  comeback: { icon: '🔄' },
  /** Win with a friend as your partner. */
  friendWin: { icon: '🤝' },
  /** Finish a match with four people and no bots. */
  fullTable: { icon: '👥' },
} as const satisfies Record<string, { icon: string }>;

export type AchievementFeat = keyof typeof ACHIEVEMENT_FEATS;

export const ACHIEVEMENT_RULES = {
  /** Comeback: how far behind (team points at the end of a round) the winners must have been. */
  comebackPoints: 15,
} as const;

/** `<family>-<1|2|3>` (bronze, silver, gold) or a feat's name — e.g. `wins-1`, `streak-3`, `cleanWin`. */
export type AchievementId = `${AchievementFamily}-${1 | 2 | 3}` | AchievementFeat;

export interface Achievement {
  id: AchievementId;
  icon: string;
  /** Family badges: their family, tier and goal; feats: null. */
  family: AchievementFamily | null;
  tier: Tier | null;
  goal: number | null;
}

const FAMILY_BADGES: Achievement[] = (Object.keys(ACHIEVEMENT_FAMILIES) as AchievementFamily[]).flatMap((family) =>
  ACHIEVEMENT_FAMILIES[family].goals.map((goal, i) => ({
    id: `${family}-${(i + 1) as 1 | 2 | 3}` as AchievementId,
    icon: ACHIEVEMENT_FAMILIES[family].icon,
    family,
    tier: TIERS[i] as Tier,
    goal,
  })),
);

const FEAT_BADGES: Achievement[] = (Object.keys(ACHIEVEMENT_FEATS) as AchievementFeat[]).map((id) => ({
  id,
  icon: ACHIEVEMENT_FEATS[id].icon,
  family: null,
  tier: null,
  goal: null,
}));

/** All 20 badges, in the order the profile shows them. */
export const ACHIEVEMENTS: readonly Achievement[] = [...FAMILY_BADGES, ...FEAT_BADGES];

const BY_ID = new Map<string, Achievement>(ACHIEVEMENTS.map((a) => [a.id, a]));

export function achievementById(id: string): Achievement | undefined {
  return BY_ID.get(id);
}

export function isAchievementId(id: string): id is AchievementId {
  return BY_ID.has(id);
}

/** Feats of the match that just ended, for one player. */
export type MatchFeats = Partial<Record<AchievementFeat, boolean>>;

/** Every badge these totals and this match's feats reach (already unlocked ones included). */
export function reachedAchievements(facts: AchievementFacts, feats: MatchFeats = {}): AchievementId[] {
  return ACHIEVEMENTS.filter((a) => (a.family ? facts[ACHIEVEMENT_FAMILIES[a.family].fact] >= (a.goal as number) : feats[a.id as AchievementFeat] === true)).map((a) => a.id);
}

/** How far a family badge is, e.g. `{ value: 37, goal: 50 }` (value capped at the goal); feats: null. */
export function progressOf(id: AchievementId, facts: AchievementFacts): { value: number; goal: number } | null {
  const a = BY_ID.get(id);
  if (!a?.family || a.goal === null) return null;
  return { value: Math.min(a.goal, Math.max(0, facts[ACHIEVEMENT_FAMILIES[a.family].fact])), goal: a.goal };
}

export interface UnlockedAchievement {
  id: AchievementId;
  /** ISO time; null when reached by matches played before badges were checked (the date is stored at the next match). */
  at: string | null;
}

/** On a profile: what is unlocked, and the totals behind the progress bars. Public (D39). */
export interface AchievementsView {
  unlocked: UnlockedAchievement[];
  progress: AchievementFacts;
}

/** Stored unlocks plus anything the totals already reach, in catalogue order. */
export function achievementsView(stored: readonly { id: string; at: Date | string }[], facts: AchievementFacts): AchievementsView {
  const at = new Map<string, string>();
  for (const s of stored) if (isAchievementId(s.id)) at.set(s.id, typeof s.at === 'string' ? s.at : s.at.toISOString());
  const reached = new Set<string>([...at.keys(), ...reachedAchievements(facts)]);
  return {
    unlocked: ACHIEVEMENTS.filter((a) => reached.has(a.id)).map((a) => ({ id: a.id, at: at.get(a.id) ?? null })),
    progress: { ...facts },
  };
}
