import { randomUUID } from 'node:crypto';
import cors from '@fastify/cors';
import rateLimit from '@fastify/rate-limit';
import Fastify, { type FastifyInstance } from 'fastify';
import { Server } from 'socket.io';
import type { MatchConfig } from '@l400/engine';
import { SupabaseAdmin, SupabaseVerifier } from './auth/supabase';
import { TokenService } from './auth/tokens';
import type { Config } from './config';
import type { Store } from './db/repository';
import { registerAccountRoutes } from './http/accountRoutes';
import { installErrorHandler } from './http/errors';
import { registerRoutes } from './http/routes';
import { registerSocialRoutes } from './http/socialRoutes';
import { Realtime, type RealtimeOptions } from './realtime/socket';
import { type Clock, realClock } from './rooms/clock';
import { RoomManager } from './rooms/RoomManager';
import { DEFAULT_TIMING, type Timing } from './rooms/timing';
import { secureRng } from './rng';
import { SocialHub } from './social/SocialHub';

export interface ServerOptions {
  config: Config;
  repo: Store;
  /** Tests only — checks Supabase logins against local keys instead of the owner's project. */
  supabase?: { verifier: SupabaseVerifier; admin: SupabaseAdmin | null };
  /** Tests only — production uses the owner-confirmed DEFAULT_TIMING. */
  timing?: Partial<Timing>;
  /** Tests only — production uses the confirmed rules (target 41). */
  matchConfig?: Partial<MatchConfig>;
  clock?: Clock;
  realtime?: RealtimeOptions;
  logger?: boolean;
}

export interface GameServer {
  app: FastifyInstance;
  io: Server;
  manager: RoomManager;
  tokens: TokenService;
  /** Friends' status, invitations and notifications (Phase 5b). */
  social: SocialHub;
  /** Start listening; resolves to the bound port. */
  listen(): Promise<number>;
  close(): Promise<void>;
}

export async function createServer(opts: ServerOptions): Promise<GameServer> {
  const { config } = opts;
  const app = Fastify({
    logger: opts.logger === false ? false : { level: config.logLevel },
    bodyLimit: 16 * 1024,
    trustProxy: true,
  });
  // PATCH/PUT/DELETE: profile edits, photo upload and account deletion come from the web app's origin
  await app.register(cors, { origin: config.corsOrigins, credentials: false, methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE'] });
  await app.register(rateLimit, { global: false });
  installErrorHandler(app);

  const tokens = new TokenService(config.jwtSecret);
  const io = new Server(app.server, {
    cors: { origin: config.corsOrigins },
    maxHttpBufferSize: 16 * 1024,
    pingInterval: 10_000,
    pingTimeout: 10_000,
  });
  const clock = opts.clock ?? realClock;
  const social = new SocialHub({ repo: opts.repo, clock, log: app.log });
  const realtime = new Realtime(io, tokens, app.log, social, opts.realtime);
  const manager = new RoomManager({
    clock,
    rng: secureRng,
    jitter: Math.random,
    timing: { ...DEFAULT_TIMING, ...opts.timing },
    repo: opts.repo,
    newId: randomUUID,
    publicWebUrl: config.publicWebUrl,
    onChange: realtime.onRoomChange,
    onMatchRecorded: social.matchRecorded,
    log: app.log,
    matchConfig: opts.matchConfig,
  });
  realtime.attach(manager);
  social.attach(manager);
  registerRoutes(app, { tokens, repo: opts.repo, manager, startedAt: Date.now() });
  const supabase = opts.supabase ?? {
    verifier: new SupabaseVerifier({ url: config.supabaseUrl, jwtSecret: config.supabaseJwtSecret }),
    admin: config.supabaseUrl && config.supabaseServiceRoleKey ? new SupabaseAdmin(config.supabaseUrl, config.supabaseServiceRoleKey) : null,
  };
  registerAccountRoutes(app, { tokens, verifier: supabase.verifier, admin: supabase.admin, repo: opts.repo, social });
  registerSocialRoutes(app, { tokens, repo: opts.repo, hub: social });

  const sweep = setInterval(() => {
    manager.sweep();
    social.sweep();
  }, 60_000);
  sweep.unref();

  return {
    app,
    io,
    manager,
    tokens,
    social,
    async listen() {
      await app.listen({ port: config.port, host: config.host });
      const addr = app.server.address();
      return typeof addr === 'object' && addr ? addr.port : config.port;
    },
    async close() {
      clearInterval(sweep);
      await manager.shutdown();
      await new Promise<void>((resolve) => io.close(() => resolve()));
      await app.close().catch(() => {});
    },
  };
}
