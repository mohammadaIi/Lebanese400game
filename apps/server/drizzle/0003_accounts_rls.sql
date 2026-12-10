-- Phase 5a: like every other table, user_photos is closed to Supabase's
-- public API (RLS with no policies). Only the game server reads and writes it.
ALTER TABLE "user_photos" ENABLE ROW LEVEL SECURITY;
