/**
 * Postgres schema (Supabase-compatible). Generate migrations with `pnpm db:generate`.
 */
import {
  bigserial,
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: uuid('id').primaryKey(),
  displayName: text('display_name').notNull(),
  isGuest: boolean('is_guest').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const matches = pgTable(
  'matches',
  {
    id: uuid('id').primaryKey(),
    roomCode: text('room_code').notNull(),
    // plain text column (no DB enum): adding a value needs no migration
    status: text('status', { enum: ['in_progress', 'completed', 'abandoned', 'restarted'] }).notNull(),
    startedAt: timestamp('started_at', { withTimezone: true }).notNull(),
    endedAt: timestamp('ended_at', { withTimezone: true }),
    outcome: text('outcome', { enum: ['win', 'tie'] }),
    winningTeam: smallint('winning_team'),
    winBy: text('win_by', { enum: ['threshold', 'decisive'] }),
    finalScores: integer('final_scores').array(),
    roundsPlayed: integer('rounds_played').notNull().default(0),
    decisiveRounds: integer('decisive_rounds').notNull().default(0),
  },
  (t) => [index('matches_started_at_idx').on(t.startedAt)],
);

export const matchPlayers = pgTable(
  'match_players',
  {
    matchId: uuid('match_id')
      .notNull()
      .references(() => matches.id, { onDelete: 'cascade' }),
    seat: smallint('seat').notNull(),
    userId: uuid('user_id').references(() => users.id),
    isBot: boolean('is_bot').notNull(),
    displayName: text('display_name').notNull(),
    team: smallint('team').notNull(),
    finalScore: integer('final_score'),
    bidsMade: integer('bids_made').notNull().default(0),
    bidsBroken: integer('bids_broken').notNull().default(0),
    botTakeovers: integer('bot_takeovers').notNull().default(0),
    leftAt: timestamp('left_at', { withTimezone: true }),
  },
  (t) => [primaryKey({ columns: [t.matchId, t.seat] }), index('match_players_user_idx').on(t.userId)],
);

export const roundResults = pgTable(
  'round_results',
  {
    matchId: uuid('match_id')
      .notNull()
      .references(() => matches.id, { onDelete: 'cascade' }),
    roundNumber: integer('round_number').notNull(),
    decisive: boolean('decisive').notNull(),
    dealer: smallint('dealer').notNull(),
    bids: integer('bids').array().notNull(),
    tricksWon: integer('tricks_won').array().notNull(),
    roundScores: integer('round_scores').array().notNull(),
    scoresAfter: integer('scores_after').array().notNull(),
  },
  (t) => [primaryKey({ columns: [t.matchId, t.roundNumber] })],
);

/** Full server-side audit log (includes dealt hands). Never exposed to clients. */
export const matchEvents = pgTable(
  'match_events',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    matchId: uuid('match_id')
      .notNull()
      .references(() => matches.id, { onDelete: 'cascade' }),
    seq: integer('seq').notNull(),
    idx: integer('idx').notNull(),
    type: text('type').notNull(),
    payload: jsonb('payload').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
  },
  (t) => [index('match_events_match_seq_idx').on(t.matchId, t.seq, t.idx)],
);
