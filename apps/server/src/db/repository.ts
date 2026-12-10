/**
 * Persistence boundary. Rooms call these methods fire-and-forget (in order, per
 * room); a failing database never stops a live match.
 */
import type { GameEvent, MatchResult, RoundResult, Seat } from '@l400/engine';
import { matchXp, type MatchOutcome, type MatchSummary, type PlayerRef, type PlayerStats } from '@l400/shared';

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
  finishMatch(matchId: string, data: FinishedMatchRecord): Promise<void>;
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

/** Everything the game server stores. */
export type Store = MatchRepository & AccountRepository;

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

  async finishMatch(matchId: string, data: FinishedMatchRecord): Promise<void> {
    const m = this.require(matchId);
    m.finished = data;
    for (const a of xpAwards(data, m.players, m.leftAt)) {
      m.xp[a.seat] = a.xp;
      const u = this.users.get(a.userId);
      if (u) u.xp += a.xp;
    }
  }

  private require(matchId: string) {
    const m = this.matches.get(matchId);
    if (!m) throw new Error(`Unknown match ${matchId}`);
    return m;
  }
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
