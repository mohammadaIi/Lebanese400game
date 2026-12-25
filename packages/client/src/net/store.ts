import type { GameSnapshot, RoomSnapshot, StickerId } from '@l400/shared';
import { create } from 'zustand';
import type { Lang } from '../i18n';

export interface Session {
  /** Game session token (guests and accounts alike). */
  token: string;
  user: {
    id: string;
    displayName: string;
    /** Missing in sessions saved before Phase 5a — those are guests. */
    isGuest?: boolean;
    username?: string | null;
    avatar?: string | null;
  };
  /** A new account still has to choose its username (D31). */
  needsUsername?: boolean;
}

/** Guests: sessions without an account (also those saved before accounts existed). */
export const isGuest = (s: Session | null): boolean => !s || s.user.isGuest !== false;

export type Quality = 'auto' | 'low' | 'medium' | 'high';

export interface Settings {
  lang: Lang;
  soundOn: boolean;
  soundVolume: number;
  musicOn: boolean;
  musicVolume: number;
  quality: Quality;
  reducedMotion: boolean;
  /**
   * D53 — push notifications on this device: on, off, or never asked yet (null).
   * Phones ask once; browsers wait for the player to switch them on in Settings.
   */
  push: 'on' | 'off' | null;
}

export interface Toast {
  id: number;
  text: string;
  kind: 'info' | 'error';
}

interface AppState {
  session: Session | null;
  connection: 'idle' | 'connecting' | 'online' | 'offline';
  /** D61 — the free server is waking up (it sleeps when nobody plays, D59): up to a minute. */
  waking: boolean;
  room: RoomSnapshot | null;
  game: GameSnapshot | null;
  /** serverTime − Date.now() from the latest game snapshot. */
  clockOffset: number;
  /** Spectate request result: pending → approved / denied. */
  spectate: { code: string; status: 'pending' | 'approved' | 'denied' } | null;
  closed: { code: string; reason: 'closed' | 'abandoned' | 'kicked' } | null;
  toasts: Toast[];
  settings: Settings;
  /** D26 — stickers currently showing beside a seat. */
  stickers: { key: number; seat: 0 | 1 | 2 | 3; stickerId: StickerId }[];
}

const SESSION_KEY = 'l400.session';
const SETTINGS_KEY = 'l400.settings';

function load<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function save(key: string, value: unknown): void {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* private mode — keep in memory only */
  }
}

export function defaultSettings(lang: Lang): Settings {
  return { lang, soundOn: true, soundVolume: 0.8, musicOn: true, musicVolume: 0.35, quality: 'auto', reducedMotion: false, push: null };
}

export const useApp = create<AppState>(() => ({
  session: null,
  connection: 'idle',
  waking: false,
  room: null,
  game: null,
  clockOffset: 0,
  spectate: null,
  closed: null,
  toasts: [],
  settings: defaultSettings('en'),
  stickers: [],
}));

export function hydrate(lang: Lang): void {
  const settings = { ...defaultSettings(lang), ...(load<Partial<Settings>>(SETTINGS_KEY) ?? {}) };
  useApp.setState({ session: load<Session>(SESSION_KEY), settings });
}

export function setSession(session: Session | null): void {
  save(SESSION_KEY, session);
  useApp.setState({ session });
}

export function updateSettings(patch: Partial<Settings>): void {
  const settings = { ...useApp.getState().settings, ...patch };
  save(SETTINGS_KEY, settings);
  useApp.setState({ settings });
}

let toastId = 0;
export function toast(text: string, kind: Toast['kind'] = 'info', ms = 3200): void {
  const id = ++toastId;
  useApp.setState((s) => ({ toasts: [...s.toasts, { id, text, kind }].slice(-3) }));
  setTimeout(() => useApp.setState((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })), ms);
}
