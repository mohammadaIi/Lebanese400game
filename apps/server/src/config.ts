import { randomBytes } from 'node:crypto';
import { z } from 'zod';

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().int().min(0).max(65535).default(8080),
  HOST: z.string().default('0.0.0.0'),
  /** Postgres connection string (e.g. Supabase). Required in production. */
  DATABASE_URL: z.string().min(1).optional(),
  /** HS256 secret for session tokens (≥ 32 chars). Required in production. */
  JWT_SECRET: z.string().min(32).optional(),
  /** Public URL of the web app — used to build invite links. */
  PUBLIC_WEB_URL: z.string().url().default('http://localhost:5173'),
  /** Comma-separated allowed browser origins. Defaults to PUBLIC_WEB_URL. */
  CORS_ORIGINS: z.string().optional(),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  /** D29: the owner's Supabase project, e.g. https://abcd.supabase.co — accounts stay off until set. */
  SUPABASE_URL: z.string().url().optional(),
  /** Only for older Supabase projects that sign tokens with a shared secret (HS256). */
  SUPABASE_JWT_SECRET: z.string().min(32).optional(),
  /** Server only: lets "Delete account" remove the Supabase login too. Never put it in an app. */
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(20).optional(),
});

export interface Config {
  env: 'development' | 'production' | 'test';
  port: number;
  host: string;
  databaseUrl: string | null;
  jwtSecret: string;
  publicWebUrl: string;
  corsOrigins: string[];
  logLevel: string;
  supabaseUrl: string | null;
  supabaseJwtSecret: string | null;
  supabaseServiceRoleKey: string | null;
  warnings: string[];
}

export function loadConfig(source: NodeJS.ProcessEnv = process.env): Config {
  const parsed = EnvSchema.safeParse(source);
  if (!parsed.success) {
    throw new Error(`Invalid environment: ${parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`);
  }
  const e = parsed.data;
  const warnings: string[] = [];
  if (e.NODE_ENV === 'production') {
    if (!e.JWT_SECRET) throw new Error('JWT_SECRET is required in production');
    if (!e.DATABASE_URL) throw new Error('DATABASE_URL is required in production');
  }
  let jwtSecret = e.JWT_SECRET;
  if (!jwtSecret) {
    jwtSecret = randomBytes(48).toString('base64url');
    warnings.push('JWT_SECRET not set — using a random secret; sessions end when the server restarts');
  }
  if (!e.DATABASE_URL) warnings.push('DATABASE_URL not set — match results are kept in memory only');
  if (!e.SUPABASE_URL) warnings.push('SUPABASE_URL not set — accounts are off; players can only play as guests');
  else if (!e.SUPABASE_SERVICE_ROLE_KEY) warnings.push('SUPABASE_SERVICE_ROLE_KEY not set — deleting an account keeps its Supabase login');
  const corsOrigins = (e.CORS_ORIGINS ?? e.PUBLIC_WEB_URL)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return {
    env: e.NODE_ENV,
    port: e.PORT,
    host: e.HOST,
    databaseUrl: e.DATABASE_URL ?? null,
    jwtSecret,
    publicWebUrl: e.PUBLIC_WEB_URL,
    corsOrigins,
    logLevel: e.LOG_LEVEL,
    supabaseUrl: e.SUPABASE_URL ?? null,
    supabaseJwtSecret: e.SUPABASE_JWT_SECRET ?? null,
    supabaseServiceRoleKey: e.SUPABASE_SERVICE_ROLE_KEY ?? null,
    warnings,
  };
}
