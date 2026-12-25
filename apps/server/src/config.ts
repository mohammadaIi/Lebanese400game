import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { newWebPushKeys } from './push/PushService';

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
  /** D53 — browsers' push: the server's VAPID key pair (`pnpm --filter @l400/server push:keys` makes one). */
  WEB_PUSH_PUBLIC_KEY: z.string().min(40).optional(),
  WEB_PUSH_PRIVATE_KEY: z.string().min(20).optional(),
  /** Where the browsers' push services can reach the owner: `mailto:…` or an https address. Defaults to PUBLIC_WEB_URL. */
  WEB_PUSH_CONTACT: z.string().optional(),
  /** D53 — optional: the owner's Expo access token, if "enhanced push security" is on in their Expo account. */
  EXPO_ACCESS_TOKEN: z.string().min(10).optional(),
  /** Tests only: Expo's push service address, and browser push to this computer. */
  EXPO_PUSH_URL: z.string().url().default('https://exp.host'),
  PUSH_LOCAL_ENDPOINTS: z.enum(['0', '1']).default('0'),
  /** D58, D61 — the owner's Telegram bot token (from @BotFather). A secret: server only. The bot stays off until set. */
  TELEGRAM_BOT_TOKEN: z
    .string()
    .regex(/^\d+:[\w-]{30,}$/, 'TELEGRAM_BOT_TOKEN looks wrong: copy it from @BotFather (digits, a colon, then letters)')
    .optional(),
  /** This server's public https address, where Telegram sends messages. Render sets RENDER_EXTERNAL_URL by itself. */
  PUBLIC_SERVER_URL: z.string().url().optional(),
  RENDER_EXTERNAL_URL: z.string().url().optional(),
  /** D59 — where the Android app (APK) can be downloaded, e.g. the GitHub releases page. Shown by the bot. */
  ANDROID_APK_URL: z.string().url().optional(),
  /** Tests only: Telegram's API address. */
  TELEGRAM_API_URL: z.string().url().default('https://api.telegram.org'),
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
  /** D53 — null: browsers get no push. */
  webPush: { publicKey: string; privateKey: string; contact: string } | null;
  expoPush: { url: string; accessToken: string | null };
  /** Tests and development only: browser push to http://localhost. */
  pushLocalEndpoints: boolean;
  /** D61 — null: no Telegram bot. `serverUrl` null: messages are answered but Telegram is not told where to send them. */
  telegram: { token: string; apiUrl: string; serverUrl: string | null; apkUrl: string | null } | null;
  warnings: string[];
}

/** The VAPID contact must be mailto: or https:; a local web address gets a placeholder. */
function pushContact(explicit: string | undefined, webUrl: string): string {
  if (explicit) return explicit;
  return webUrl.startsWith('https://') ? webUrl : 'mailto:push@example.invalid';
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
  let webPush: Config['webPush'] = null;
  if (e.WEB_PUSH_PUBLIC_KEY && e.WEB_PUSH_PRIVATE_KEY) {
    webPush = { publicKey: e.WEB_PUSH_PUBLIC_KEY, privateKey: e.WEB_PUSH_PRIVATE_KEY, contact: pushContact(e.WEB_PUSH_CONTACT, e.PUBLIC_WEB_URL) };
  } else if (e.NODE_ENV === 'production') {
    warnings.push('WEB_PUSH_PUBLIC_KEY / WEB_PUSH_PRIVATE_KEY not set — browsers get no push notifications');
  } else {
    const keys = newWebPushKeys();
    webPush = { ...keys, contact: pushContact(e.WEB_PUSH_CONTACT, e.PUBLIC_WEB_URL) };
    warnings.push('WEB_PUSH keys not set — using new ones; browsers must turn push on again after a restart');
  }
  if (webPush && !/^(mailto:|https:\/\/)/.test(webPush.contact)) throw new Error('WEB_PUSH_CONTACT must start with mailto: or https://');
  const serverUrl = (e.PUBLIC_SERVER_URL ?? e.RENDER_EXTERNAL_URL)?.replace(/\/+$/, '') ?? null;
  const telegram = e.TELEGRAM_BOT_TOKEN
    ? { token: e.TELEGRAM_BOT_TOKEN, apiUrl: e.TELEGRAM_API_URL, serverUrl: serverUrl?.startsWith('https://') ? serverUrl : null, apkUrl: e.ANDROID_APK_URL ?? null }
    : null;
  if (telegram && !telegram.serverUrl) warnings.push('TELEGRAM_BOT_TOKEN is set but PUBLIC_SERVER_URL is not an https address: Telegram cannot reach the bot.');
  if (telegram && !e.PUBLIC_WEB_URL.startsWith('https://')) warnings.push('PUBLIC_WEB_URL is not https: the Telegram bot gives plain links instead of opening the game inside Telegram.');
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
    webPush,
    expoPush: { url: e.EXPO_PUSH_URL, accessToken: e.EXPO_ACCESS_TOKEN ?? null },
    pushLocalEndpoints: e.PUSH_LOCAL_ENDPOINTS === '1' && e.NODE_ENV !== 'production',
    telegram,
    warnings,
  };
}
