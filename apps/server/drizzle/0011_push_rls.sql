-- Phase 6c: like every other table, push devices are closed to Supabase's
-- public API (RLS with no policies). Only the game server reads and writes them.
ALTER TABLE "push_devices" ENABLE ROW LEVEL SECURITY;
