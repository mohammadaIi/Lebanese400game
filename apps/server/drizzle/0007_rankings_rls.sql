-- Phase 5c: like every other table, unlocked achievements are closed to
-- Supabase's public API (RLS with no policies). Only the game server reads and
-- writes them.
ALTER TABLE "user_achievements" ENABLE ROW LEVEL SECURITY;
