-- Phase 5b: like every other table, the friends and notifications tables are
-- closed to Supabase's public API (RLS with no policies). Only the game server
-- reads and writes them.
ALTER TABLE "friend_requests" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "friendships" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "notifications" ENABLE ROW LEVEL SECURITY;
