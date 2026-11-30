import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import type { Db } from '../src/db/drizzleRepository';
import * as schema from '../src/db/schema';

/** A real, in-process Postgres (WASM) with all migrations applied. */
export async function pgliteDb(): Promise<{ db: Db; client: PGlite; close: () => Promise<void> }> {
  const client = new PGlite();
  const db = drizzle(client, { schema });
  await migrate(db, { migrationsFolder: path.resolve(import.meta.dirname, '../drizzle') });
  return { db: db as unknown as Db, client, close: () => client.close() };
}
