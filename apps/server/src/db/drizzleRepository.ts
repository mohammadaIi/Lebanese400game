import type { RoundResult, Seat } from '@l400/engine';
import { and, eq, sql } from 'drizzle-orm';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import type { FinishedMatchRecord, MatchRepository, NewMatchRecord, StoredEvent, UserRecord } from './repository';
import * as schema from './schema';

export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;

/** Postgres implementation (node-postgres in production, PGlite in tests). */
export class DrizzleMatchRepository implements MatchRepository {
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
    });
  }
}
