/**
 * Persistence boundary. Rooms call these methods fire-and-forget (in order, per
 * room); a failing database never stops a live match.
 */
import type { GameEvent, MatchResult, RoundResult, Seat } from '@l400/engine';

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

/** In-memory implementation for development and tests. */
export class MemoryMatchRepository implements MatchRepository {
  readonly users = new Map<string, UserRecord>();
  readonly matches = new Map<
    string,
    NewMatchRecord & {
      events: StoredEvent[];
      rounds: RoundResult[];
      leftAt: Partial<Record<Seat, Date>>;
      finished?: FinishedMatchRecord;
    }
  >();

  async upsertUser(user: UserRecord): Promise<void> {
    this.users.set(user.id, { ...user });
  }

  async createMatch(match: NewMatchRecord): Promise<void> {
    this.matches.set(match.id, { ...match, events: [], rounds: [], leftAt: {} });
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
    this.require(matchId).finished = data;
  }

  private require(matchId: string) {
    const m = this.matches.get(matchId);
    if (!m) throw new Error(`Unknown match ${matchId}`);
    return m;
  }
}
