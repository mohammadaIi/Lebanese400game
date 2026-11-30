-- Supabase exposes the public schema through its REST API. Enable Row Level
-- Security with NO policies so anon/authenticated API keys can read nothing;
-- the game server connects directly as the table owner and is unaffected.
-- match_events contains dealt hands and must never be readable by clients.
ALTER TABLE "users" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "matches" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "match_players" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "round_results" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "match_events" ENABLE ROW LEVEL SECURITY;
