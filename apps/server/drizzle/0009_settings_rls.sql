-- Phase 5d: like every other table, players' settings are closed to Supabase's
-- public API (RLS with no policies). Only the game server reads and writes them.
ALTER TABLE "user_settings" ENABLE ROW LEVEL SECURITY;
