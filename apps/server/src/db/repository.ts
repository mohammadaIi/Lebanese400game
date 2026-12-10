/**
 * Persistence boundary. Rooms call these methods fire-and-forget (in order, per
 * room); a failing database never stops a live match.
 */
import type { GameEvent, MatchResult, RoundResult, Seat } from '@l400/engine';
import { matchXp, type MatchOutcome, type MatchSummary, type NotificationKind, type PlayerRef, type PlayerStats } from '@l400/shared';

export interface UserRecord {
  id: string;
  displayName: string;
  isGuest: boolean;
}

export interface MatchPlayerRecord {
  seat: Seat;
  userId: string | null;
  isBot: boolean;
  displayName: string;
  team: 0 | 1;
}

export interface NewMatchRecord {
  id: string;
  roomCode: string;
  startedAt: Date;
  players: MatchPlayerRecord[];
}

export interface StoredEvent {
  /** Match sequence number after the action that produced the event. */
  seq: number;
  /** Position of the event within that action. */
  idx: number;
  type: GameEvent['type'];
  /** Full server-side event (may include dealt hands). NEVER exposed to clients. */
  payload: GameEvent;
  at: Date;
}

export interface PlayerFinalStats {
  seat: Seat;
  finalScore: number;
  bidsMade: number;
  bidsBroken: number;
  botTakeovers: number;
}

export interface FinishedMatchRecord {
  /** 'restarted' — the owner started the match over (D28): no winner, not counted. */
  status: 'completed' | 'abandoned' | 'restarted';
  endedAt: Date;
  result: MatchResult | null;
  finalScores: number[];
  roundsPlayed: number;
  decisiveRounds: number;
  players: PlayerFinalStats[];
}

export interface MatchRepository {
  upsertUser(user: UserRecord): Promise<void>;
  createMatch(match: NewMatchRecord): Promise<void>;
  appendEvents(matchId: string, events: StoredEvent[]): Promise<void>;
  saveRound(matchId: string, round: RoundResult): Promise<void>;
  markPlayerLeft(matchId: string, seat: Seat, at: Date): Promise<void>;
  /** Records the end of a match and returns the XP each human earned (D33; empty unless completed). */
  finishMatch(matchId: string, data: FinishedMatchRecord): Promise<XpAward[]>;
}

/** XP a player earned from a match, with their total before and after (for level-ups, D37). */
export interface XpAward {
  seat: Seat;
  userId: string;
  xp: number;
  before: number;
  after: number;
}

// ---------------------------------------------------------------------------
// Accounts and profiles (Phase 5a, D29–D33)
// ---------------------------------------------------------------------------

export interface AccountRecord {
  id: string;
  /** Supabase Auth user id; null for guests. */
  authId: string | null;
  username: string | null;
  displayName: string;
  avatar: string | null;
  xp: number;
  isGuest: boolean;
  deleted: boolean;
}

export interface StoredPhoto {
  contentType: string;
  bytes: Buffer;
  version: number;
}

export interface AccountRepository {
  getUser(id: string): Promise<AccountRecord | null>;
  findByAuthId(authId: string): Promise<AccountRecord | null>;
  findByUsernameKey(key: string): Promise<AccountRecord | null>;
  /** A new account for a Supabase login. */
  createAccount(a: { id: string; authId: string; displayName: string }): Promise<AccountRecord>;
  /** D30: the guest becomes the account — only while it is still an unlinked guest. */
  linkGuest(guestId: string, authId: string): Promise<boolean>;
  /** False when someone else already has a look-alike name. */
  setUsername(id: string, username: string, key: string): Promise<boolean>;
  setAvatar(id: string, avatar: string | null): Promise<void>;
  /** Stores the photo and returns its new version. */
  savePhoto(id: string, contentType: string, bytes: Buffer): Promise<number>;
  getPhoto(id: string): Promise<StoredPhoto | null>;
  /** Removes everything personal; past matches show "Deleted player". */
  deleteAccount(id: string): Promise<void>;
  /** Completed matches only (D32: bots included). */
  stats(userId: string): Promise<PlayerStats>;
  history(userId: string, opts: { before?: Date; limit: number }): Promise<MatchSummary[]>;
}

// ---------------------------------------------------------------------------
// Friends and notifications (Phase 5b, D34–D37)
// ---------------------------------------------------------------------------

export interface FriendRecord {
  user: AccountRecord;
  since: Date;
}

export interface RequestRecord {
  user: AccountRecord;
  at: Date;
}

export interface StoredNotification {
  id: string;
  userId: string;
  kind: NotificationKind;
  /** The other player it is about (who asked, accepted or invited). */
  subjectId: string | null;
  data: Record<string, unknown>;
  createdAt: Date;
  readAt: Date | null;
}

export interface SocialRepository {
  /** Accounts whose username starts with `prefix` (a search form, D34) — not deleted, not `exceptId`; exact match first, then shorter names. */
  searchAccounts(prefix: string, exceptId: string, limit: number): Promise<AccountRecord[]>;
  getUsers(ids: readonly string[]): Promise<AccountRecord[]>;
  friendIds(userId: string): Promise<string[]>;
  friends(userId: string): Promise<FriendRecord[]>;
  areFriends(a: string, b: string): Promise<boolean>;
  incomingRequests(userId: string): Promise<RequestRecord[]>;
  outgoingRequests(userId: string): Promise<RequestRecord[]>;
  hasRequest(fromId: string, toId: string): Promise<boolean>;
  /** False when it was already there. */
  addRequest(fromId: string, toId: string, at: Date): Promise<boolean>;
  /** False when there was none. */
  removeRequest(fromId: string, toId: string): Promise<boolean>;
  /** The request from → to becomes a friendship (a request back is dropped too); false when there was no such request. */
  acceptRequest(fromId: string, toId: string, at: Date): Promise<boolean>;
  /** False when they were not friends. */
  removeFriend(a: string, b: string): Promise<boolean>;
  /** Stores a notification and drops this player's oldest beyond `keep`. */
  addNotification(n: Omit<StoredNotification, 'readAt'>, keep: number): Promise<void>;
  /** Newest first. */
  notifications(userId: string, limit: number): Promise<StoredNotification[]>;
  /** Removes this player's notifications of a kind about another player; returns their ids. */
  removeNotifications(userId: string, kind: NotificationKind, subjectId: string): Promise<string[]>;
  markNotificationsRead(userId: string, at: Date): Promise<void>;
}

/** Everything the game server stores. */
export type Store = MatchRepository & AccountRepository & SocialRepository;

/** Search results order (D34): the exact name first, then shorter names, then alphabetical. */
export function bySearchRank(prefix: string) {
  return (a: { key: string }, b: { key: string }) =>
    Number(b.key === prefix) - Number(a.key === prefix) || a.key.length - b.key.length || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
}

export const DELETED_NAME = 'Deleted player';

/** A player's result in a completed match: leaving on purpose counts as a loss (D33). */
export function outcomeOf(result: MatchResult, team: 0 | 1, left: boolean): MatchOutcome {
  if (left) return 'loss';
  if (result.outcome === 'tie') return 'tie';
  return result.winningTeam === team ? 'win' : 'loss';
}

export function emptyStats(): PlayerStats {
  return { games: 0, wins: 0, losses: 0, ties: 0, winRate: 0, bidsMade: 0, bidsBroken: 0 };
}

export function finishStats(s: PlayerStats): PlayerStats {
  return { ...s, winRate: s.games ? Math.round((s.wins / s.games) * 100) : 0 };
}

type MemoryMatch = NewMatchRecord & {
  events: StoredEvent[];
  rounds: RoundResult[];
  leftAt: Partial<Record<Seat, Date>>;
  finished?: FinishedMatchRecord;
  xp: Partial<Record<Seat, number>>;
};

/** In-memory implementation for development and tests. */
export class MemoryMatchRepository implements Store {
  readonly users = new Map<string, AccountRecord>();
  readonly photos = new Map<string, StoredPhoto>();
  readonly matches = new Map<string, MemoryMatch>();

  async upsertUser(user: UserRecord): Promise<void> {
    const prev = this.users.get(user.id);
    this.users.set(user.id, prev ? { ...prev, displayName: user.displayName } : { ...user, authId: null, username: null, avatar: null, xp: 0, deleted: false });
  }

  async getUser(id: string): Promise<AccountRecord | null> {
    const u = this.users.get(id);
    return u ? { ...u } : null;
  }

  async findByAuthId(authId: string): Promise<AccountRecord | null> {
    for (const u of this.users.values()) if (u.authId === authId) return { ...u };
    return null;
  }

  async findByUsernameKey(key: string): Promise<AccountRecord | null> {
    for (const [id, k] of this.usernameKeys) if (k === key) return this.getUser(id);
    return null;
  }

  private readonly usernameKeys = new Map<string, string>();

  async createAccount(a: { id: string; authId: string; displayName: string }): Promise<AccountRecord> {
    const u: AccountRecord = { id: a.id, authId: a.authId, username: null, displayName: a.displayName, avatar: null, xp: 0, isGuest: false, deleted: false };
    this.users.set(a.id, u);
    return { ...u };
  }

  async linkGuest(guestId: string, authId: string): Promise<boolean> {
    const g = this.users.get(guestId);
    if (!g || !g.isGuest || g.authId || g.deleted || (await this.findByAuthId(authId))) return false;
    g.authId = authId;
    g.isGuest = false;
    return true;
  }

  async setUsername(id: string, username: string, key: string): Promise<boolean> {
    for (const [other, k] of this.usernameKeys) if (k === key && other !== id) return false;
    const u = this.users.get(id);
    if (!u) return false;
    u.username = username;
    u.displayName = username;
    this.usernameKeys.set(id, key);
    return true;
  }

  async setAvatar(id: string, avatar: string | null): Promise<void> {
    const u = this.users.get(id);
    if (u) u.avatar = avatar;
  }

  async savePhoto(id: string, contentType: string, bytes: Buffer): Promise<number> {
    const version = (this.photos.get(id)?.version ?? 0) + 1;
    this.photos.set(id, { contentType, bytes: Buffer.from(bytes), version });
    return version;
  }

  async getPhoto(id: string): Promise<StoredPhoto | null> {
    return this.photos.get(id) ?? null;
  }

  async deleteAccount(id: string): Promise<void> {
    const u = this.users.get(id);
    if (!u) return;
    Object.assign(u, { authId: null, username: null, displayName: DELETED_NAME, avatar: null, deleted: true, isGuest: true });
    this.usernameKeys.delete(id);
    this.photos.delete(id);
    for (const m of this.matches.values()) for (const p of m.players) if (p.userId === id) p.displayName = DELETED_NAME;
    // D34/D37: no friends, requests or notifications survive the account
    for (const [k, f] of this.friendships) if (f.userId === id || f.friendId === id) this.friendships.delete(k);
    for (const [k, r] of this.requests) if (r.fromId === id || r.toId === id) this.requests.delete(k);
    this.notes = this.notes.filter((n) => n.userId !== id && n.subjectId !== id);
  }

  private completedFor(userId: string) {
    const out: { m: MemoryMatch; seat: Seat; team: 0 | 1 }[] = [];
    for (const m of this.matches.values()) {
      if (m.finished?.status !== 'completed' || !m.finished.result) continue;
      const p = m.players.find((x) => x.userId === userId && !x.isBot);
      if (p) out.push({ m, seat: p.seat, team: p.team });
    }
    return out;
  }

  async stats(userId: string): Promise<PlayerStats> {
    const s = emptyStats();
    for (const { m, seat, team } of this.completedFor(userId)) {
      const f = m.finished as FinishedMatchRecord;
      const o = outcomeOf(f.result as MatchResult, team, m.leftAt[seat] !== undefined);
      s.games += 1;
      if (o === 'win') s.wins += 1;
      else if (o === 'tie') s.ties += 1;
      else s.losses += 1;
      const ps = f.players.find((x) => x.seat === seat);
      s.bidsMade += ps?.bidsMade ?? 0;
      s.bidsBroken += ps?.bidsBroken ?? 0;
    }
    return finishStats(s);
  }

  async history(userId: string, opts: { before?: Date; limit: number }): Promise<MatchSummary[]> {
    const ref = (p: MatchPlayerRecord): PlayerRef => {
      const u = p.userId ? this.users.get(p.userId) : undefined;
      return {
        displayName: u?.deleted ? DELETED_NAME : (u?.username ?? p.displayName),
        username: u && !u.deleted ? u.username : null,
        avatar: u && !u.deleted ? u.avatar : null,
        userId: p.isBot ? null : p.userId,
        isBot: p.isBot,
        deleted: u?.deleted ?? false,
      };
    };
    return this.completedFor(userId)
      .filter(({ m }) => !opts.before || (m.finished as FinishedMatchRecord).endedAt < opts.before)
      .sort((a, b) => (b.m.finished as FinishedMatchRecord).endedAt.getTime() - (a.m.finished as FinishedMatchRecord).endedAt.getTime())
      .slice(0, opts.limit)
      .map(({ m, seat, team }) => {
        const f = m.finished as FinishedMatchRecord;
        const left = m.leftAt[seat] !== undefined;
        const ps = f.players.find((x) => x.seat === seat);
        const scores = f.finalScores;
        return {
          matchId: m.id,
          endedAt: f.endedAt.toISOString(),
          result: outcomeOf(f.result as MatchResult, team, left),
          left,
          team,
          teamScores: [(scores[0] ?? 0) + (scores[2] ?? 0), (scores[1] ?? 0) + (scores[3] ?? 0)],
          myScore: scores[seat] ?? 0,
          bidsMade: ps?.bidsMade ?? 0,
          bidsBroken: ps?.bidsBroken ?? 0,
          xp: m.xp[seat] ?? 0,
          roundsPlayed: f.roundsPlayed,
          partner: (() => {
            const p = m.players.find((x) => x.team === team && x.seat !== seat);
            return p ? ref(p) : null;
          })(),
          opponents: m.players.filter((x) => x.team !== team).map(ref),
        } satisfies MatchSummary;
      });
  }

  async createMatch(match: NewMatchRecord): Promise<void> {
    for (const p of match.players) {
      if (p.userId && !this.users.has(p.userId)) await this.upsertUser({ id: p.userId, displayName: p.displayName, isGuest: true });
    }
    this.matches.set(match.id, { ...match, players: match.players.map((p) => ({ ...p })), events: [], rounds: [], leftAt: {}, xp: {} });
  }

  async appendEvents(matchId: string, events: StoredEvent[]): Promise<void> {
    this.require(matchId).events.push(...events);
  }

  async saveRound(matchId: string, round: RoundResult): Promise<void> {
    this.require(matchId).rounds.push(round);
  }

  async markPlayerLeft(matchId: string, seat: Seat, at: Date): Promise<void> {
    this.require(matchId).leftAt[seat] = at;
  }

  async finishMatch(matchId: string, data: FinishedMatchRecord): Promise<XpAward[]> {
    const m = this.require(matchId);
    m.finished = data;
    const out: XpAward[] = [];
    for (const a of xpAwards(data, m.players, m.leftAt)) {
      m.xp[a.seat] = a.xp;
      const u = this.users.get(a.userId);
      if (!u) continue;
      const before = u.xp;
      u.xp += a.xp;
      out.push({ ...a, before, after: u.xp });
    }
    return out;
  }

  // -------------------------------------------------------------------------
  // Friends and notifications (Phase 5b)
  // -------------------------------------------------------------------------

  readonly friendships = new Map<string, { userId: string; friendId: string; since: Date }>();
  readonly requests = new Map<string, { fromId: string; toId: string; at: Date }>();
  notes: StoredNotification[] = [];

  async searchAccounts(prefix: string, exceptId: string, limit: number): Promise<AccountRecord[]> {
    const found: { key: string; u: AccountRecord }[] = [];
    for (const [id, key] of this.usernameKeys) {
      const u = this.users.get(id);
      if (u && !u.deleted && !u.isGuest && id !== exceptId && key.startsWith(prefix)) found.push({ key, u: { ...u } });
    }
    return found
      .sort(bySearchRank(prefix))
      .slice(0, limit)
      .map((f) => f.u);
  }

  async getUsers(ids: readonly string[]): Promise<AccountRecord[]> {
    return ids.flatMap((id) => {
      const u = this.users.get(id);
      return u ? [{ ...u }] : [];
    });
  }

  async friendIds(userId: string): Promise<string[]> {
    return [...this.friendships.values()].filter((f) => f.userId === userId).map((f) => f.friendId);
  }

  async friends(userId: string): Promise<FriendRecord[]> {
    return [...this.friendships.values()]
      .filter((f) => f.userId === userId)
      .flatMap((f) => {
        const u = this.users.get(f.friendId);
        return u && !u.deleted ? [{ user: { ...u }, since: f.since }] : [];
      });
  }

  async areFriends(a: string, b: string): Promise<boolean> {
    return this.friendships.has(`${a}:${b}`);
  }

  private requestList(match: (r: { fromId: string; toId: string }) => string | null): RequestRecord[] {
    return [...this.requests.values()].flatMap((r) => {
      const other = match(r);
      const u = other ? this.users.get(other) : undefined;
      return u && !u.deleted ? [{ user: { ...u }, at: r.at }] : [];
    });
  }

  async incomingRequests(userId: string): Promise<RequestRecord[]> {
    return this.requestList((r) => (r.toId === userId ? r.fromId : null));
  }

  async outgoingRequests(userId: string): Promise<RequestRecord[]> {
    return this.requestList((r) => (r.fromId === userId ? r.toId : null));
  }

  async hasRequest(fromId: string, toId: string): Promise<boolean> {
    return this.requests.has(`${fromId}:${toId}`);
  }

  async addRequest(fromId: string, toId: string, at: Date): Promise<boolean> {
    const k = `${fromId}:${toId}`;
    if (this.requests.has(k)) return false;
    this.requests.set(k, { fromId, toId, at });
    return true;
  }

  async removeRequest(fromId: string, toId: string): Promise<boolean> {
    return this.requests.delete(`${fromId}:${toId}`);
  }

  async acceptRequest(fromId: string, toId: string, at: Date): Promise<boolean> {
    if (!this.requests.delete(`${fromId}:${toId}`)) return false;
    this.requests.delete(`${toId}:${fromId}`);
    if (!this.friendships.has(`${fromId}:${toId}`)) {
      this.friendships.set(`${fromId}:${toId}`, { userId: fromId, friendId: toId, since: at });
      this.friendships.set(`${toId}:${fromId}`, { userId: toId, friendId: fromId, since: at });
    }
    return true;
  }

  async removeFriend(a: string, b: string): Promise<boolean> {
    const had = this.friendships.delete(`${a}:${b}`);
    return this.friendships.delete(`${b}:${a}`) || had;
  }

  async addNotification(n: Omit<StoredNotification, 'readAt'>, keep: number): Promise<void> {
    this.notes.push({ ...n, data: structuredClone(n.data), readAt: null });
    const mine = this.notes.filter((x) => x.userId === n.userId).reverse().sort(newestFirst);
    const drop = new Set(mine.slice(keep).map((x) => x.id));
    if (drop.size) this.notes = this.notes.filter((x) => !drop.has(x.id));
  }

  async notifications(userId: string, limit: number): Promise<StoredNotification[]> {
    return this.notes
      .filter((n) => n.userId === userId)
      .reverse() // stable sort: of two made in the same millisecond, the later one stays first
      .sort(newestFirst)
      .slice(0, limit)
      .map((n) => ({ ...n, data: structuredClone(n.data) }));
  }

  async removeNotifications(userId: string, kind: NotificationKind, subjectId: string): Promise<string[]> {
    const gone = this.notes.filter((n) => n.userId === userId && n.kind === kind && n.subjectId === subjectId).map((n) => n.id);
    if (gone.length) this.notes = this.notes.filter((n) => !gone.includes(n.id));
    return gone;
  }

  async markNotificationsRead(userId: string, at: Date): Promise<void> {
    for (const n of this.notes) if (n.userId === userId && !n.readAt) n.readAt = at;
  }

  private require(matchId: string) {
    const m = this.matches.get(matchId);
    if (!m) throw new Error(`Unknown match ${matchId}`);
    return m;
  }
}

/** Newest first. */
function newestFirst(a: StoredNotification, b: StoredNotification): number {
  return b.createdAt.getTime() - a.createdAt.getTime();
}

/** D33: XP for each human of a completed match (nothing for abandoned or restarted ones). */
export function xpAwards(
  data: FinishedMatchRecord,
  players: { seat: Seat; userId: string | null; isBot: boolean; team: 0 | 1 }[],
  leftAt: Partial<Record<Seat, Date | null>>,
): { seat: Seat; userId: string; xp: number }[] {
  const r = data.result;
  if (data.status !== 'completed' || !r) return [];
  return players
    .filter((p) => p.userId && !p.isBot)
    .map((p) => {
      const left = !!leftAt[p.seat];
      const made = data.players.find((x) => x.seat === p.seat)?.bidsMade ?? 0;
      return { seat: p.seat, userId: p.userId as string, xp: matchXp(outcomeOf(r, p.team, left), made, left) };
    });
}
