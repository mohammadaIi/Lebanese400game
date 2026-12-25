/**
 * Lebanese 400 client ⇄ server protocol (Socket.IO).
 *
 * Every client → server message is validated with the zod schema below.
 * Every message is sent with an acknowledgement callback that receives an `Ack`.
 *
 * Security notes:
 * - Game actions never carry a seat: the server derives the seat from the
 *   authenticated user, so nobody can act for another seat.
 * - `seq` must equal the current match sequence number; stale/replayed
 *   actions are rejected.
 * - Server → client game payloads contain only a redacted MatchView.
 */
import { z } from 'zod';
import type { ExpectedActor, MatchView, Seat, ViewEvent } from '@l400/engine';
import type { AccountSettings } from './settings';
import type { AppNotification, PresenceStatus } from './social';
import { STICKER_IDS, type StickerId } from './stickers';

// ---------------------------------------------------------------------------
// Primitives
// ---------------------------------------------------------------------------

/** Room codes avoid look-alike characters (no I, L, O, 0, 1). */
export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const ROOM_CODE_LENGTH = 6;

export const RoomCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[ABCDEFGHJKMNPQRSTUVWXYZ2-9]{6}$/, 'Invalid room code');

export const SeatSchema = z
  .number()
  .int()
  .min(0)
  .max(3)
  .transform((n) => n as Seat);

export const UserIdSchema = z.string().uuid();

/** 2–20 visible characters (Arabic or Latin), no control characters. */
export const DisplayNameSchema = z
  .string()
  .trim()
  .min(2, 'Name too short')
  .max(20, 'Name too long')
  .regex(/^[^\p{C}]+$/u, 'Invalid characters');

// ---------------------------------------------------------------------------
// Client → server
// ---------------------------------------------------------------------------

export const ClientActionSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('deal') }).strict(),
  z.object({ type: z.literal('bid'), amount: z.number().int() }).strict(),
  z.object({ type: z.literal('play'), cardId: z.string().min(2).max(3) }).strict(),
  z.object({ type: z.literal('decideTie'), decision: z.enum(['decisive', 'tie']) }).strict(),
]);
export type ClientAction = z.infer<typeof ClientActionSchema>;

const empty = z.object({}).strict();

export const C2S = {
  'room:create': empty,
  'room:join': z.object({ code: RoomCodeSchema }).strict(),
  /** Owner must name a new owner when another human is present (D12). */
  'room:leave': z.object({ newOwnerUserId: UserIdSchema.optional() }).strict(),
  'room:ready': z.object({ ready: z.boolean() }).strict(),
  'room:addBot': z.object({ seat: SeatSchema }).strict(),
  'room:removeBot': z.object({ seat: SeatSchema }).strict(),
  'room:fillBots': empty,
  'room:kick': z.object({ seat: SeatSchema }).strict(),
  'room:lock': z.object({ locked: z.boolean() }).strict(),
  'room:swapSeats': z.object({ a: SeatSchema, b: SeatSchema }).strict(),
  'room:transferOwner': z.object({ userId: UserIdSchema }).strict(),
  'room:start': empty,
  'spectate:request': z.object({ code: RoomCodeSchema }).strict(),
  'spectate:decide': z.object({ userId: UserIdSchema, approve: z.boolean() }).strict(),
  'spectate:leave': empty,
  'game:action': z.object({ seq: z.number().int().nonnegative(), action: ClientActionSchema }).strict(),
  /** D28 — room owner only, during a match: start the match over with the same seats. */
  'game:restart': empty,
  /** D26 — players only; at most one every 3 s. */
  'game:sticker': z.object({ stickerId: z.enum(STICKER_IDS) }).strict(),
  /** Returns the room the user is still seated in, if any (for reconnecting after an app restart). */
  'me:activeRoom': empty,
  /** D36 — a seated player invites a friend: to play (lobby) or to watch (match). */
  'room:invite': z.object({ userId: UserIdSchema }).strict(),
  /** D53 — the game is on screen (app in front, browser tab shown) or not: push goes only where it is not. */
  'client:screen': z.object({ onScreen: z.boolean() }).strict(),
} as const;

export type C2SEvent = keyof typeof C2S;
export type C2SPayload<E extends C2SEvent> = z.input<(typeof C2S)[E]>;
export type C2SParsed<E extends C2SEvent> = z.output<(typeof C2S)[E]>;

export function parseC2S<E extends C2SEvent>(
  event: E,
  payload: unknown,
): { ok: true; data: C2SParsed<E> } | { ok: false; message: string } {
  const r = C2S[event].safeParse(payload ?? {});
  if (r.success) return { ok: true, data: r.data as C2SParsed<E> };
  return { ok: false, message: r.error.issues.map((i) => `${i.path.join('.') || 'payload'}: ${i.message}`).join('; ') };
}

// ---------------------------------------------------------------------------
// Errors & acknowledgements
// ---------------------------------------------------------------------------

export const ERROR_CODES = [
  // transport / validation
  'UNAUTHENTICATED',
  'BAD_REQUEST',
  'RATE_LIMITED',
  'INTERNAL',
  // rooms
  'ROOM_NOT_FOUND',
  'ROOM_FULL',
  'ROOM_LOCKED',
  'ROOM_CLOSED',
  'MATCH_IN_PROGRESS',
  'NOT_IN_ROOM',
  'NOT_OWNER',
  'NOT_IN_LOBBY',
  'NOT_PLAYING',
  'SEAT_OCCUPIED',
  'SEAT_EMPTY',
  'NOT_A_BOT',
  'NOT_READY',
  'SEATS_NOT_FILLED',
  'KICKED',
  'LEFT_MATCH',
  'NEW_OWNER_REQUIRED',
  'INVALID_NEW_OWNER',
  'ALREADY_SEATED',
  'SPECTATORS_FULL',
  'NO_SUCH_REQUEST',
  'NOT_A_PLAYER',
  'BOT_CONTROLLED',
  'STALE_SEQ',
  // accounts (Phase 5a)
  'ACCOUNTS_DISABLED',
  'USERNAME_TAKEN',
  'USERNAME_INVALID',
  'GUEST_NOT_ALLOWED',
  'PHOTO_INVALID',
  'NOT_FOUND',
  // friends & invitations (Phase 5b)
  'NOT_FRIENDS',
  'FRIENDS_FULL',
  'TOO_MANY_REQUESTS',
  'ALREADY_IN_ROOM',
  // privacy settings (Phase 5d, D42)
  'INVITES_OFF',
  'REQUESTS_OFF',
  // push notifications (Phase 6c, D53)
  'PUSH_OFF',
  // engine (see @l400/engine ErrorCode)
  'WRONG_PHASE',
  'NOT_YOUR_TURN',
  'NOT_DEALER',
  'INVALID_SEAT',
  'INVALID_BID',
  'UNKNOWN_CARD',
  'CARD_NOT_IN_HAND',
  'MUST_FOLLOW_SUIT',
  'INVALID_DECISION',
  'RNG_REQUIRED',
  'INVALID_ACTION',
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];

export interface ApiError {
  code: ErrorCode;
  message: string;
}

export type Ack<T = unknown> = { ok: true; data: T } | { ok: false; error: ApiError };

// ---------------------------------------------------------------------------
// Server → client
// ---------------------------------------------------------------------------

export type RoomStatus = 'lobby' | 'playing' | 'finished' | 'abandoned' | 'closed';

export type SeatOccupantInfo =
  | { kind: 'empty' }
  | { kind: 'bot'; name: string }
  | {
      kind: 'human';
      userId: string;
      displayName: string;
      /** `preset:<id>` or `photo:<version>` (D27, D33); null = initials. */
      avatar: string | null;
      ready: boolean;
      connected: boolean;
      /** 'bot' while a bot is playing this seat (disconnected or left). */
      control: 'human' | 'bot';
      /** Left the match on purpose (D6) — a bot plays the seat until the end. */
      left: boolean;
    };

export interface SeatInfo {
  seat: Seat;
  occupant: SeatOccupantInfo;
}

export interface SpectatorInfo {
  userId: string;
  displayName: string;
}

export interface PendingSpectatorInfo extends SpectatorInfo {
  expiresAt: number;
}

export type YourRole = 'player' | 'spectator' | 'pendingSpectator' | 'none';

export interface RoomSnapshot {
  code: string;
  inviteUrl: string;
  ownerUserId: string;
  locked: boolean;
  status: RoomStatus;
  seats: SeatInfo[];
  spectators: SpectatorInfo[];
  /** Only sent to the room owner. */
  pendingSpectators: PendingSpectatorInfo[];
  matchId: string | null;
  /** True while no human player is connected (the match is paused). */
  paused: boolean;
  /** D23: spectators watch this many ms behind the live game. */
  spectatorDelayMs: number;
  you: { userId: string; role: YourRole; seat: Seat | null; isOwner: boolean };
}

export interface TurnTimer {
  actor: ExpectedActor;
  /** Epoch ms when the turn effectively starts (after the trick/round pause). */
  startsAt: number;
  /** Epoch ms when the timer runs out. */
  deadline: number;
}

export interface GameSnapshot {
  /** The match this snapshot belongs to — a new id means the owner restarted the match (D28). */
  matchId: string;
  /** Display name of the owner who restarted this match, or null for a match started from the lobby. */
  restartedBy: string | null;
  /** Redacted for the recipient: players see only their own hand; spectators see all. */
  view: MatchView;
  /** Events produced by the last change (for animations). Empty on a resync. */
  events: ViewEvent[];
  timer: TurnTimer | null;
  serverTime: number;
}

export interface S2CEvents {
  'room:state': (snapshot: RoomSnapshot) => void;
  'game:state': (snapshot: GameSnapshot) => void;
  'room:closed': (info: { code: string; reason: 'closed' | 'abandoned' | 'kicked' }) => void;
  'spectate:result': (info: { code: string; approved: boolean }) => void;
  /** D26 — a player sent a sticker (spectators receive it with their delay). */
  'room:sticker': (info: { seat: Seat; stickerId: StickerId }) => void;
  /** D35 — a friend's status changed (friends only; never a room code). */
  'friend:status': (info: { userId: string; status: PresenceStatus }) => void;
  /** D34 — my friends or requests changed: fetch GET /friends again. */
  'friends:changed': () => void;
  /** D37 — a new notification (also kept in GET /notifications). */
  'notify:new': (notification: AppNotification) => void;
  /** D37 — a notification is no longer valid (the request was answered or cancelled). */
  'notify:removed': (info: { id: string }) => void;
  /** D37 — the list was opened on another device: everything is read. */
  'notify:read': () => void;
  /** D43 — my notification or privacy settings were changed (maybe on another device). */
  'me:settings': (settings: AccountSettings) => void;
}

// ---------------------------------------------------------------------------
// HTTP
// ---------------------------------------------------------------------------

export const GuestLoginSchema = z.object({ displayName: DisplayNameSchema }).strict();

export interface GuestLoginResponse {
  token: string;
  user: { id: string; displayName: string; isGuest: true };
}

export interface RoomPreview {
  code: string;
  status: RoomStatus;
  locked: boolean;
  ownerName: string;
  seats: ({ kind: 'empty' } | { kind: 'bot'; name: string } | { kind: 'human'; displayName: string; avatar: string | null; userId: string })[];
}
