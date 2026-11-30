CREATE TABLE "match_events" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"match_id" uuid NOT NULL,
	"seq" integer NOT NULL,
	"idx" integer NOT NULL,
	"type" text NOT NULL,
	"payload" jsonb NOT NULL,
	"created_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "match_players" (
	"match_id" uuid NOT NULL,
	"seat" smallint NOT NULL,
	"user_id" uuid,
	"is_bot" boolean NOT NULL,
	"display_name" text NOT NULL,
	"team" smallint NOT NULL,
	"final_score" integer,
	"bids_made" integer DEFAULT 0 NOT NULL,
	"bids_broken" integer DEFAULT 0 NOT NULL,
	"bot_takeovers" integer DEFAULT 0 NOT NULL,
	"left_at" timestamp with time zone,
	CONSTRAINT "match_players_match_id_seat_pk" PRIMARY KEY("match_id","seat")
);
--> statement-breakpoint
CREATE TABLE "matches" (
	"id" uuid PRIMARY KEY NOT NULL,
	"room_code" text NOT NULL,
	"status" text NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"ended_at" timestamp with time zone,
	"outcome" text,
	"winning_team" smallint,
	"win_by" text,
	"final_scores" integer[],
	"rounds_played" integer DEFAULT 0 NOT NULL,
	"decisive_rounds" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "round_results" (
	"match_id" uuid NOT NULL,
	"round_number" integer NOT NULL,
	"decisive" boolean NOT NULL,
	"dealer" smallint NOT NULL,
	"bids" integer[] NOT NULL,
	"tricks_won" integer[] NOT NULL,
	"round_scores" integer[] NOT NULL,
	"scores_after" integer[] NOT NULL,
	CONSTRAINT "round_results_match_id_round_number_pk" PRIMARY KEY("match_id","round_number")
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY NOT NULL,
	"display_name" text NOT NULL,
	"is_guest" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "match_events" ADD CONSTRAINT "match_events_match_id_matches_id_fk" FOREIGN KEY ("match_id") REFERENCES "public"."matches"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "match_players" ADD CONSTRAINT "match_players_match_id_matches_id_fk" FOREIGN KEY ("match_id") REFERENCES "public"."matches"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "match_players" ADD CONSTRAINT "match_players_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "round_results" ADD CONSTRAINT "round_results_match_id_matches_id_fk" FOREIGN KEY ("match_id") REFERENCES "public"."matches"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "match_events_match_seq_idx" ON "match_events" USING btree ("match_id","seq","idx");--> statement-breakpoint
CREATE INDEX "match_players_user_idx" ON "match_players" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "matches_started_at_idx" ON "matches" USING btree ("started_at");