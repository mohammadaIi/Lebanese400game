/**
 * Postgres schema (Supabase-compatible). Generate migrations with `pnpm db:generate`.
 */
import {
  bigserial,
  boolean,
  customType,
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

const bytea = customType<{ data: Buffer; driverData: Buffer | Uint8Array }>({
  dataType: () => 'bytea',
  fromDriver: (v) => (Buffer.isBuffer(v) ? v : Buffer.from(v)),
});

export const users = pgTable(
  'users',
  {
    id: uuid('id').primaryKey(),
    displayName: text('display_name').notNull(),
    isGuest: boolean('is_guest').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    /** Supabase Auth user id (D29); null for guests. */
    authId: uuid('auth_id').unique(),
    /** Public unique name (D31) as typed; null for guests. */
    username: text('username'),
    /** Look-alike-free comparison form of the username — unique. */
    usernameKey: text('username_key').unique(),
    /** `preset:<id>` or `photo:<version>`. */
    avatar: text('avatar'),
    xp: integer('xp').notNull().default(0),
    updatedAt: timestamp('updated_at', { withTimezone: true }),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  // D34 — finding players by the start of their name (LIKE 'abc%') needs a pattern index
  (t) => [index('users_username_key_prefix_idx').on(t.usernameKey.op('text_pattern_ops'))],
);

/** Profile photos (D33): small square images made in the app, served by the game server. */
export const userPhotos = pgTable('user_photos', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  contentType: text('content_type').notNull(),
  bytes: bytea('bytes').notNull(),
  version: integer('version').notNull().default(1),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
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
  // D38 — weekly and monthly leaderboards read matches by when they ended
  (t) => [index('matches_started_at_idx').on(t.startedAt), index('matches_ended_at_idx').on(t.endedAt)],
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
    /** XP this player earned from the match (D33). */
    xpEarned: integer('xp_earned').notNull().default(0),
    /** D39 — the biggest bid this seat made (not broken) in the match; 0 = none. */
    bestBidMade: smallint('best_bid_made').notNull().default(0),
    /** D39 — times this seat played the Ace of Hearts (قص كبة) in the match. */
    aceOfHearts: smallint('ace_of_hearts').notNull().default(0),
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

// ---------------------------------------------------------------------------
// Friends and notifications (Phase 5b, D34–D37)
// ---------------------------------------------------------------------------

/** D34 — a friend request waiting for an answer. */
export const friendRequests = pgTable(
  'friend_requests',
  {
    fromId: uuid('from_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    toId: uuid('to_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.fromId, t.toId] }), index('friend_requests_to_idx').on(t.toId)],
);

/** D34 — friendships, stored once for each of the two players so each list is a single index lookup. */
export const friendships = pgTable(
  'friendships',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    friendId: uuid('friend_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.friendId] })],
);

/** D37 — in-app notifications; the latest 100 per player are kept. */
export const notifications = pgTable(
  'notifications',
  {
    id: uuid('id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    kind: text('kind').notNull(),
    /** The other player it is about (who asked, accepted or invited), if any. */
    subjectId: uuid('subject_id').references(() => users.id, { onDelete: 'cascade' }),
    /** Everything else (room code, match result…). Never anything private about someone else. */
    data: jsonb('data').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
    readAt: timestamp('read_at', { withTimezone: true }),
  },
  (t) => [index('notifications_user_created_idx').on(t.userId, t.createdAt)],
);

// ---------------------------------------------------------------------------
// Achievements (Phase 5c, D39)
// ---------------------------------------------------------------------------

/** D39 — a badge a player unlocked: once, with its date and the match that earned it. */
export const userAchievements = pgTable(
  'user_achievements',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    /** A stable id from the shared catalogue, e.g. `wins-1`, `cleanWin`. */
    achievementId: text('achievement_id').notNull(),
    unlockedAt: timestamp('unlocked_at', { withTimezone: true }).notNull(),
    matchId: uuid('match_id').references(() => matches.id, { onDelete: 'set null' }),
  },
  (t) => [primaryKey({ columns: [t.userId, t.achievementId] })],
);

// ---------------------------------------------------------------------------
// Settings (Phase 5d, D41–D43)
// ---------------------------------------------------------------------------

/**
 * D43 — a player's notification and privacy settings: `{ notify: {…}, privacy: {…} }` of booleans.
 * JSON, read with the shared `readSettings`: a missing switch is on, so adding one needs no migration.
 * No row = every switch on.
 */
export const userSettings = pgTable('user_settings', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  data: jsonb('data').notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull(),
});

// ---------------------------------------------------------------------------
// Push notifications (Phase 6c, D53)
// ---------------------------------------------------------------------------

/**
 * D53 — a phone or browser that gets push notifications for a player. The token is the
 * device's: registering it again (another player signed in there) moves it to that player.
 */
export const pushDevices = pgTable(
  'push_devices',
  {
    /** An Expo push token (phones) or the browser's push endpoint (web). */
    token: text('token').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    /** 'expo' | 'web'. */
    kind: text('kind').notNull(),
    /** 'ios' | 'android' | 'web'. */
    platform: text('platform').notNull(),
    /** Web Push only: the browser's encryption keys `{ p256dh, auth }`. */
    keys: jsonb('keys'),
    /** The language the device shows ('en' | 'ar'): the text is written in it. */
    lang: text('lang').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull(),
  },
  (t) => [index('push_devices_user_idx').on(t.userId)],
);
