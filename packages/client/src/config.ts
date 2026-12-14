/**
 * Phase 6 (D44) — what differs between the web app and the phone apps. Each
 * app calls `configureClient` once at start-up, before connecting; the shared
 * code reads these values when it uses them, never while modules load.
 */
import type { Lang } from './i18n';

/** Images the phone apps ship for the table (made by `pnpm textures`, D45). */
export type TextureName = 'cards' | 'wood' | 'mat' | 'tiles' | 'city';

export interface ClientConfig {
  /** The game server, e.g. `https://api.example.com`. */
  serverUrl: string;
  /** Test hooks: page positions of 3D objects, so end-to-end tests can click real cards. */
  testHooks: boolean;
  /** Called after the language changes: the web sets `<html lang dir>`, the apps switch to right-to-left (D46). */
  onLangApplied: (lang: Lang) => void;
  /** Phone apps: the baked table images (`require('…png')`); the web paints them instead. */
  textures: Partial<Record<TextureName, number | string>>;
}

const config: ClientConfig = {
  serverUrl: '',
  testHooks: false,
  onLangApplied: () => {},
  textures: {},
};

export function configureClient(values: Partial<ClientConfig>): void {
  Object.assign(config, values);
}

export function clientConfig(): Readonly<ClientConfig> {
  return config;
}

/** The server address (set by the app with `configureClient`). */
export function serverUrl(): string {
  if (!config.serverUrl) throw new Error('configureClient({ serverUrl }) must run before connecting');
  return config.serverUrl;
}
