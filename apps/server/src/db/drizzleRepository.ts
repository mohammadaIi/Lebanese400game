import type { MatchResult, RoundResult, Seat } from '@l400/engine';
import {
  type AccountSettings,
  type AchievementFacts,
  type MatchSummary,
  type NotificationKind,
  type PlayerRef,
  type PlayerStats,
  type PrivacySwitch,
  type RankedTotals,
  readSettings,
} from '@l400/shared';
import { and, desc, eq, gte, inArray, isNotNull, isNull, like, lt, ne, or, type SQLWrapper, sql } from 'drizzle-orm';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import {
  type AccountRecord,
  bySearchRank,
  type CompletedRow,
  DELETED_NAME,
  factsFrom,
  type FinishedMatchRecord,
  type FriendRecord,
  type NewMatchRecord,
  outcomeOf,
  type PushDevice,
  type RequestRecord,
  statsFrom,
  type Store,
  type StoredAchievement,
  type StoredEvent,
  type StoredNotification,
  type StoredPhoto,
  type UserRecord,
  type XpAward,
  xpAwards,
} from './repository';
import * as schema from './schema';

/** D42 — the player switched this privacy setting off (no settings row, or no such switch stored, means on). */
function switchedOff(userId: SQLWrapper, key: PrivacySwitch) {
  // `key` is one of the shared switch names, never user input
  return sql`exists (select 1 from ${schema.userSettings} s where s.user_id = ${userId} and s.data #>> ${sql.raw(`'{privacy,${key}}'`)} = 'false')`;
}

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

  async finishMatch(matchId: string, data: FinishedMatchRecord): Promise<XpAward[]> {
    const r = data.result;
    return this.db.transaction(async (tx) => {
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
            bestBidMade: p.bestBidMade,
            aceOfHearts: p.aceOfHearts,
          })
          .where(and(eq(schema.matchPlayers.matchId, matchId), eq(schema.matchPlayers.seat, p.seat)));
      }
      // D33: XP for the humans of a completed match, in the same transaction
      const rows = await tx.select().from(schema.matchPlayers).where(eq(schema.matchPlayers.matchId, matchId));
      const players = rows.map((p) => ({ seat: p.seat as Seat, userId: p.userId, isBot: p.isBot, team: p.team as 0 | 1 }));
      const leftAt = Object.fromEntries(rows.map((p) => [p.seat, p.leftAt])) as Partial<Record<Seat, Date | null>>;
      const out: XpAward[] = [];
      for (const a of xpAwards(data, players, leftAt)) {
        await tx
          .update(schema.matchPlayers)
          .set({ xpEarned: a.xp })
          .where(and(eq(schema.matchPlayers.matchId, matchId), eq(schema.matchPlayers.seat, a.seat)));
        const [u] = await tx
          .update(schema.users)
          .set({ xp: sql`${schema.users.xp} + ${a.xp}` })
          .where(eq(schema.users.id, a.userId))
          .returning({ xp: schema.users.xp });
        if (u) out.push({ ...a, before: u.xp - a.xp, after: u.xp });
      }
      return out;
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
      // D34/D37: no friends, requests or notifications survive the account
      await tx.delete(schema.friendships).where(or(eq(schema.friendships.userId, id), eq(schema.friendships.friendId, id)));
      await tx.delete(schema.friendRequests).where(or(eq(schema.friendRequests.fromId, id), eq(schema.friendRequests.toId, id)));
      await tx.delete(schema.notifications).where(or(eq(schema.notifications.userId, id), eq(schema.notifications.subjectId, id)));
      await tx.delete(schema.userAchievements).where(eq(schema.userAchievements.userId, id)); // D39: badges go with the account
      await tx.delete(schema.userSettings).where(eq(schema.userSettings.userId, id)); // D43: and so do the settings
      await tx.delete(schema.pushDevices).where(eq(schema.pushDevices.userId, id)); // D53: no more push
    });
  }

  /** This player's rows in completed matches. */
  private completed(userId: string) {
    return and(eq(schema.matchPlayers.userId, userId), eq(schema.matchPlayers.isBot, false), eq(schema.matches.status, 'completed'), isNotNull(schema.matches.outcome));
  }

  /** This player's completed matches, oldest first (stats D33/D40, badges D39). */
  private async rowsFor(userId: string): Promise<CompletedRow[]> {
    const rows = await this.db
      .select({
        team: schema.matchPlayers.team,
        left: schema.matchPlayers.leftAt,
        made: schema.matchPlayers.bidsMade,
        broken: schema.matchPlayers.bidsBroken,
        bestBidMade: schema.matchPlayers.bestBidMade,
        aceOfHearts: schema.matchPlayers.aceOfHearts,
        outcome: schema.matches.outcome,
        winningTeam: schema.matches.winningTeam,
      })
      .from(schema.matchPlayers)
      .innerJoin(schema.matches, eq(schema.matches.id, schema.matchPlayers.matchId))
      .where(this.completed(userId))
      .orderBy(schema.matches.endedAt, schema.matches.id);
    return rows.map((r) => ({
      outcome: outcomeOf(resultOf(r.outcome, r.winningTeam), r.team as 0 | 1, r.left !== null),
      left: r.left !== null,
      bidsMade: r.made,
      bidsBroken: r.broken,
      bestBidMade: r.bestBidMade,
      aceOfHearts: r.aceOfHearts,
    }));
  }

  async stats(userId: string): Promise<PlayerStats> {
    return statsFrom(await this.rowsFor(userId));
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

  // -------------------------------------------------------------------------
  // Friends and notifications (Phase 5b, D34–D37)
  // -------------------------------------------------------------------------

  async searchAccounts(prefix: string, exceptId: string, limit: number): Promise<AccountRecord[]> {
    // the prefix is a search form (letters, digits, `_`); `_` must not act as a LIKE wildcard
    const pattern = `${prefix.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    const rows = await this.db
      .select()
      .from(schema.users)
      .where(
        and(
          like(schema.users.usernameKey, pattern),
          isNull(schema.users.deletedAt),
          eq(schema.users.isGuest, false),
          ne(schema.users.id, exceptId),
          sql`not ${switchedOff(schema.users.id, 'friendRequests')}`, // D42: not taking requests → not in search
        ),
      )
      .orderBy(sql`(${schema.users.usernameKey} = ${prefix}) desc`, sql`length(${schema.users.usernameKey})`, schema.users.usernameKey)
      .limit(limit);
    // the database's collation may order names differently: settle the order here
    return rows
      .map((u) => ({ key: u.usernameKey as string, u: account(u) }))
      .sort(bySearchRank(prefix))
      .map((r) => r.u);
  }

  async getUsers(ids: readonly string[]): Promise<AccountRecord[]> {
    if (ids.length === 0) return [];
    const rows = await this.db.select().from(schema.users).where(inArray(schema.users.id, [...ids]));
    return rows.map(account);
  }

  async friendIds(userId: string): Promise<string[]> {
    const rows = await this.db.select({ id: schema.friendships.friendId }).from(schema.friendships).where(eq(schema.friendships.userId, userId));
    return rows.map((r) => r.id);
  }

  async friends(userId: string): Promise<FriendRecord[]> {
    const rows = await this.db
      .select({ u: schema.users, since: schema.friendships.createdAt })
      .from(schema.friendships)
      .innerJoin(schema.users, eq(schema.users.id, schema.friendships.friendId))
      .where(and(eq(schema.friendships.userId, userId), isNull(schema.users.deletedAt)));
    return rows.map((r) => ({ user: account(r.u), since: r.since }));
  }

  async areFriends(a: string, b: string): Promise<boolean> {
    const [row] = await this.db
      .select({ id: schema.friendships.friendId })
      .from(schema.friendships)
      .where(and(eq(schema.friendships.userId, a), eq(schema.friendships.friendId, b)));
    return !!row;
  }

  private async requestList(mine: 'to' | 'from', userId: string): Promise<RequestRecord[]> {
    const fr = schema.friendRequests;
    const rows = await this.db
      .select({ u: schema.users, at: fr.createdAt })
      .from(fr)
      .innerJoin(schema.users, eq(schema.users.id, mine === 'to' ? fr.fromId : fr.toId))
      .where(and(eq(mine === 'to' ? fr.toId : fr.fromId, userId), isNull(schema.users.deletedAt)));
    return rows.map((r) => ({ user: account(r.u), at: r.at }));
  }

  incomingRequests(userId: string): Promise<RequestRecord[]> {
    return this.requestList('to', userId);
  }

  outgoingRequests(userId: string): Promise<RequestRecord[]> {
    return this.requestList('from', userId);
  }

  async hasRequest(fromId: string, toId: string): Promise<boolean> {
    const fr = schema.friendRequests;
    const [row] = await this.db.select({ id: fr.fromId }).from(fr).where(and(eq(fr.fromId, fromId), eq(fr.toId, toId)));
    return !!row;
  }

  async addRequest(fromId: string, toId: string, at: Date): Promise<boolean> {
    const rows = await this.db.insert(schema.friendRequests).values({ fromId, toId, createdAt: at }).onConflictDoNothing().returning({ id: schema.friendRequests.fromId });
    return rows.length === 1;
  }

  async removeRequest(fromId: string, toId: string): Promise<boolean> {
    const fr = schema.friendRequests;
    const rows = await this.db
      .delete(fr)
      .where(and(eq(fr.fromId, fromId), eq(fr.toId, toId)))
      .returning({ id: fr.fromId });
    return rows.length === 1;
  }

  async acceptRequest(fromId: string, toId: string, at: Date): Promise<boolean> {
    const fr = schema.friendRequests;
    return this.db.transaction(async (tx) => {
      const gone = await tx
        .delete(fr)
        .where(and(eq(fr.fromId, fromId), eq(fr.toId, toId)))
        .returning({ id: fr.fromId });
      if (gone.length === 0) return false;
      await tx.delete(fr).where(and(eq(fr.fromId, toId), eq(fr.toId, fromId)));
      await tx
        .insert(schema.friendships)
        .values([
          { userId: fromId, friendId: toId, createdAt: at },
          { userId: toId, friendId: fromId, createdAt: at },
        ])
        .onConflictDoNothing();
      return true;
    });
  }

  async removeFriend(a: string, b: string): Promise<boolean> {
    const f = schema.friendships;
    const rows = await this.db
      .delete(f)
      .where(or(and(eq(f.userId, a), eq(f.friendId, b)), and(eq(f.userId, b), eq(f.friendId, a))))
      .returning({ id: f.userId });
    return rows.length > 0;
  }

  async addNotification(n: Omit<StoredNotification, 'readAt'>, keep: number): Promise<void> {
    const t = schema.notifications;
    await this.db.transaction(async (tx) => {
      await tx.insert(t).values({ id: n.id, userId: n.userId, kind: n.kind, subjectId: n.subjectId, data: n.data, createdAt: n.createdAt });
      const older = tx.select({ id: t.id }).from(t).where(eq(t.userId, n.userId)).orderBy(desc(t.createdAt), desc(t.id)).offset(keep);
      await tx.delete(t).where(and(eq(t.userId, n.userId), inArray(t.id, older)));
    });
  }

  async notifications(userId: string, limit: number): Promise<StoredNotification[]> {
    const t = schema.notifications;
    const rows = await this.db.select().from(t).where(eq(t.userId, userId)).orderBy(desc(t.createdAt), desc(t.id)).limit(limit);
    return rows.map((r) => ({
      id: r.id,
      userId: r.userId,
      kind: r.kind as NotificationKind,
      subjectId: r.subjectId,
      data: r.data as Record<string, unknown>,
      createdAt: r.createdAt,
      readAt: r.readAt,
    }));
  }

  async removeNotifications(userId: string, kind: NotificationKind, subjectId: string): Promise<string[]> {
    const t = schema.notifications;
    const rows = await this.db
      .delete(t)
      .where(and(eq(t.userId, userId), eq(t.kind, kind), eq(t.subjectId, subjectId)))
      .returning({ id: t.id });
    return rows.map((r) => r.id);
  }

  async markNotificationsRead(userId: string, at: Date): Promise<void> {
    const t = schema.notifications;
    await this.db
      .update(t)
      .set({ readAt: at })
      .where(and(eq(t.userId, userId), isNull(t.readAt)));
  }

  // -------------------------------------------------------------------------
  // Rankings and achievements (Phase 5c, D38–D40)
  // -------------------------------------------------------------------------

  async rankedTotals(since: Date | null): Promise<RankedTotals[]> {
    const mp = schema.matchPlayers;
    const m = schema.matches;
    const u = schema.users;
    const won = sql<number>`(count(*) filter (where ${m.outcome} = 'win' and ${m.winningTeam} = ${mp.team} and ${mp.leftAt} is null))::int`;
    const rows = await this.db
      .select({ userId: u.id, username: u.username, games: sql<number>`count(*)::int`, wins: won })
      .from(mp)
      .innerJoin(m, eq(m.id, mp.matchId))
      .innerJoin(u, eq(u.id, mp.userId))
      .where(
        and(
          eq(mp.isBot, false),
          eq(m.status, 'completed'),
          isNotNull(m.outcome),
          since ? gte(m.endedAt, since) : undefined,
          // D32: at least one other human at the table
          sql`exists (select 1 from ${mp} o where o.match_id = ${mp.matchId} and o.seat <> ${mp.seat} and not o.is_bot and o.user_id is not null)`,
          // D38: listed accounts only, D42: not hidden from the rankings
          eq(u.isGuest, false),
          isNull(u.deletedAt),
          isNotNull(u.username),
          sql`not ${switchedOff(u.id, 'rankings')}`,
        ),
      )
      .groupBy(u.id, u.username)
      .having(sql`${won} > 0`);
    return rows.map((r) => ({ userId: r.userId, username: r.username as string, wins: Number(r.wins), games: Number(r.games) }));
  }

  async achievementFacts(userId: string): Promise<AchievementFacts> {
    return factsFrom(await this.rowsFor(userId));
  }

  async achievements(userId: string): Promise<StoredAchievement[]> {
    const t = schema.userAchievements;
    const rows = await this.db.select().from(t).where(eq(t.userId, userId));
    return rows.map((r) => ({ id: r.achievementId, at: r.unlockedAt, matchId: r.matchId }));
  }

  async unlockAchievements(userId: string, ids: readonly string[], matchId: string | null, at: Date): Promise<string[]> {
    const unique = [...new Set(ids)];
    if (unique.length === 0) return [];
    const t = schema.userAchievements;
    const rows = await this.db
      .insert(t)
      .values(unique.map((achievementId) => ({ userId, achievementId, unlockedAt: at, matchId })))
      .onConflictDoNothing({ target: [t.userId, t.achievementId] })
      .returning({ id: t.achievementId });
    return unique.filter((id) => rows.some((r) => r.id === id));
  }

  // -------------------------------------------------------------------------
  // Settings (Phase 5d, D41–D43)
  // -------------------------------------------------------------------------

  async getSettings(userId: string): Promise<AccountSettings> {
    const t = schema.userSettings;
    const [row] = await this.db.select({ data: t.data }).from(t).where(eq(t.userId, userId)).limit(1);
    return readSettings(row?.data);
  }

  async saveSettings(userId: string, settings: AccountSettings, at: Date): Promise<void> {
    const t = schema.userSettings;
    const data = { notify: { ...settings.notify }, privacy: { ...settings.privacy } };
    await this.db
      .insert(t)
      .values({ userId, data, updatedAt: at })
      .onConflictDoUpdate({ target: t.userId, set: { data, updatedAt: at } });
  }

  // ---- push (D53)

  async savePushDevice(d: PushDevice, keep: number): Promise<void> {
    const t = schema.pushDevices;
    const row = { userId: d.userId, kind: d.kind, platform: d.platform, keys: d.keys, lang: d.lang, updatedAt: d.updatedAt };
    await this.db.transaction(async (tx) => {
      await tx
        .insert(t)
        .values({ token: d.token, ...row, createdAt: d.updatedAt })
        .onConflictDoUpdate({ target: t.token, set: row });
      const extra = await tx.select({ token: t.token }).from(t).where(eq(t.userId, d.userId)).orderBy(desc(t.updatedAt)).offset(keep);
      if (extra.length) await tx.delete(t).where(inArray(t.token, extra.map((x) => x.token)));
    });
  }

  async removePushDevice(token: string, userId: string): Promise<void> {
    const t = schema.pushDevices;
    await this.db.delete(t).where(and(eq(t.token, token), eq(t.userId, userId)));
  }

  async pushDevices(userId: string): Promise<PushDevice[]> {
    const t = schema.pushDevices;
    const rows = await this.db.select().from(t).where(eq(t.userId, userId));
    return rows.map((r) => ({
      token: r.token,
      userId: r.userId,
      kind: r.kind === 'web' ? 'web' : 'expo',
      platform: r.platform === 'ios' || r.platform === 'android' ? r.platform : 'web',
      keys: r.keys as PushDevice['keys'],
      lang: r.lang === 'ar' ? 'ar' : 'en',
      updatedAt: r.updatedAt,
    }));
  }

  async forgetPushTokens(tokens: readonly string[]): Promise<void> {
    if (tokens.length === 0) return;
    await this.db.delete(schema.pushDevices).where(inArray(schema.pushDevices.token, [...tokens]));
  }
}

/** The stored outcome as the engine's MatchResult shape (only what outcomeOf needs). */
function resultOf(outcome: string | null, winningTeam: number | null): MatchResult {
  return (outcome === 'tie' ? { outcome: 'tie' } : { outcome: 'win', winningTeam: (winningTeam ?? 0) as 0 | 1 }) as MatchResult;
}
