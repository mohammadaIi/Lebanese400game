/**
 * Phase 5b — friends, online status, invitations and notifications (D34–D37),
 * shared by the server, the web app and (later) the mobile apps.
 */
import { z } from 'zod';
import { type MatchOutcome, type PublicUser, usernameKey } from './accounts';
import type { AchievementId } from './achievements';

/** D34, D36, D37 limits (tunable). */
export const SOCIAL_LIMITS = {
  /** Friends per player. */
  friends: 200,
  /** Sent requests still waiting for an answer. */
  outgoingRequests: 50,
  /** New friend requests a player may send per hour. */
  requestsPerHour: 30,
  /** Letters needed before searching. */
  searchMin: 2,
  searchResults: 10,
  /** Notifications kept per player (older ones are dropped). */
  notificationsKept: 100,
  /** At most one invitation per friend per room in this time. */
  inviteCooldownMs: 60_000,
} as const;

// ---------------------------------------------------------------------------
// Online status (D35) — friends only, never a room code
// ---------------------------------------------------------------------------

export const PRESENCE_STATUSES = ['playing', 'lobby', 'watching', 'online', 'offline'] as const;
export type PresenceStatus = (typeof PRESENCE_STATUSES)[number];

/** Online friends first (playing, in a lobby, watching, online), then offline; then by name. */
export function sortFriends<T extends { user: { displayName: string }; status: PresenceStatus }>(list: readonly T[]): T[] {
  const rank = (s: PresenceStatus) => PRESENCE_STATUSES.indexOf(s);
  return [...list].sort((a, b) => rank(a.status) - rank(b.status) || a.user.displayName.localeCompare(b.user.displayName));
}

// ---------------------------------------------------------------------------
// Friends (D34)
// ---------------------------------------------------------------------------

/** How another player relates to me. */
export type Relation = 'self' | 'friend' | 'incoming' | 'outgoing' | 'none';

export interface Friend {
  user: PublicUser;
  status: PresenceStatus;
  /** When we became friends (ISO). */
  since: string;
}

export interface FriendRequest {
  user: PublicUser;
  /** When the request was sent (ISO). */
  at: string;
}

/** GET /friends */
export interface FriendsOverview {
  friends: Friend[];
  /** Requests waiting for my answer. */
  incoming: FriendRequest[];
  /** My requests waiting for theirs. */
  outgoing: FriendRequest[];
}

/** GET /friends/search?q= — public fields only. */
export interface PlayerSearchResult {
  user: PublicUser;
  relation: Relation;
}

/** POST /friends/requests → `friends` when they had already asked me (both asked: friends at once). */
export interface SendRequestResult {
  status: 'sent' | 'friends';
}

export const SendFriendRequestSchema = z.object({ userId: z.string().uuid() }).strict();

/**
 * The search form of what was typed, or null when it is too short: look-alikes match
 * (D31 — «أحمد» finds «احمد»), and anything that cannot be part of a username is dropped.
 */
export function searchPrefix(q: string): string | null {
  const key = usernameKey(q.slice(0, 60)).replace(/[^a-z0-9_ء-غف-ي٠-٩ٮ-ۓ۰-۹]/g, '');
  return key.length >= SOCIAL_LIMITS.searchMin ? key.slice(0, 20) : null;
}

// ---------------------------------------------------------------------------
// Notifications (D37)
// ---------------------------------------------------------------------------

export const NOTIFICATION_KINDS = ['friendRequest', 'friendAccepted', 'roomInvite', 'gameInvite', 'matchResult', 'levelUp', 'welcome', 'achievement'] as const;
export type NotificationKind = (typeof NOTIFICATION_KINDS)[number];

export type NotificationBody =
  /** Someone asked to be my friend — Accept / Reject. */
  | { kind: 'friendRequest'; from: PublicUser }
  /** My request was accepted. */
  | { kind: 'friendAccepted'; by: PublicUser }
  /** A friend in a lobby invites me to play — Join. */
  | { kind: 'roomInvite'; from: PublicUser; code: string }
  /** A friend in a match invites me to watch — Watch (the owner still approves, D7). */
  | { kind: 'gameInvite'; from: PublicUser; code: string }
  /** A match I was not at the table for ended (I left, or was away). */
  | { kind: 'matchResult'; matchId: string; result: MatchOutcome; left: boolean; team: 0 | 1; teamScores: [number, number]; xp: number }
  | { kind: 'levelUp'; level: number }
  /** A new account; `keptGuest` when the guest's matches and XP came along (D30). */
  | { kind: 'welcome'; keptGuest: boolean }
  /** Badges unlocked by a match (D39) — one notification per match, in catalogue order. */
  | { kind: 'achievement'; ids: AchievementId[]; matchId: string };

export type AppNotification = NotificationBody & {
  id: string;
  /** ISO time. */
  at: string;
  read: boolean;
};

/** GET /notifications — the latest ones (at most SOCIAL_LIMITS.notificationsKept). */
export interface NotificationList {
  items: AppNotification[];
  unread: number;
}

/** Notifications that carry an action (accept, join, watch). */
export function isActionable(n: NotificationBody): boolean {
  return n.kind === 'friendRequest' || n.kind === 'roomInvite' || n.kind === 'gameInvite';
}
