/**
 * Phase 5a — accounts and profiles, shared by the server, the web app and
 * (later) the mobile apps. Decisions D29–D33.
 */
import { z } from 'zod';
import type { AchievementsView } from './achievements';
import type { PlayerRanks } from './rankings';

// ---------------------------------------------------------------------------
// Usernames (D31): unique, Arabic or English, they are the public player ID
// ---------------------------------------------------------------------------

export const USERNAME_MIN = 3;
export const USERNAME_MAX = 20;

/** Arabic short vowels, shadda, sukun, Quranic marks — ignored when comparing names. */
const ARABIC_MARKS = /[ؐ-ًؚ-ٰٟۖ-ۭ]/g;
const TATWEEL = /ـ/g;
/** After normalising: a–z, Arabic letters, Western / Arabic-Indic / Persian digits, underscore. */
const ALLOWED = /^[a-z0-9_ء-غف-ي٠-٩ٮ-ۓ۰-۹]+$/;

const RESERVED = new Set(
  [
    'admin', 'administrator', 'support', 'help', 'bot', 'bots', 'guest', 'system', 'moderator', 'mod',
    'lebanese400', 'l400', 'owner', 'root', 'null', 'undefined', 'deleted', 'me', 'official',
    'ادمن', 'الادارة', 'الدعم', 'دعم', 'بوت', 'ضيف', 'مشرف', 'محذوف',
  ].map((n) => usernameKey(n)),
);

/** The form used to compare names: «مُحمّد», «محمـد» and «محمد» are the same name; so are «Ali» and «ALI». */
export function usernameKey(name: string): string {
  return name
    .normalize('NFKC')
    .trim()
    .replace(ARABIC_MARKS, '')
    .replace(TATWEEL, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .toLowerCase();
}

export type UsernameProblem = 'length' | 'chars' | 'reserved';

/** Checks a chosen username; returns the name to store and its comparison key. */
export function checkUsername(raw: string): { ok: true; username: string; key: string } | { ok: false; problem: UsernameProblem } {
  const username = raw.normalize('NFKC').trim();
  const key = usernameKey(username);
  if (key.length < USERNAME_MIN || key.length > USERNAME_MAX || username.length > USERNAME_MAX * 2) return { ok: false, problem: 'length' };
  if (!ALLOWED.test(key)) return { ok: false, problem: 'chars' };
  if (RESERVED.has(key)) return { ok: false, problem: 'reserved' };
  return { ok: true, username, key };
}

export const UsernameSchema = z
  .string()
  .max(USERNAME_MAX * 2)
  .refine((v) => checkUsername(v).ok, { message: 'Invalid username' });

/** A fair first suggestion from a Google name, an email or a guest name (may still be taken). */
export function suggestUsername(source: string): string {
  const cleaned = usernameKey(source.split('@')[0] ?? '')
    .replace(/[\s.\-]+/g, '_')
    .replace(/[^a-z0-9_ء-غف-ي٠-٩ٮ-ۓ۰-۹]/g, '')
    .slice(0, USERNAME_MAX);
  return cleaned.length >= USERNAME_MIN ? cleaned : `player_${Math.floor(1000 + Math.random() * 9000)}`;
}

// ---------------------------------------------------------------------------
// Avatars (D27, D33): 12 preset characters, or a photo for accounts
// ---------------------------------------------------------------------------

export const AVATAR_PRESETS = ['tarboosh', 'cedar', 'coffee', 'shades', 'hijab', 'curls', 'teta', 'jeddo', 'cat', 'sun', 'cards', 'crown'] as const;
export type AvatarPreset = (typeof AVATAR_PRESETS)[number];

/** Stored avatar: `preset:<id>` or `photo:<version>` (the photo itself is served by the game server). */
export type AvatarRef = `preset:${AvatarPreset}` | `photo:${number}`;

export const AvatarPresetRefSchema = z
  .string()
  .regex(/^preset:[a-z]+$/)
  .refine((v) => (AVATAR_PRESETS as readonly string[]).includes(v.slice('preset:'.length)), { message: 'Unknown avatar' });

/**
 * The bots (the server seats them in this order) and their characters: one each, so no
 * two bots at a table look alike.
 */
export const BOTS = [
  { name: 'Karim', preset: 'tarboosh' },
  { name: 'Maya', preset: 'curls' },
  { name: 'Nadim', preset: 'shades' },
  { name: 'Rana', preset: 'hijab' },
  { name: 'Ziad', preset: 'coffee' },
  { name: 'Lina', preset: 'sun' },
  { name: 'Sami', preset: 'cedar' },
  { name: 'Hala', preset: 'cat' },
] as const satisfies readonly { name: string; preset: AvatarPreset }[];

/** A bot's character: its own one, or (for any other name) one picked from the name. */
export function botPreset(name: string): AvatarPreset {
  const known = BOTS.find((b) => b.name === name);
  if (known) return known.preset;
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return AVATAR_PRESETS[h % AVATAR_PRESETS.length]!;
}

export function parseAvatar(ref: string | null | undefined): { kind: 'preset'; preset: AvatarPreset } | { kind: 'photo'; version: number } | null {
  if (!ref) return null;
  if (ref.startsWith('preset:')) {
    const id = ref.slice(7);
    return (AVATAR_PRESETS as readonly string[]).includes(id) ? { kind: 'preset', preset: id as AvatarPreset } : null;
  }
  if (ref.startsWith('photo:')) {
    const v = Number(ref.slice(6));
    return Number.isInteger(v) && v > 0 ? { kind: 'photo', version: v } : null;
  }
  return null;
}

/** Photos: square JPEG/PNG/WebP made in the app (256 px), at most this many bytes. */
export const PHOTO_MAX_BYTES = 200 * 1024;
export const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;

// ---------------------------------------------------------------------------
// XP and levels (D9 placeholder, D33 numbers — tunable)
// ---------------------------------------------------------------------------

export const XP = { win: 100, tie: 50, loss: 25, madeBid: 10 } as const;

export type MatchOutcome = 'win' | 'tie' | 'loss';

/** XP for one finished match. Leaving mid-match earns nothing (and counts as a loss). */
export function matchXp(outcome: MatchOutcome, bidsMade: number, left: boolean): number {
  if (left) return 0;
  return XP[outcome] + Math.max(0, bidsMade) * XP.madeBid;
}

/** Level L needs 50·L·(L−1) XP in total: level 2 at 100, level 3 at 300, level 5 at 1000. */
export function levelFor(xp: number): { level: number; into: number; span: number } {
  const x = Math.max(0, Math.floor(xp));
  let level = Math.floor((1 + Math.sqrt(1 + (4 * x) / 50)) / 2);
  while (50 * (level + 1) * level <= x) level += 1; // guard against rounding
  while (level > 1 && 50 * level * (level - 1) > x) level -= 1;
  const start = 50 * level * (level - 1);
  return { level, into: x - start, span: 100 * level };
}

// ---------------------------------------------------------------------------
// HTTP API (game server)
// ---------------------------------------------------------------------------

export interface PublicUser {
  id: string;
  /** Unique public name (accounts); null for guests. */
  username: string | null;
  /** Username for accounts, the chosen name for guests. */
  displayName: string;
  avatar: string | null;
  xp: number;
  level: number;
  isGuest: boolean;
}

/** Only ever sent to the player themselves. */
export interface Me extends PublicUser {
  email: string | null;
}

export interface PlayerRef {
  displayName: string;
  username: string | null;
  avatar: string | null;
  userId: string | null;
  isBot: boolean;
  /** The account was deleted — shown as "Deleted player". */
  deleted: boolean;
}

export interface PlayerStats {
  games: number;
  wins: number;
  losses: number;
  ties: number;
  /** 0–100, rounded. */
  winRate: number;
  bidsMade: number;
  bidsBroken: number;
  /** 0–100, rounded: made ÷ all bids (D40). */
  bidRate: number;
  /** Wins in a row up to the latest match, and the longest run (D40). */
  streak: number;
  bestStreak: number;
}

export interface MatchSummary {
  matchId: string;
  endedAt: string;
  result: MatchOutcome;
  /** Left on purpose (D6) — counts as a loss, no XP (D33). */
  left: boolean;
  team: 0 | 1;
  teamScores: [number, number];
  myScore: number;
  bidsMade: number;
  bidsBroken: number;
  xp: number;
  roundsPlayed: number;
  partner: PlayerRef | null;
  opponents: PlayerRef[];
}

export interface PublicProfile {
  user: PublicUser;
  stats: PlayerStats;
  recent: MatchSummary[];
  /** Badges and progress (D39). */
  achievements: AchievementsView;
  /** Rank on each board (D38); null for guests, who are not listed, and for players hidden from the rankings (D42). */
  ranks: PlayerRanks | null;
  /** D42 — false when the player takes no friend requests (and always for guests). */
  acceptsRequests: boolean;
}

export interface SessionResponse {
  token: string;
  user: Me;
  /** First sign-in: the player still has to choose a username. */
  needsUsername: boolean;
}

export const SessionRequestSchema = z
  .object({
    /** Supabase access token. */
    accessToken: z.string().min(16).max(8192),
    /** The device's guest session, if any — that guest becomes the account (D30). */
    guestToken: z.string().max(2048).optional(),
  })
  .strict();

export const UpdateMeSchema = z
  .object({ username: UsernameSchema.optional(), avatar: AvatarPresetRefSchema.optional() })
  .strict()
  .refine((v) => v.username !== undefined || v.avatar !== undefined, { message: 'Nothing to change' });
