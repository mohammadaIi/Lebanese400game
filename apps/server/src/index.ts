import { createServer } from './app';
import { loadConfig } from './config';
import { connectPostgres } from './db/client';
import { DrizzleMatchRepository } from './db/drizzleRepository';
import { MemoryMatchRepository, type MatchRepository } from './db/repository';

async function main() {
  const config = loadConfig();
  let repo: MatchRepository = new MemoryMatchRepository();
  let closeDb = async () => {};
  if (config.databaseUrl) {
    const pg = await connectPostgres(config.databaseUrl);
    repo = new DrizzleMatchRepository(pg.db);
    closeDb = pg.close;
  }
  const server = await createServer({ config, repo });
  for (const w of config.warnings) server.app.log.warn(w);
  const port = await server.listen();
  server.app.log.info({ port }, 'Lebanese 400 server ready');

  const shutdown = async (signal: string) => {
    server.app.log.info({ signal }, 'shutting down');
    // Rooms live in memory: matches still running are recorded as abandoned.
    await server.close();
    await closeDb();
    process.exit(0);
  };
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
