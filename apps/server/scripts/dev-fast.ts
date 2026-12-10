/**
 * DEV / TEST ONLY — game server with short timers for end-to-end tests and demos.
 * Production always uses the owner-confirmed timers (40 s bid, 30 s play, …).
 *   PORT=8080 pnpm --filter @l400/server exec tsx scripts/dev-fast.ts
 */
import { createServer } from '../src/app';
import { loadConfig } from '../src/config';
import { MemoryMatchRepository } from '../src/db/repository';
import { createFakeSupabaseAuth } from './fakeSupabaseAuth';

const scale = Number(process.env.TIMER_SCALE ?? '0.25');
const pause = Number(process.env.PAUSE_SCALE ?? '1');
const config = loadConfig({ ...process.env, NODE_ENV: 'development', LOG_LEVEL: process.env.LOG_LEVEL ?? 'warn', CORS_ORIGINS: process.env.CORS_ORIGINS ?? '*' });
config.corsOrigins = (process.env.CORS_ORIGINS ?? 'http://localhost:5173,http://127.0.0.1:5173,http://localhost:4173,http://127.0.0.1:4173').split(',');
const target = process.env.TARGET_SCORE ? Number(process.env.TARGET_SCORE) : undefined; // test-only shortcut
// FAKE_AUTH=1: a test stand-in for Supabase Auth on this server (the web app's VITE_SUPABASE_URL points here)
const fakeAuth = process.env.FAKE_AUTH === '1' ? await createFakeSupabaseAuth(process.env.FAKE_AUTH_URL ?? `http://127.0.0.1:${process.env.PORT ?? 8080}`) : null;
const server = await createServer({
  config,
  repo: new MemoryMatchRepository(),
  supabase: fakeAuth ? { verifier: fakeAuth.verifier, admin: fakeAuth.admin } : undefined,
  matchConfig: target ? { targetScore: target } : undefined,
  realtime: { rateLimit: { capacity: 200, perSecond: 100 } },
  timing: {
    bidMs: 40_000 * scale,
    playMs: 30_000 * scale,
    dealMs: 10_000 * scale,
    tieDecisionMs: 60_000 * scale,
    trickPauseMs: 1_500 * pause,
    roundPauseMs: 5_000 * pause,
    redealPauseMs: 3_000 * pause,
    botDelayMinMs: Number(process.env.BOT_MIN_MS ?? 400),
    botDelayMaxMs: Number(process.env.BOT_MAX_MS ?? 900),
    ...(process.env.SPECTATOR_DELAY_MS ? { spectatorDelayMs: Number(process.env.SPECTATOR_DELAY_MS) } : {}),
  },
});
fakeAuth?.register(server.app);
const port = await server.listen();
console.log(`dev-fast server on :${port} (timer scale ${scale}${target ? `, TEST target ${target}` : ''}${fakeAuth ? ', fake Supabase Auth' : ''})`);
