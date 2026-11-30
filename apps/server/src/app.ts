import { randomUUID } from 'node:crypto';
import cors from '@fastify/cors';
import rateLimit from '@fastify/rate-limit';
import Fastify, { type FastifyInstance } from 'fastify';
import { Server } from 'socket.io';
import type { MatchConfig } from '@l400/engine';
import { TokenService } from './auth/tokens';
import type { Config } from './config';
import type { MatchRepository } from './db/repository';
import { registerRoutes } from './http/routes';
import { Realtime, type RealtimeOptions } from './realtime/socket';
import { type Clock, realClock } from './rooms/clock';
import { RoomManager } from './rooms/RoomManager';
import { DEFAULT_TIMING, type Timing } from './rooms/timing';
import { secureRng } from './rng';

export interface ServerOptions {
  config: Config;
  repo: MatchRepository;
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
  await app.register(cors, { origin: config.corsOrigins, credentials: false });
  await app.register(rateLimit, { global: false });

  const tokens = new TokenService(config.jwtSecret);
  const io = new Server(app.server, {
    cors: { origin: config.corsOrigins },
    maxHttpBufferSize: 16 * 1024,
    pingInterval: 10_000,
    pingTimeout: 10_000,
  });
  const realtime = new Realtime(io, tokens, app.log, opts.realtime);
  const clock = opts.clock ?? realClock;
  const manager = new RoomManager({
    clock,
    rng: secureRng,
    jitter: Math.random,
    timing: { ...DEFAULT_TIMING, ...opts.timing },
    repo: opts.repo,
    newId: randomUUID,
    publicWebUrl: config.publicWebUrl,
    onChange: realtime.onRoomChange,
    log: app.log,
    matchConfig: opts.matchConfig,
  });
  realtime.attach(manager);
  registerRoutes(app, { tokens, repo: opts.repo, manager, startedAt: Date.now() });

  const sweep = setInterval(() => manager.sweep(), 60_000);
  sweep.unref();

  return {
    app,
    io,
    manager,
    tokens,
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
