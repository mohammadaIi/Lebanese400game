/**
 * Phase 5a — accounts and profiles over HTTP (game server).
 * The game session token goes in `Authorization`; the server decides who you are.
 */
import type { AccountSettings, Leaderboard, MatchSummary, Me, PublicProfile, RankPeriod, RankScope, SessionResponse, SettingsPatch } from '@l400/shared';
import { serverUrl } from '../config';
import { client, RequestError } from './client';
import { setSession, useApp } from './store';

/** A request to the game server with my session; failures become `RequestError`s with the server's error code. */
export async function call<T>(
  path: string,
  init: { method?: string; json?: unknown; body?: Blob | Uint8Array<ArrayBuffer>; type?: string; auth?: boolean } = {},
): Promise<T> {
  const headers: Record<string, string> = {};
  const token = useApp.getState().session?.token;
  if (init.auth !== false && token) headers.authorization = `Bearer ${token}`;
  if (init.json !== undefined) headers['content-type'] = 'application/json';
  if (init.body) headers['content-type'] = init.type ?? (init.body instanceof Uint8Array ? 'application/octet-stream' : init.body.type);
  let res: Response;
  try {
    res = await fetch(`${serverUrl()}${path}`, {
      method: init.method ?? 'GET',
      headers,
      body: init.json !== undefined ? JSON.stringify(init.json) : init.body,
    });
  } catch {
    throw new RequestError({ code: 'INTERNAL', message: 'No answer from the server' });
  }
  if (res.status === 204) return undefined as T;
  const body = (await res.json().catch(() => null)) as { error?: { code: string; message: string } } | null;
  if (!res.ok) throw new RequestError((body?.error as never) ?? { code: 'INTERNAL', message: `HTTP ${res.status}` });
  return body as T;
}

/** Store a fresh game session from the server and reconnect with it. */
export function applySession(r: { token: string; user: Me }, needsUsername = false): void {
  const prev = useApp.getState().session;
  setSession({
    token: r.token,
    user: { id: r.user.id, displayName: r.user.displayName, isGuest: r.user.isGuest, username: r.user.username, avatar: r.user.avatar },
    needsUsername,
  });
  if (prev?.token !== r.token) client.reconnect();
}

export const api = {
  /** D29/D30: swap a Supabase access token (and this device's guest session) for a game session. */
  session: (accessToken: string, guestToken?: string) => call<SessionResponse>('/auth/session', { method: 'POST', json: { accessToken, guestToken }, auth: false }),
  me: () => call<Me>('/me'),
  myProfile: () => call<PublicProfile>('/me/profile'),
  profile: (username: string) => call<PublicProfile>(`/users/${encodeURIComponent(username)}`, { auth: false }),
  matches: (who: string | null, before?: string) => {
    const q = before ? `?before=${encodeURIComponent(before)}` : '';
    return who === null ? call<MatchSummary[]>(`/me/matches${q}`) : call<MatchSummary[]>(`/users/${encodeURIComponent(who)}/matches${q}`, { auth: false });
  },
  async update(patch: { username?: string; avatar?: string }): Promise<Me> {
    const r = await call<{ token: string; user: Me }>('/me', { method: 'PATCH', json: patch });
    applySession(r, false);
    return r.user;
  },
  /** D33: a square picture — a Blob in browsers, the JPEG's bytes in the phone apps. */
  async uploadPhoto(photo: Blob | Uint8Array<ArrayBuffer>, type?: string): Promise<Me> {
    const r = await call<{ token: string; user: Me }>('/me/photo', { method: 'PUT', body: photo, type });
    applySession(r, useApp.getState().session?.needsUsername ?? false);
    return r.user;
  },
  deleteAccount: () => call<void>('/me', { method: 'DELETE' }),
  /** D38: ranked wins this week / month / all time, for everyone or my friends and me. */
  leaderboard: (period: RankPeriod, scope: RankScope = 'all') => call<Leaderboard>(`/leaderboard?period=${period}&scope=${scope}`),
  /** D41–D43: my notification and privacy settings, kept by the server. */
  settings: () => call<AccountSettings>('/me/settings'),
  updateSettings: (patch: SettingsPatch) => call<AccountSettings>('/me/settings', { method: 'PATCH', json: patch }),
};

/** Where a player's photo is served (versioned, so browsers may cache it forever). */
export function photoUrl(userId: string, version: number): string {
  return `${serverUrl()}/photos/${userId}?v=${version}`;
}
