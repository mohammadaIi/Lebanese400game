/**
 * One game room: lobby → match → finished.
 *
 * The room owns the authoritative MatchState (in memory). Every change goes
 * through the engine's `applyAction`; clients only ever get redacted views.
 *
 * Owner-confirmed behaviour implemented here (see docs/DECISIONS.md):
 *  D5  owner powers in the lobby: bots, kick, lock, swap seats, transfer ownership
 *  D6  "Leave" during a match is final — a bot plays the seat until the end
 *  D7  spectators need the owner's approval; they see all four hands
 *  D12 owner must name a new owner to leave; if the owner drops, ownership passes
 *      after 30 s to the next connected human on their left
 *  D13 timers: 40 s to bid, 30 s to play
 *  D14 timeout while disconnected → bot plays until the player reconnects;
 *      timeout while connected (AFK) → bot plays that one move only
 *  D15 tie decision: 60 s, then a decisive round starts automatically
 *  D23 spectators watch 30 s behind: they only ever get frames released after the delay
 *  D26 video stickers: players only, one per 3 s; spectators get them with their delay; bots sometimes react
 *  D28 the owner can restart a match in progress: same seats, scores back to 0, the owner deals first
 */
import {
  type Action,
  applyAction,
  type MatchConfig,
  type MatchView,
  type ViewEvent,
  chooseBotAction,
  createMatch,
  eventForViewer,
  expectedActor,
  type GameEvent,
  legalCardsFor,
  type MatchResult,
  type MatchState,
  nextSeat,
  playerView,
  type Rng,
  type Seat,
  SEATS,
  teamOf,
  viewFor,
  type Viewer,
} from '@l400/engine';
import { BOTS, getSticker, type MatchFeats, STICKER_COOLDOWN_MS, STICKERS, type StickerId, type StickerMood } from '@l400/shared';
import { bestBidMade, seatFeats } from '../achievements/feats';
import type {
  ClientAction,
  GameSnapshot,
  PendingSpectatorInfo,
  RoomSnapshot,
  RoomStatus,
  SeatInfo,
  TurnTimer,
  YourRole,
} from '@l400/shared';
import type { MatchRepository, XpAward } from '../db/repository';
import type { Clock, TimerHandle } from './clock';
import { RoomError } from './errors';
import type { Timing } from './timing';

export interface RoomUser {
  id: string;
  displayName: string;
  /** `preset:<id>` / `photo:<version>` (D33). */
  avatar?: string | null;
}

type HumanOccupant = {
  kind: 'human';
  userId: string;
  displayName: string;
  avatar: string | null;
  ready: boolean;
  connected: boolean;
  control: 'human' | 'bot';
  left: boolean;
};
type Occupant = { kind: 'empty' } | { kind: 'bot'; name: string } | HumanOccupant;

export type RoomChange =
  /** Lobby / seat / owner / spectator info changed → send room:state to everyone. */
  | { type: 'room' }
  /** Match state changed → send game:state (redacted per recipient). */
  | { type: 'game'; events: GameEvent[] }
  | { type: 'closed'; reason: 'closed' | 'abandoned' }
  | { type: 'kicked'; userId: string }
  /** A player left on purpose: stop sending them player data. */
  | { type: 'left'; userId: string }
  | { type: 'spectateResult'; userId: string; approved: boolean }
  /** A delayed frame for spectators (D23) — send to approved spectators only. */
  | { type: 'spectatorGame'; snapshot: GameSnapshot }
  /** D26 — a sticker for the players (live). */
  | { type: 'sticker'; seat: Seat; stickerId: StickerId }
  /** D26 — the same sticker for spectators, after the spectator delay. */
  | { type: 'spectatorSticker'; seat: Seat; stickerId: StickerId };

/** D26 — how often bots react with a sticker. */
export const BOT_STICKERS = {
  aceTrick: 0.6,
  madeBid: 0.25,
  opponentBroken: 0.2,
  roomCapMs: 20_000,
  reactMinMs: 800,
  reactMaxMs: 1_500,
} as const;

/** What spectators see, captured live and released after the delay. */
interface SpectatorFrame {
  at: number;
  matchId: string;
  restartedBy: string | null;
  view: MatchView;
  events: ViewEvent[];
  timer: TurnTimer | null;
}

const SPECTATOR: Viewer = { kind: 'spectator' };

export interface Logger {
  warn(obj: unknown, msg?: string): void;
  error(obj: unknown, msg?: string): void;
}

/** A match was saved (completed, abandoned or restarted) — for notifications (D37), badges (D39) and rankings (D38). */
export interface MatchRecorded {
  matchId: string;
  status: 'completed' | 'abandoned' | 'restarted';
  result: MatchResult | null;
  /** Points of team 0 (seats 0 + 2) and team 1 (seats 1 + 3). */
  teamScores: [number, number];
  /**
   * Humans at the table; `absent` = not there when it ended (left, or disconnected).
   * `feats`: one-off badges of this match (empty unless completed; `friendWin` is checked later);
   * `partnerId`: the partner, when a human who stayed to the end.
   */
  humans: { userId: string; seat: Seat; team: 0 | 1; left: boolean; absent: boolean; feats: MatchFeats; partnerId: string | null }[];
  /** XP earned (empty unless completed), with totals before and after. */
  awards: XpAward[];
}

export interface RoomDeps {
  clock: Clock;
  /** Cryptographically secure in production (shuffling). */
  rng: Rng;
  /** Uniform [0, 1) — only for bot delay jitter. */
  jitter: () => number;
  timing: Timing;
  repo: MatchRepository;
  newId: () => string;
  publicWebUrl: string;
  onChange: (room: Room, change: RoomChange) => void;
  /** Called once the end of a match is saved (after its XP is awarded). */
  onMatchRecorded?: (info: MatchRecorded) => void;
  log?: Logger;
  /** DEV/TEST ONLY (e.g. a lower target for quick end-to-end runs). Production leaves this unset → 41. */
  matchConfig?: Partial<MatchConfig>;
}

/** Bot names (shared, so the app can give each bot its own character). */
const BOT_NAMES = BOTS.map((b) => b.name);

type TurnState =
  | { mode: 'idle' }
  | { mode: 'human' | 'bot' | 'tie'; seat: Seat | null; seq: number; info: TurnTimer; handle: TimerHandle };

export class Room {
  readonly code: string;
  ownerUserId: string;
  locked = false;
  status: RoomStatus = 'lobby';
  paused = false;
  match: MatchState | null = null;
  matchId: string | null = null;
  /** D28 — who restarted the current match (null when it was started from the lobby). */
  restartedBy: string | null = null;
  lastActivityAt: number;

  private readonly seats: Occupant[] = [{ kind: 'empty' }, { kind: 'empty' }, { kind: 'empty' }, { kind: 'empty' }];
  private readonly kicked = new Set<string>();
  private readonly spectators = new Map<string, { displayName: string }>();
  private readonly pending = new Map<string, { displayName: string; expiresAt: number; handle: TimerHandle }>();
  private turn: TurnState = { mode: 'idle' };
  private ownerGraceHandle: TimerHandle | null = null;
  private ownerAway = false;
  private abandonHandle: TimerHandle | null = null;
  private botTakeovers = [0, 0, 0, 0];
  /** D39 — Ace of Hearts plays each player made themselves this match (not a bot playing for them). */
  private aceOfHearts = [0, 0, 0, 0];
  private persistChain: Promise<void> = Promise.resolve();
  /** Latest spectator frame already released (never newer than now − delay). */
  private spectatorFrame: SpectatorFrame | null = null;
  /** Release timers — separate from turn timers so finishing a match does not cancel them. */
  private readonly spectatorTimers = new Set<TimerHandle>();
  /** D26 sticker state. */
  private readonly lastStickerAt = new Map<Seat, number>();
  private lastBotStickerAt = Number.NEGATIVE_INFINITY;

  constructor(
    code: string,
    owner: RoomUser,
    private readonly deps: RoomDeps,
  ) {
    this.code = code;
    this.ownerUserId = owner.id;
    this.seats[0] = this.newHuman(owner);
    this.lastActivityAt = deps.clock.now();
  }

  // -------------------------------------------------------------------------
  // Queries
  // -------------------------------------------------------------------------

  get inviteUrl(): string {
    return `${this.deps.publicWebUrl.replace(/\/$/, '')}/join/${this.code}`;
  }

  /** Seat of a seated human who has NOT left. */
  activeSeatOf(userId: string): Seat | null {
    for (const s of SEATS) {
      const o = this.seats[s] as Occupant;
      if (o.kind === 'human' && o.userId === userId && !o.left) return s;
    }
    return null;
  }

  private seatOfAny(userId: string): Seat | null {
    for (const s of SEATS) {
      const o = this.seats[s] as Occupant;
      if (o.kind === 'human' && o.userId === userId) return s;
    }
    return null;
  }

  isSpectator(userId: string): boolean {
    return this.spectators.has(userId);
  }

  isActive(): boolean {
    return this.status === 'lobby' || this.status === 'playing';
  }

  hasConnectedHuman(): boolean {
    return this.humans().some((h) => h.connected && !h.left);
  }

  private humans(): HumanOccupant[] {
    return this.seats.filter((o): o is HumanOccupant => o.kind === 'human');
  }

  private human(seat: Seat): HumanOccupant {
    const o = this.seats[seat] as Occupant;
    if (o.kind !== 'human') throw new Error(`Seat ${seat} is not human`);
    return o;
  }

  roleOf(userId: string): { role: YourRole; seat: Seat | null } {
    const seat = this.activeSeatOf(userId);
    if (seat !== null) return { role: 'player', seat };
    if (this.spectators.has(userId)) return { role: 'spectator', seat: null };
    if (this.pending.has(userId)) return { role: 'pendingSpectator', seat: null };
    return { role: 'none', seat: null };
  }

  /** Users who should receive game:state (seated, not left) and approved spectators. */
  gameRecipients(): string[] {
    const ids = this.humans()
      .filter((h) => !h.left)
      .map((h) => h.userId);
    return [...ids, ...this.spectators.keys()];
  }

  snapshotFor(userId: string): RoomSnapshot {
    const { role, seat } = this.roleOf(userId);
    const isOwner = userId === this.ownerUserId;
    const seats: SeatInfo[] = SEATS.map((s) => {
      const o = this.seats[s] as Occupant;
      if (o.kind === 'empty') return { seat: s, occupant: { kind: 'empty' } };
      if (o.kind === 'bot') return { seat: s, occupant: { kind: 'bot', name: o.name } };
      return {
        seat: s,
        occupant: {
          kind: 'human',
          userId: o.userId,
          displayName: o.displayName,
          avatar: o.avatar,
          ready: o.ready,
          connected: o.connected,
          control: o.control,
          left: o.left,
        },
      };
    });
    const pendingSpectators: PendingSpectatorInfo[] = isOwner
      ? [...this.pending.entries()].map(([id, p]) => ({ userId: id, displayName: p.displayName, expiresAt: p.expiresAt }))
      : [];
    return {
      code: this.code,
      inviteUrl: this.inviteUrl,
      ownerUserId: this.ownerUserId,
      locked: this.locked,
      status: this.status,
      seats,
      spectators: [...this.spectators.entries()].map(([id, s]) => ({ userId: id, displayName: s.displayName })),
      pendingSpectators,
      matchId: this.matchId,
      paused: this.paused,
      spectatorDelayMs: this.deps.timing.spectatorDelayMs,
      you: { userId, role, seat, isOwner },
    };
  }

  /**
   * Redacted game snapshot for one user, or null if they may not see the game.
   * Players get their live view. Spectators (D23) only ever get the latest frame
   * released after the spectator delay — never the live game.
   */
  gameSnapshotFor(userId: string, events: GameEvent[] = []): GameSnapshot | null {
    if (!this.match) return null;
    const seat = this.activeSeatOf(userId);
    if (seat === null) {
      if (!this.spectators.has(userId) || !this.spectatorFrame) return null;
      return this.deliverFrame(this.spectatorFrame, []);
    }
    const viewer: Viewer = { kind: 'player', seat };
    return {
      matchId: this.matchId as string,
      restartedBy: this.restartedBy,
      view: viewFor(this.match, viewer),
      events: events.map((e) => eventForViewer(e, viewer)),
      timer: this.turn.mode === 'idle' || this.paused ? null : { ...this.turn.info },
      serverTime: this.deps.clock.now(),
    };
  }

  // -------------------------------------------------------------------------
  // Spectator delay (D23)
  // -------------------------------------------------------------------------

  /** Record what spectators would see now; release it after the delay. */
  private captureSpectatorFrame(events: GameEvent[]): void {
    if (!this.match) return;
    const frame: SpectatorFrame = {
      at: this.deps.clock.now(),
      matchId: this.matchId as string,
      restartedBy: this.restartedBy,
      view: viewFor(this.match, SPECTATOR),
      events: events.map((e) => eventForViewer(e, SPECTATOR)),
      timer: this.turn.mode === 'idle' || this.paused ? null : { ...this.turn.info },
    };
    const handle = this.deps.clock.setTimeout(() => {
      this.spectatorTimers.delete(handle);
      this.spectatorFrame = frame;
      this.emit({ type: 'spectatorGame', snapshot: this.deliverFrame(frame, frame.events) });
    }, this.deps.timing.spectatorDelayMs);
    this.spectatorTimers.add(handle);
  }

  /** A frame as delivered: its timer shifted by the delay so countdowns match the delayed table. */
  private deliverFrame(frame: SpectatorFrame, events: ViewEvent[]): GameSnapshot {
    const d = this.deps.timing.spectatorDelayMs;
    return {
      matchId: frame.matchId,
      restartedBy: frame.restartedBy,
      view: frame.view,
      events,
      timer: frame.timer ? { ...frame.timer, startsAt: frame.timer.startsAt + d, deadline: frame.timer.deadline + d } : null,
      serverTime: this.deps.clock.now(),
    };
  }

  private clearSpectatorFeed(): void {
    for (const h of this.spectatorTimers) this.deps.clock.clearTimeout(h);
    this.spectatorTimers.clear();
  }

  /** Run `fn` later on a timer that survives the end of the match but stops when the room closes. */
  private later(ms: number, fn: () => void): void {
    const handle = this.deps.clock.setTimeout(() => {
      this.spectatorTimers.delete(handle);
      fn();
    }, ms);
    this.spectatorTimers.add(handle);
  }

  // -------------------------------------------------------------------------
  // Video stickers (D26)
  // -------------------------------------------------------------------------

  sendSticker(userId: string, stickerId: StickerId): void {
    if (!this.isActive()) throw new RoomError('ROOM_CLOSED', 'This room is closed');
    const seat = this.activeSeatOf(userId);
    if (seat === null) throw new RoomError('NOT_A_PLAYER', 'Only players can send stickers');
    if (!getSticker(stickerId)) throw new RoomError('BAD_REQUEST', 'Unknown sticker');
    const now = this.deps.clock.now();
    if (now - (this.lastStickerAt.get(seat) ?? Number.NEGATIVE_INFINITY) < STICKER_COOLDOWN_MS) {
      throw new RoomError('RATE_LIMITED', 'Wait a moment before sending another sticker');
    }
    this.lastStickerAt.set(seat, now);
    this.touch();
    this.deliverSticker(seat, stickerId);
  }

  private deliverSticker(seat: Seat, stickerId: StickerId): void {
    this.emit({ type: 'sticker', seat, stickerId });
    this.later(this.deps.timing.spectatorDelayMs, () => this.emit({ type: 'spectatorSticker', seat, stickerId }));
  }

  /** Bots sometimes react to what just happened (bot seats only, never a human's seat played by a bot). */
  private maybeBotReact(events: GameEvent[]): void {
    const isBot = (s: Seat) => (this.seats[s] as Occupant).kind === 'bot';
    const chance = (p: number) => this.deps.jitter() < p;
    let pick: { seat: Seat; mood: StickerMood } | null = null;
    for (const e of events) {
      if (pick) break;
      if (e.type === 'trickCompleted' && isBot(e.winner)) {
        const playedAce = e.trick.plays.some((p) => p.seat === e.winner && p.cardId === 'HA');
        if (playedAce && chance(BOT_STICKERS.aceTrick)) pick = { seat: e.winner, mood: 'celebrate' };
      }
      if (e.type === 'roundScored') {
        for (const s of SEATS) {
          // only a bot that made its own bid reacts: it celebrates, or teases a broken opponent
          if (pick || !isBot(s) || e.result.broken[s]) continue;
          const opponentBroken = SEATS.some((o) => teamOf(o) !== teamOf(s) && e.result.broken[o]);
          if (chance(BOT_STICKERS.madeBid)) pick = { seat: s, mood: 'celebrate' };
          else if (opponentBroken && chance(BOT_STICKERS.opponentBroken)) pick = { seat: s, mood: 'tease' };
        }
      }
    }
    if (!pick) return;
    const now = this.deps.clock.now();
    if (now - this.lastBotStickerAt < BOT_STICKERS.roomCapMs) return;
    this.lastBotStickerAt = now;
    const choices = STICKERS.filter((st) => st.mood === pick.mood || st.mood === 'any');
    const sticker = choices[Math.floor(this.deps.jitter() * choices.length)] ?? STICKERS[0]!;
    const { seat } = pick;
    const delay = BOT_STICKERS.reactMinMs + this.deps.jitter() * (BOT_STICKERS.reactMaxMs - BOT_STICKERS.reactMinMs);
    this.later(delay, () => {
      if ((this.seats[seat] as Occupant).kind === 'bot' && (this.isActive() || this.status === 'finished')) this.deliverSticker(seat, sticker.id);
    });
  }

  // -------------------------------------------------------------------------
  // Lobby
  // -------------------------------------------------------------------------

  join(user: RoomUser): { seat: Seat } {
    this.touch();
    if (!this.isActive() && this.status !== 'finished') throw new RoomError('ROOM_CLOSED', 'This room is closed');
    const existing = this.seatOfAny(user.id);
    if (existing !== null) {
      const occ = this.human(existing);
      if (occ.left) throw new RoomError('LEFT_MATCH', 'You left this match');
      if (user.avatar !== undefined) occ.avatar = user.avatar; // a new picture since they joined
      this.markConnected(existing);
      this.emit({ type: 'room' });
      return { seat: existing };
    }
    if (this.status === 'finished') throw new RoomError('ROOM_CLOSED', 'This match has finished');
    if (this.status !== 'lobby') throw new RoomError('MATCH_IN_PROGRESS', 'The match has already started');
    if (this.kicked.has(user.id)) throw new RoomError('KICKED', 'You were removed from this room');
    if (this.locked) throw new RoomError('ROOM_LOCKED', 'This room is locked');
    const empty = SEATS.find((s) => (this.seats[s] as Occupant).kind === 'empty');
    if (empty === undefined) throw new RoomError('ROOM_FULL', 'All seats are taken');
    this.seats[empty] = this.newHuman(user);
    this.maybeTransferFromAwayOwner();
    this.emit({ type: 'room' });
    return { seat: empty };
  }

  leave(userId: string, newOwnerUserId?: string): void {
    this.touch();
    if (this.spectators.delete(userId) || this.dropPending(userId)) {
      this.emit({ type: 'room' });
      return;
    }
    const seat = this.activeSeatOf(userId);
    if (seat === null) throw new RoomError('NOT_IN_ROOM', 'You are not in this room');
    if (!this.isActive()) return; // finished / closed: nothing to hand over
    const isOwner = userId === this.ownerUserId;
    const others = this.humans().filter((h) => !h.left && h.userId !== userId);
    if (isOwner && others.length > 0) {
      if (!newOwnerUserId) throw new RoomError('NEW_OWNER_REQUIRED', 'Choose a new owner before leaving');
      if (!others.some((h) => h.userId === newOwnerUserId)) {
        throw new RoomError('INVALID_NEW_OWNER', 'The new owner must be a player in this room');
      }
    }

    if (this.status === 'lobby') {
      this.seats[seat] = { kind: 'empty' };
      if (isOwner) {
        if (others.length === 0) return this.close('closed');
        this.setOwner(newOwnerUserId as string);
      }
      this.emit({ type: 'room' });
      return;
    }

    if (this.status === 'playing') {
      const occ = this.human(seat);
      occ.left = true;
      occ.connected = false;
      occ.ready = false;
      occ.control = 'bot';
      const at = new Date(this.deps.clock.now());
      const matchId = this.matchId;
      if (matchId) this.persist(() => this.deps.repo.markPlayerLeft(matchId, seat, at));
      this.emit({ type: 'left', userId });
      if (isOwner) {
        if (others.length === 0) return this.abandon();
        this.setOwner(newOwnerUserId as string);
      }
      if (!this.hasConnectedHuman()) this.pause();
      else if (this.turn.mode === 'human' && this.turn.seat === seat) {
        this.scheduleNext(0); // the bot takes this turn now
        this.emit({ type: 'game', events: [] });
      }
      this.emit({ type: 'room' });
    }
  }

  setReady(userId: string, ready: boolean): void {
    this.requireLobby();
    const seat = this.requireSeat(userId);
    this.human(seat).ready = ready;
    this.touchAndEmit();
  }

  addBot(userId: string, seat: Seat): void {
    this.requireOwner(userId);
    this.requireLobby();
    if ((this.seats[seat] as Occupant).kind !== 'empty') throw new RoomError('SEAT_OCCUPIED', 'That seat is taken');
    this.seats[seat] = { kind: 'bot', name: this.pickBotName() };
    this.touchAndEmit();
  }

  removeBot(userId: string, seat: Seat): void {
    this.requireOwner(userId);
    this.requireLobby();
    if ((this.seats[seat] as Occupant).kind !== 'bot') throw new RoomError('NOT_A_BOT', 'That seat is not a bot');
    this.seats[seat] = { kind: 'empty' };
    this.touchAndEmit();
  }

  fillBots(userId: string): void {
    this.requireOwner(userId);
    this.requireLobby();
    for (const s of SEATS) if ((this.seats[s] as Occupant).kind === 'empty') this.seats[s] = { kind: 'bot', name: this.pickBotName() };
    this.touchAndEmit();
  }

  kick(userId: string, seat: Seat): void {
    this.requireOwner(userId);
    this.requireLobby();
    const o = this.seats[seat] as Occupant;
    if (o.kind === 'empty') throw new RoomError('SEAT_EMPTY', 'That seat is empty');
    if (o.kind === 'human') {
      if (o.userId === userId) throw new RoomError('BAD_REQUEST', 'You cannot kick yourself');
      this.kicked.add(o.userId);
      this.seats[seat] = { kind: 'empty' };
      this.emit({ type: 'kicked', userId: o.userId });
    } else {
      this.seats[seat] = { kind: 'empty' };
    }
    this.touchAndEmit();
  }

  setLocked(userId: string, locked: boolean): void {
    this.requireOwner(userId);
    if (!this.isActive()) throw new RoomError('ROOM_CLOSED', 'This room is closed');
    this.locked = locked;
    this.touchAndEmit();
  }

  swapSeats(userId: string, a: Seat, b: Seat): void {
    this.requireOwner(userId);
    this.requireLobby();
    if (a === b) return;
    const tmp = this.seats[a] as Occupant;
    this.seats[a] = this.seats[b] as Occupant;
    this.seats[b] = tmp;
    this.touchAndEmit();
  }

  transferOwner(userId: string, newOwnerUserId: string): void {
    this.requireOwner(userId);
    if (!this.isActive()) throw new RoomError('ROOM_CLOSED', 'This room is closed');
    if (newOwnerUserId === userId || this.activeSeatOf(newOwnerUserId) === null) {
      throw new RoomError('INVALID_NEW_OWNER', 'The new owner must be another player in this room');
    }
    this.setOwner(newOwnerUserId);
    this.touchAndEmit();
  }

  start(userId: string): void {
    this.requireOwner(userId);
    this.requireLobby();
    if (this.seats.some((o) => o.kind === 'empty')) throw new RoomError('SEATS_NOT_FILLED', 'Fill all four seats first');
    if (this.humans().some((h) => h.userId !== this.ownerUserId && !h.ready)) {
      throw new RoomError('NOT_READY', 'Every player must be ready');
    }
    this.status = 'playing';
    for (const h of this.humans()) h.control = 'human';
    this.beginMatch(0, null);
  }

  /**
   * D28 — the owner starts the match over: the current match ends (stored as
   * 'restarted', no result) and a fresh one begins with the same seats, scores
   * back to 0 and the owner as first dealer (they tap the deck, as at any start).
   * Who is asking always comes from the authenticated user, never the client.
   */
  restart(userId: string): void {
    this.requireOwner(userId); // other players, spectators and outsiders are refused
    if (this.status !== 'playing' || !this.match) throw new RoomError('NOT_PLAYING', 'No match in progress');
    const ownerSeat = this.activeSeatOf(this.ownerUserId);
    if (ownerSeat === null) throw new RoomError('NOT_A_PLAYER', 'The room owner must be playing in this match');
    const owner = this.human(ownerSeat);
    this.clearTurn();
    this.persistFinish('restarted');
    // The new match continues the sequence, so a move sent before the restart can
    // never be applied to the new match (it fails as STALE_SEQ).
    this.beginMatch(this.match.seq + 1, owner.displayName);
  }

  /**
   * A new match on the current seats: the owner deals first (spec §5.1). Each
   * seat keeps its control — players who left stay replaced by a bot (leaving is
   * final), disconnected players get their seat back when they return (D14).
   */
  private beginMatch(startSeq: number, restartedBy: string | null): void {
    const ownerSeat = this.activeSeatOf(this.ownerUserId) as Seat;
    this.match = { ...createMatch({ firstDealer: ownerSeat, config: this.deps.matchConfig }), seq: startSeq };
    this.matchId = this.deps.newId();
    this.restartedBy = restartedBy;
    this.botTakeovers = [0, 0, 0, 0];
    this.aceOfHearts = [0, 0, 0, 0];
    const matchId = this.matchId;
    const players = SEATS.map((s) => {
      const o = this.seats[s] as Occupant;
      return o.kind === 'human'
        ? { seat: s, userId: o.userId, isBot: false, displayName: o.displayName, team: teamOf(s) }
        : { seat: s, userId: null, isBot: true, displayName: o.kind === 'bot' ? o.name : 'Bot', team: teamOf(s) };
    });
    const startedAt = new Date(this.deps.clock.now());
    this.persist(() => this.deps.repo.createMatch({ id: matchId, roomCode: this.code, startedAt, players }));
    for (const s of SEATS) {
      const o = this.seats[s] as Occupant;
      if (o.kind === 'human' && o.left) this.persist(() => this.deps.repo.markPlayerLeft(matchId, s, startedAt));
    }
    this.touch();
    // Schedule the dealer's timer first so the very first snapshot carries it.
    if (!this.hasConnectedHuman()) this.pause();
    else this.scheduleNext(0);
    this.emit({ type: 'room' });
    this.emit({ type: 'game', events: [] });
  }

  // -------------------------------------------------------------------------
  // Spectators (D7)
  // -------------------------------------------------------------------------

  requestSpectate(user: RoomUser): 'pending' | 'approved' {
    this.touch();
    if (this.status !== 'playing') throw new RoomError('NOT_PLAYING', 'You can only watch a match in progress');
    if (this.activeSeatOf(user.id) !== null) throw new RoomError('ALREADY_SEATED', 'You are playing in this match');
    if (this.kicked.has(user.id)) throw new RoomError('KICKED', 'You were removed from this room');
    if (this.spectators.has(user.id)) return 'approved';
    if (this.locked) throw new RoomError('ROOM_LOCKED', 'This room is locked');
    if (this.spectators.size >= this.deps.timing.maxSpectators) throw new RoomError('SPECTATORS_FULL', 'Too many spectators');
    if (this.pending.has(user.id)) return 'pending';
    const ms = this.deps.timing.spectatorRequestMs;
    const handle = this.deps.clock.setTimeout(() => {
      if (this.pending.delete(user.id)) {
        this.emit({ type: 'spectateResult', userId: user.id, approved: false });
        this.emit({ type: 'room' });
      }
    }, ms);
    this.pending.set(user.id, { displayName: user.displayName, expiresAt: this.deps.clock.now() + ms, handle });
    this.emit({ type: 'room' });
    return 'pending';
  }

  decideSpectator(userId: string, targetUserId: string, approve: boolean): void {
    this.requireOwner(userId);
    const p = this.pending.get(targetUserId);
    if (!p) throw new RoomError('NO_SUCH_REQUEST', 'No such spectator request');
    if (approve && this.spectators.size >= this.deps.timing.maxSpectators) {
      throw new RoomError('SPECTATORS_FULL', 'Too many spectators');
    }
    this.dropPending(targetUserId);
    if (approve) this.spectators.set(targetUserId, { displayName: p.displayName });
    this.emit({ type: 'spectateResult', userId: targetUserId, approved: approve });
    this.touchAndEmit();
  }

  // -------------------------------------------------------------------------
  // Connections
  // -------------------------------------------------------------------------

  /** The user's last socket for this room went away. */
  disconnect(userId: string): void {
    if (this.spectators.delete(userId) || this.dropPending(userId)) {
      this.emit({ type: 'room' });
      return;
    }
    const seat = this.activeSeatOf(userId);
    if (seat === null) return;
    const occ = this.human(seat);
    if (!occ.connected) return;
    occ.connected = false;
    if (userId === this.ownerUserId && this.isActive()) this.startOwnerGrace();
    if (this.status === 'playing' && !this.hasConnectedHuman()) this.pause();
    this.emit({ type: 'room' });
  }

  private markConnected(seat: Seat): void {
    const occ = this.human(seat);
    occ.connected = true;
    if (occ.userId === this.ownerUserId) {
      this.clearOwnerGrace();
      this.ownerAway = false;
    }
    let reschedule = false;
    if (occ.control === 'bot' && !occ.left) {
      // D14: the player is back — the bot stops and the player continues.
      occ.control = 'human';
      reschedule = this.turn.mode === 'bot' && this.turn.seat === seat;
    }
    if (this.paused) this.unpause();
    else if (reschedule) {
      this.scheduleNext(0); // fresh timer for the returning player
      this.emit({ type: 'game', events: [] });
    }
    this.maybeTransferFromAwayOwner();
  }

  // -------------------------------------------------------------------------
  // Game actions
  // -------------------------------------------------------------------------

  act(userId: string, seq: number, ca: ClientAction): void {
    if (this.status !== 'playing' || !this.match) throw new RoomError('NOT_PLAYING', 'No match in progress');
    if (ca.type === 'decideTie') {
      if (userId !== this.ownerUserId) throw new RoomError('NOT_OWNER', 'Only the room owner decides');
      if (seq !== this.match.seq) throw new RoomError('STALE_SEQ', 'Out of date — please resync');
      this.apply({ type: 'decideTie', decision: ca.decision });
      return;
    }
    const seat = this.activeSeatOf(userId);
    if (seat === null) throw new RoomError('NOT_A_PLAYER', 'You are not playing in this match');
    if (this.human(seat).control !== 'human') throw new RoomError('BOT_CONTROLLED', 'A bot is playing your seat');
    if (seq !== this.match.seq) throw new RoomError('STALE_SEQ', 'Out of date — please resync');
    // The seat always comes from the authenticated user, never from the client.
    const action: Action =
      ca.type === 'deal'
        ? { type: 'deal', seat }
        : ca.type === 'bid'
          ? { type: 'bid', seat, amount: ca.amount }
          : { type: 'play', seat, cardId: ca.cardId };
    this.apply(action, true);
  }

  /** `byPlayer`: the seat's own player made this move (not a bot). */
  private apply(action: Action, byPlayer = false): void {
    const match = this.match as MatchState;
    const res = applyAction(match, action, this.deps.rng);
    if (!res.ok) throw new RoomError(res.error.code, res.error.message);
    this.match = res.state;
    // D39 — counted before the match can end on this very card
    if (byPlayer && action.type === 'play' && action.cardId === 'HA') this.aceOfHearts[action.seat] = (this.aceOfHearts[action.seat] ?? 0) + 1;
    this.touch();
    this.persistEvents(res.events);
    this.maybeBotReact(res.events);
    if (this.match.phase === 'matchEnd') {
      this.clearTurn();
      this.emit({ type: 'game', events: res.events });
      this.finish();
      return;
    }
    // Timers are scheduled (never run synchronously) before broadcasting, so the
    // snapshot carries the next turn's deadline.
    this.scheduleNext(this.pauseFor(res.events));
    this.emit({ type: 'game', events: res.events });
  }

  private pauseFor(events: GameEvent[]): number {
    const t = this.deps.timing;
    if (events.some((e) => e.type === 'roundScored')) return t.roundPauseMs;
    if (events.some((e) => e.type === 'redeal')) return t.redealPauseMs;
    if (events.some((e) => e.type === 'trickCompleted')) return t.trickPauseMs;
    return 0;
  }

  // -------------------------------------------------------------------------
  // Turn scheduling, timers and bots
  // -------------------------------------------------------------------------

  private scheduleNext(pauseMs: number): void {
    this.clearTurn();
    if (this.status !== 'playing' || !this.match || this.paused) return;
    const { clock, timing } = this.deps;
    const actor = expectedActor(this.match);
    if (actor.kind === 'none') return;
    const now = clock.now();
    const startsAt = now + pauseMs;
    const seq = this.match.seq;

    if (actor.kind === 'owner') {
      const deadline = startsAt + timing.tieDecisionMs;
      const handle = clock.setTimeout(() => this.onTieTimeout(seq), deadline - now);
      this.turn = { mode: 'tie', seat: null, seq, info: { actor, startsAt, deadline }, handle };
      return;
    }

    const seat = actor.seat;
    const duration = actor.action === 'deal' ? timing.dealMs : actor.action === 'bid' ? timing.bidMs : timing.playMs;
    const deadline = startsAt + duration;
    const occ = this.seats[seat] as Occupant;
    const botPlays = occ.kind === 'bot' || (occ.kind === 'human' && occ.control === 'bot');
    if (botPlays) {
      const delay = pauseMs + timing.botDelayMinMs + this.deps.jitter() * (timing.botDelayMaxMs - timing.botDelayMinMs);
      const handle = clock.setTimeout(() => this.runBot(seat, seq), delay);
      this.turn = { mode: 'bot', seat, seq, info: { actor, startsAt, deadline }, handle };
      return;
    }
    const handle = clock.setTimeout(() => this.onHumanTimeout(seat, seq), deadline - now);
    this.turn = { mode: 'human', seat, seq, info: { actor, startsAt, deadline }, handle };
  }

  private clearTurn(): void {
    if (this.turn.mode !== 'idle') this.deps.clock.clearTimeout(this.turn.handle);
    this.turn = { mode: 'idle' };
  }

  private onHumanTimeout(seat: Seat, seq: number): void {
    if (!this.match || this.match.seq !== seq || this.status !== 'playing') return;
    const occ = this.seats[seat] as Occupant;
    if (occ.kind === 'human' && !occ.connected && occ.control === 'human') {
      // D14: out of the game when the time ran out → bot plays until they reconnect.
      occ.control = 'bot';
      this.botTakeovers[seat] = (this.botTakeovers[seat] ?? 0) + 1;
      this.emit({ type: 'room' });
    }
    // Connected but AFK → the bot plays this one move only (control stays 'human').
    this.runBot(seat, seq);
  }

  private onTieTimeout(seq: number): void {
    if (!this.match || this.match.seq !== seq || this.match.phase !== 'awaitingTieDecision') return;
    this.apply({ type: 'decideTie', decision: 'decisive' }); // D15
  }

  private runBot(seat: Seat, seq: number): void {
    if (!this.match || this.match.seq !== seq || this.status !== 'playing') return;
    const actor = expectedActor(this.match);
    if (actor.kind !== 'seat' || actor.seat !== seat) return;
    // Bots decide from the seat's redacted view only — they cannot see hidden hands.
    let action = chooseBotAction(playerView(this.match, seat));
    if (action) {
      try {
        this.apply(action);
        return;
      } catch (err) {
        this.deps.log?.error({ err, room: this.code, seat }, 'bot action rejected; using fallback');
      }
    }
    action = this.fallbackAction(seat, actor.action);
    this.apply(action);
  }

  private fallbackAction(seat: Seat, kind: 'deal' | 'bid' | 'play'): Action {
    const m = this.match as MatchState;
    if (kind === 'deal') return { type: 'deal', seat };
    if (kind === 'bid') return { type: 'bid', seat, amount: m.config.minBid };
    return { type: 'play', seat, cardId: legalCardsFor(m, seat)[0] as string };
  }

  // -------------------------------------------------------------------------
  // Pause / abandon / finish
  // -------------------------------------------------------------------------

  private pause(): void {
    if (this.paused || this.status !== 'playing') return;
    this.paused = true;
    this.clearTurn();
    this.abandonHandle = this.deps.clock.setTimeout(() => this.abandon(), this.deps.timing.abandonAfterMs);
    this.emit({ type: 'room' });
  }

  private unpause(): void {
    if (!this.paused) return;
    this.paused = false;
    if (this.abandonHandle !== null) this.deps.clock.clearTimeout(this.abandonHandle);
    this.abandonHandle = null;
    this.scheduleNext(0);
    this.emit({ type: 'room' });
    this.emit({ type: 'game', events: [] });
  }

  private finish(): void {
    this.status = 'finished';
    this.clearAllTimers();
    this.persistFinish('completed');
    this.emit({ type: 'room' });
  }

  abandon(): void {
    if (this.status !== 'playing') return;
    this.status = 'abandoned';
    this.paused = false;
    this.clearAllTimers();
    this.clearSpectatorFeed();
    this.persistFinish('abandoned');
    this.emit({ type: 'closed', reason: 'abandoned' });
    this.emit({ type: 'room' });
  }

  close(reason: 'closed' = 'closed'): void {
    if (this.status === 'playing') return this.abandon();
    this.status = 'closed';
    this.clearAllTimers();
    this.clearSpectatorFeed();
    this.emit({ type: 'closed', reason });
    this.emit({ type: 'room' });
  }

  /** Stop all timers (room is being disposed). */
  dispose(): void {
    this.clearAllTimers();
    this.clearSpectatorFeed();
  }

  private clearAllTimers(): void {
    this.clearTurn();
    this.clearOwnerGrace();
    if (this.abandonHandle !== null) this.deps.clock.clearTimeout(this.abandonHandle);
    this.abandonHandle = null;
    for (const p of this.pending.values()) this.deps.clock.clearTimeout(p.handle);
    this.pending.clear();
  }

  // -------------------------------------------------------------------------
  // Ownership (D12)
  // -------------------------------------------------------------------------

  private setOwner(userId: string): void {
    this.ownerUserId = userId;
    this.clearOwnerGrace();
    this.ownerAway = false;
    const occ = this.seats.find((o): o is HumanOccupant => o.kind === 'human' && o.userId === userId);
    if (occ && !occ.connected) this.startOwnerGrace();
  }

  private startOwnerGrace(): void {
    this.clearOwnerGrace();
    this.ownerGraceHandle = this.deps.clock.setTimeout(() => {
      this.ownerGraceHandle = null;
      this.ownerAway = true;
      this.maybeTransferFromAwayOwner();
    }, this.deps.timing.ownerGraceMs);
  }

  private clearOwnerGrace(): void {
    if (this.ownerGraceHandle !== null) this.deps.clock.clearTimeout(this.ownerGraceHandle);
    this.ownerGraceHandle = null;
  }

  /** After the grace period: ownership passes to the next connected human on the owner's left. */
  private maybeTransferFromAwayOwner(): void {
    if (!this.ownerAway || !this.isActive()) return;
    const ownerSeat = this.seatOfAny(this.ownerUserId);
    const owner = ownerSeat === null ? null : this.human(ownerSeat);
    if (owner && owner.connected && !owner.left) {
      this.ownerAway = false;
      return;
    }
    let s: Seat = ownerSeat ?? 0;
    for (let i = 0; i < 3; i++) {
      s = nextSeat(s);
      const o = this.seats[s] as Occupant;
      if (o.kind === 'human' && o.connected && !o.left) {
        this.ownerUserId = o.userId;
        this.ownerAway = false;
        this.emit({ type: 'room' });
        return;
      }
    }
  }

  // -------------------------------------------------------------------------
  // Helpers
  // -------------------------------------------------------------------------

  private newHuman(user: RoomUser): HumanOccupant {
    return {
      kind: 'human',
      userId: user.id,
      displayName: user.displayName,
      avatar: user.avatar ?? null,
      ready: false,
      connected: true,
      control: 'human',
      left: false,
    };
  }

  private pickBotName(): string {
    const used = new Set(this.seats.flatMap((o) => (o.kind === 'bot' ? [o.name] : [])));
    return BOT_NAMES.find((n) => !used.has(n)) ?? 'Bot';
  }

  private dropPending(userId: string): boolean {
    const p = this.pending.get(userId);
    if (!p) return false;
    this.deps.clock.clearTimeout(p.handle);
    this.pending.delete(userId);
    return true;
  }

  private requireOwner(userId: string): void {
    if (userId !== this.ownerUserId) throw new RoomError('NOT_OWNER', 'Only the room owner can do that');
  }

  private requireLobby(): void {
    if (this.status !== 'lobby') throw new RoomError('NOT_IN_LOBBY', 'Only possible before the match starts');
  }

  private requireSeat(userId: string): Seat {
    const seat = this.activeSeatOf(userId);
    if (seat === null) throw new RoomError('NOT_IN_ROOM', 'You are not seated in this room');
    return seat;
  }

  private touch(): void {
    this.lastActivityAt = this.deps.clock.now();
  }

  private touchAndEmit(): void {
    this.touch();
    this.emit({ type: 'room' });
  }

  private emit(change: RoomChange): void {
    if (change.type === 'game') this.captureSpectatorFrame(change.events);
    try {
      this.deps.onChange(this, change);
    } catch (err) {
      this.deps.log?.error({ err, room: this.code }, 'onChange handler failed');
    }
  }

  // -------------------------------------------------------------------------
  // Persistence (ordered, failure-tolerant)
  // -------------------------------------------------------------------------

  private persist(op: () => Promise<unknown>): void {
    this.persistChain = this.persistChain
      .then(async () => {
        await op();
      })
      .catch((err) => {
        this.deps.log?.error({ err, room: this.code, matchId: this.matchId }, 'persistence failed');
      });
  }

  /** Resolves when all queued writes have been attempted (tests / shutdown). */
  flush(): Promise<void> {
    return this.persistChain;
  }

  private persistEvents(events: GameEvent[]): void {
    const matchId = this.matchId;
    const match = this.match;
    if (!matchId || !match || events.length === 0) return;
    const at = new Date(this.deps.clock.now());
    const stored = events.map((e, idx) => ({ seq: match.seq, idx, type: e.type, payload: e, at }));
    this.persist(() => this.deps.repo.appendEvents(matchId, stored));
    for (const e of events) {
      if (e.type === 'roundScored') this.persist(() => this.deps.repo.saveRound(matchId, e.result));
    }
  }

  private persistFinish(status: 'completed' | 'abandoned' | 'restarted'): void {
    const matchId = this.matchId;
    const m = this.match;
    if (!matchId || !m) return;
    const players = SEATS.map((s) => ({
      seat: s,
      finalScore: m.scores[s] ?? 0,
      bidsMade: m.history.filter((h) => !h.broken[s]).length,
      bidsBroken: m.history.filter((h) => h.broken[s]).length,
      botTakeovers: this.botTakeovers[s] ?? 0,
      bestBidMade: bestBidMade(m.history, s),
      aceOfHearts: this.aceOfHearts[s] ?? 0,
    }));
    const data = {
      status,
      endedAt: new Date(this.deps.clock.now()),
      result: m.result,
      finalScores: [...m.scores],
      roundsPlayed: m.history.length,
      decisiveRounds: m.decisiveRoundsPlayed,
      players,
    };
    // D37 — who was not at the table when it ended (left, or away): they get the result as a notification
    // D39 — this match's one-off feats; a full table = four people who all stayed (no bot seat)
    const stayed = (s: Seat): HumanOccupant | null => {
      const o = this.seats[s] as Occupant;
      return o.kind === 'human' && !o.left ? o : null;
    };
    const fullTable = SEATS.every((s) => stayed(s) !== null);
    const humans = SEATS.flatMap((s) => {
      const o = this.seats[s] as Occupant;
      if (o.kind !== 'human') return [];
      const feats: MatchFeats = status === 'completed' && m.result ? seatFeats(m.history, m.result, s, fullTable) : {};
      const partner = stayed(((s + 2) % 4) as Seat);
      return [{ userId: o.userId, seat: s, team: teamOf(s), left: o.left, absent: o.left || !o.connected, feats, partnerId: partner?.userId ?? null }];
    });
    const scores = data.finalScores;
    const teamScores: [number, number] = [(scores[0] ?? 0) + (scores[2] ?? 0), (scores[1] ?? 0) + (scores[3] ?? 0)];
    this.persist(async () => {
      const awards = await this.deps.repo.finishMatch(matchId, data);
      try {
        this.deps.onMatchRecorded?.({ matchId, status, result: data.result, teamScores, humans, awards });
      } catch (err) {
        this.deps.log?.error({ err, room: this.code, matchId }, 'onMatchRecorded failed');
      }
    });
  }
}
