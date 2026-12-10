import type { MatchResult, RoundResult, Seat } from '@l400/engine';
import type { MatchSummary, PlayerRef, PlayerStats } from '@l400/shared';
import { and, desc, eq, inArray, isNotNull, lt, sql } from 'drizzle-orm';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import {
  type AccountRecord,
  DELETED_NAME,
  emptyStats,
  type FinishedMatchRecord,
  finishStats,
  type NewMatchRecord,
  outcomeOf,
  type Store,
  type StoredEvent,
  type StoredPhoto,
  type UserRecord,
  xpAwards,
} from './repository';
import * as schema from './schema';

function account(u: typeof schema.users.$inferSelect): AccountRecord {
  return {
    id: u.id,
    authId: u.authId,
    username: u.username,
    displayName: u.displayName,
    avatar: u.avatar,
    xp: u.xp,
    isGuest: u.isGuest,
    deleted: u.deletedAt !== null,
  };
}

/** Postgres unique violation. */
function isUniqueViolation(err: unknown): boolean {
  const e = err as { code?: string; cause?: { code?: string } };
  return e?.code === '23505' || e?.cause?.code === '23505';
}

export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;

/** Postgres implementation (node-postgres in production, PGlite in tests). */
export class DrizzleMatchRepository implements Store {
  constructor(private readonly db: Db) {}

  async upsertUser(user: UserRecord): Promise<void> {
    await this.db
      .insert(schema.users)
      .values({ id: user.id, displayName: user.displayName, isGuest: user.isGuest })
      .onConflictDoUpdate({ target: schema.users.id, set: { displayName: user.displayName } });
  }

  async createMatch(match: NewMatchRecord): Promise<void> {
    await this.db.transaction(async (tx) => {
      const humans = match.players.filter((p) => p.userId !== null);
      if (humans.length > 0) {
        // Make sure every human exists (FK) even if their login was not persisted.
        await tx
          .insert(schema.users)
          .values(humans.map((p) => ({ id: p.userId as string, displayName: p.displayName, isGuest: true })))
          .onConflictDoNothing({ target: schema.users.id });
      }
      await tx.insert(schema.matches).values({
        id: match.id,
        roomCode: match.roomCode,
        status: 'in_progress',
        startedAt: match.startedAt,
      });
      await tx.insert(schema.matchPlayers).values(
        match.players.map((p) => ({
          matchId: match.id,
          seat: p.seat,
          userId: p.userId,
          isBot: p.isBot,
          displayName: p.displayName,
          team: p.team,
        })),
      );
    });
  }

  async appendEvents(matchId: string, events: StoredEvent[]): Promise<void> {
    if (events.length === 0) return;
    await this.db.insert(schema.matchEvents).values(
      events.map((e) => ({
        matchId,
        seq: e.seq,
        idx: e.idx,
        type: e.type,
        payload: e.payload,
        createdAt: e.at,
      })),
    );
  }

  async saveRound(matchId: string, r: RoundResult): Promise<void> {
    await this.db.insert(schema.roundResults).values({
      matchId,
      roundNumber: r.number,
      decisive: r.decisive,
      dealer: r.dealer,
      bids: r.bids,
      tricksWon: r.tricksWon,
      roundScores: r.roundScores,
      scoresAfter: r.scoresAfter,
    });
  }

  async markPlayerLeft(matchId: string, seat: Seat, at: Date): Promise<void> {
    await this.db
      .update(schema.matchPlayers)
      .set({ leftAt: at })
      .where(and(eq(schema.matchPlayers.matchId, matchId), eq(schema.matchPlayers.seat, seat)));
  }

  async finishMatch(matchId: string, data: FinishedMatchRecord): Promise<void> {
    const r = data.result;
    await this.db.transaction(async (tx) => {
      await tx
        .update(schema.matches)
        .set({
          status: data.status,
          endedAt: data.endedAt,
          outcome: r ? r.outcome : null,
          winningTeam: r && r.outcome === 'win' ? r.winningTeam : null,
          winBy: r && r.outcome === 'win' ? r.by : null,
          finalScores: data.finalScores,
          roundsPlayed: data.roundsPlayed,
          decisiveRounds: data.decisiveRounds,
        })
        .where(eq(schema.matches.id, matchId));
      for (const p of data.players) {
        await tx
          .update(schema.matchPlayers)
          .set({
            finalScore: p.finalScore,
            bidsMade: p.bidsMade,
            bidsBroken: p.bidsBroken,
            botTakeovers: sql`${schema.matchPlayers.botTakeovers} + ${p.botTakeovers}`,
          })
          .where(and(eq(schema.matchPlayers.matchId, matchId), eq(schema.matchPlayers.seat, p.seat)));
      }
      // D33: XP for the humans of a completed match, in the same transaction
      const rows = await tx.select().from(schema.matchPlayers).where(eq(schema.matchPlayers.matchId, matchId));
      const players = rows.map((p) => ({ seat: p.seat as Seat, userId: p.userId, isBot: p.isBot, team: p.team as 0 | 1 }));
      const leftAt = Object.fromEntries(rows.map((p) => [p.seat, p.leftAt])) as Partial<Record<Seat, Date | null>>;
      for (const a of xpAwards(data, players, leftAt)) {
        await tx
          .update(schema.matchPlayers)
          .set({ xpEarned: a.xp })
          .where(and(eq(schema.matchPlayers.matchId, matchId), eq(schema.matchPlayers.seat, a.seat)));
        await tx
          .update(schema.users)
          .set({ xp: sql`${schema.users.xp} + ${a.xp}` })
          .where(eq(schema.users.id, a.userId));
      }
    });
  }

  // -------------------------------------------------------------------------
  // Accounts and profiles (Phase 5a)
  // -------------------------------------------------------------------------

  async getUser(id: string): Promise<AccountRecord | null> {
    const [u] = await this.db.select().from(schema.users).where(eq(schema.users.id, id));
    return u ? account(u) : null;
  }

  async findByAuthId(authId: string): Promise<AccountRecord | null> {
    const [u] = await this.db.select().from(schema.users).where(eq(schema.users.authId, authId));
    return u ? account(u) : null;
  }

  async findByUsernameKey(key: string): Promise<AccountRecord | null> {
    const [u] = await this.db.select().from(schema.users).where(eq(schema.users.usernameKey, key));
    return u ? account(u) : null;
  }

  async createAccount(a: { id: string; authId: string; displayName: string }): Promise<AccountRecord> {
    const [u] = await this.db
      .insert(schema.users)
      .values({ id: a.id, authId: a.authId, displayName: a.displayName, isGuest: false, updatedAt: new Date() })
      .returning();
    return account(u as typeof schema.users.$inferSelect);
  }

  async linkGuest(guestId: string, authId: string): Promise<boolean> {
    try {
      const linked = await this.db
        .update(schema.users)
        .set({ authId, isGuest: false, updatedAt: new Date() })
        .where(and(eq(schema.users.id, guestId), eq(schema.users.isGuest, true), sql`${schema.users.authId} is null`, sql`${schema.users.deletedAt} is null`))
        .returning({ id: schema.users.id });
      return linked.length === 1;
    } catch (err) {
      if (isUniqueViolation(err)) return false; // that login already belongs to an account
      throw err;
    }
  }

  async setUsername(id: string, username: string, key: string): Promise<boolean> {
    try {
      const done = await this.db
        .update(schema.users)
        .set({ username, usernameKey: key, displayName: username, updatedAt: new Date() })
        .where(eq(schema.users.id, id))
        .returning({ id: schema.users.id });
      return done.length === 1;
    } catch (err) {
      if (isUniqueViolation(err)) return false;
      throw err;
    }
  }

  async setAvatar(id: string, avatar: string | null): Promise<void> {
    await this.db.update(schema.users).set({ avatar, updatedAt: new Date() }).where(eq(schema.users.id, id));
  }

  async savePhoto(id: string, contentType: string, bytes: Buffer): Promise<number> {
    const [row] = await this.db
      .insert(schema.userPhotos)
      .values({ userId: id, contentType, bytes, version: 1 })
      .onConflictDoUpdate({
        target: schema.userPhotos.userId,
        set: { contentType, bytes, version: sql`${schema.userPhotos.version} + 1`, updatedAt: new Date() },
      })
      .returning({ version: schema.userPhotos.version });
    return (row as { version: number }).version;
  }

  async getPhoto(id: string): Promise<StoredPhoto | null> {
    const [p] = await this.db.select().from(schema.userPhotos).where(eq(schema.userPhotos.userId, id));
    return p ? { contentType: p.contentType, bytes: p.bytes, version: p.version } : null;
  }

  async deleteAccount(id: string): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx.delete(schema.userPhotos).where(eq(schema.userPhotos.userId, id));
      await tx
        .update(schema.users)
        .set({ authId: null, username: null, usernameKey: null, avatar: null, displayName: DELETED_NAME, isGuest: true, deletedAt: new Date(), updatedAt: new Date() })
        .where(eq(schema.users.id, id));
      await tx.update(schema.matchPlayers).set({ displayName: DELETED_NAME }).where(eq(schema.matchPlayers.userId, id));
    });
  }

  /** This player's rows in completed matches. */
  private completed(userId: string) {
    return and(eq(schema.matchPlayers.userId, userId), eq(schema.matchPlayers.isBot, false), eq(schema.matches.status, 'completed'), isNotNull(schema.matches.outcome));
  }

  async stats(userId: string): Promise<PlayerStats> {
    const rows = await this.db
      .select({
        team: schema.matchPlayers.team,
        left: schema.matchPlayers.leftAt,
        made: schema.matchPlayers.bidsMade,
        broken: schema.matchPlayers.bidsBroken,
        outcome: schema.matches.outcome,
        winningTeam: schema.matches.winningTeam,
      })
      .from(schema.matchPlayers)
      .innerJoin(schema.matches, eq(schema.matches.id, schema.matchPlayers.matchId))
      .where(this.completed(userId));
    const s = emptyStats();
    for (const r of rows) {
      const o = outcomeOf(resultOf(r.outcome, r.winningTeam), r.team as 0 | 1, r.left !== null);
      s.games += 1;
      if (o === 'win') s.wins += 1;
      else if (o === 'tie') s.ties += 1;
      else s.losses += 1;
      s.bidsMade += r.made;
      s.bidsBroken += r.broken;
    }
    return finishStats(s);
  }

  async history(userId: string, opts: { before?: Date; limit: number }): Promise<MatchSummary[]> {
    const mine = await this.db
      .select({ mp: schema.matchPlayers, m: schema.matches })
      .from(schema.matchPlayers)
      .innerJoin(schema.matches, eq(schema.matches.id, schema.matchPlayers.matchId))
      .where(opts.before ? and(this.completed(userId), lt(schema.matches.endedAt, opts.before)) : this.completed(userId))
      .orderBy(desc(schema.matches.endedAt))
      .limit(opts.limit);
    if (mine.length === 0) return [];
    const others = await this.db
      .select({ mp: schema.matchPlayers, u: schema.users })
      .from(schema.matchPlayers)
      .leftJoin(schema.users, eq(schema.users.id, schema.matchPlayers.userId))
      .where(inArray(schema.matchPlayers.matchId, mine.map((x) => x.m.id)));
    const ref = (o: (typeof others)[number]): PlayerRef => {
      const deleted = !!o.u?.deletedAt;
      return {
        displayName: deleted ? DELETED_NAME : (o.u?.username ?? o.mp.displayName),
        username: deleted ? null : (o.u?.username ?? null),
        avatar: deleted ? null : (o.u?.avatar ?? null),
        userId: o.mp.isBot ? null : o.mp.userId,
        isBot: o.mp.isBot,
        deleted,
      };
    };
    return mine.map(({ mp, m }) => {
      const team = mp.team as 0 | 1;
      const left = mp.leftAt !== null;
      const seats = others.filter((o) => o.mp.matchId === m.id && o.mp.seat !== mp.seat);
      const scores = m.finalScores ?? [];
      return {
        matchId: m.id,
        endedAt: (m.endedAt ?? m.startedAt).toISOString(),
        result: outcomeOf(resultOf(m.outcome, m.winningTeam), team, left),
        left,
        team,
        teamScores: [(scores[0] ?? 0) + (scores[2] ?? 0), (scores[1] ?? 0) + (scores[3] ?? 0)],
        myScore: mp.finalScore ?? scores[mp.seat] ?? 0,
        bidsMade: mp.bidsMade,
        bidsBroken: mp.bidsBroken,
        xp: mp.xpEarned,
        roundsPlayed: m.roundsPlayed,
        partner: (() => {
          const p = seats.find((o) => o.mp.team === team);
          return p ? ref(p) : null;
        })(),
        opponents: seats.filter((o) => o.mp.team !== team).sort((a, b) => a.mp.seat - b.mp.seat).map(ref),
      };
    });
  }
}

/** The stored outcome as the engine's MatchResult shape (only what outcomeOf needs). */
function resultOf(outcome: string | null, winningTeam: number | null): MatchResult {
  return (outcome === 'tie' ? { outcome: 'tie' } : { outcome: 'win', winningTeam: (winningTeam ?? 0) as 0 | 1 }) as MatchResult;
}
