/**
 * Phase 5b — friends, online status and notifications (D34–D37) in the app.
 * The server decides everything; live socket events keep these lists current.
 */
import {
  type AppNotification,
  type FriendsOverview,
  isActionable,
  type NotificationList,
  type PlayerSearchResult,
  type PresenceStatus,
  type Relation,
  type SendRequestResult,
  sortFriends,
} from '@l400/shared';
import { create } from 'zustand';
import { useAccountSettings } from './accountSettings';
import { call } from './api';
import { isGuest, type Session, useApp } from './store';

/** Friends are for accounts that have chosen their username (D31, D34) — a new account may still be choosing it. */
export const hasFriends = (s: Session | null): boolean => !isGuest(s) && !!s?.user.username && !s.needsUsername;

interface SocialState {
  /** Accounts only; null until loaded (and always for guests). */
  friends: FriendsOverview | null;
  /** Newest first. */
  notes: AppNotification[];
  unread: number;
  /** Notifications that just arrived, shown as pop-ups for a few seconds. */
  popups: AppNotification[];
}

export const useSocial = create<SocialState>(() => ({ friends: null, notes: [], unread: 0, popups: [] }));

const POPUP_MS = { action: 9_000, plain: 5_000 };

/** Drop notifications (e.g. a request that was answered), keeping the unread count right. */
function dropNotes(gone: (n: AppNotification) => boolean): void {
  useSocial.setState((s) => {
    const unreadGone = s.notes.filter((n) => gone(n) && !n.read).length;
    return { notes: s.notes.filter((n) => !gone(n)), unread: Math.max(0, s.unread - unreadGone), popups: s.popups.filter((n) => !gone(n)) };
  });
}

const requestFrom = (userId: string) => (n: AppNotification) => n.kind === 'friendRequest' && n.from.id === userId;

export const social = {
  async loadFriends(): Promise<void> {
    if (!hasFriends(useApp.getState().session)) {
      useSocial.setState({ friends: null });
      return;
    }
    try {
      useSocial.setState({ friends: await call<FriendsOverview>('/friends') });
    } catch {
      /* keep the list we have */
    }
  },

  async loadNotes(): Promise<void> {
    if (!useApp.getState().session) return;
    try {
      const list = await call<NotificationList>('/notifications');
      useSocial.setState({ notes: list.items, unread: list.unread });
    } catch {
      /* keep what we have */
    }
  },

  /** D37: opening the list marks everything read. */
  async markRead(): Promise<void> {
    if (useSocial.getState().unread === 0) return;
    useSocial.setState((s) => ({ unread: 0, notes: s.notes.map((n) => (n.read ? n : { ...n, read: true })) }));
    await call('/notifications/read', { method: 'POST' }).catch(() => {});
  },

  search: (q: string) => call<PlayerSearchResult[]>(`/friends/search?q=${encodeURIComponent(q)}`),

  async request(userId: string): Promise<SendRequestResult> {
    const r = await call<SendRequestResult>('/friends/requests', { method: 'POST', json: { userId } });
    if (r.status === 'friends') dropNotes(requestFrom(userId));
    await social.loadFriends();
    return r;
  },

  async accept(userId: string): Promise<void> {
    await call(`/friends/requests/${userId}/accept`, { method: 'POST' });
    dropNotes(requestFrom(userId));
    await social.loadFriends();
  },

  async reject(userId: string): Promise<void> {
    await call(`/friends/requests/${userId}/reject`, { method: 'POST' });
    dropNotes(requestFrom(userId));
    await social.loadFriends();
  },

  async cancel(userId: string): Promise<void> {
    await call(`/friends/requests/${userId}`, { method: 'DELETE' });
    await social.loadFriends();
  },

  async remove(userId: string): Promise<void> {
    await call(`/friends/${userId}`, { method: 'DELETE' });
    await social.loadFriends();
  },

  dismiss(id: string): void {
    useSocial.setState((s) => ({ popups: s.popups.filter((p) => p.id !== id) }));
  },
};

/** How a player relates to me, from my lists (null while they are not loaded). */
export function relationOf(f: FriendsOverview | null, userId: string): Relation | null {
  if (!f) return null;
  if (f.friends.some((x) => x.user.id === userId)) return 'friend';
  if (f.incoming.some((x) => x.user.id === userId)) return 'incoming';
  if (f.outgoing.some((x) => x.user.id === userId)) return 'outgoing';
  return 'none';
}

let reloadTimer: ReturnType<typeof setTimeout> | null = null;

/** Live events from the server (wired in `client.connect`). */
export const socialEvents = {
  /** Connected (again): fetch everything, events may have been missed meanwhile. */
  connected(): void {
    void social.loadFriends();
    void social.loadNotes();
  },

  status(info: { userId: string; status: PresenceStatus }): void {
    useSocial.setState((s) => {
      if (!s.friends?.friends.some((f) => f.user.id === info.userId)) return {};
      const friends = s.friends.friends.map((f) => (f.user.id === info.userId ? { ...f, status: info.status } : f));
      return { friends: { ...s.friends, friends: sortFriends(friends) } };
    });
  },

  changed(): void {
    if (reloadTimer) clearTimeout(reloadTimer);
    reloadTimer = setTimeout(() => void social.loadFriends(), 150);
  },

  added(n: AppNotification): void {
    if (useSocial.getState().notes.some((x) => x.id === n.id)) return;
    // D41: with pop-ups off, a new notification only goes to the list (and the bell count)
    const popup = useAccountSettings.getState().settings?.notify.popups !== false;
    useSocial.setState((s) => ({
      notes: [n, ...s.notes].slice(0, 100),
      unread: s.unread + (n.read ? 0 : 1),
      popups: popup ? [...s.popups, n].slice(-3) : s.popups,
    }));
    // invitations and new badges stay on screen a little longer
    if (popup) setTimeout(() => social.dismiss(n.id), isActionable(n) || n.kind === 'achievement' ? POPUP_MS.action : POPUP_MS.plain);
  },

  removed(info: { id: string }): void {
    dropNotes((n) => n.id === info.id);
  },

  read(): void {
    useSocial.setState((s) => ({ unread: 0, notes: s.notes.map((n) => (n.read ? n : { ...n, read: true })) }));
  },
};

// Signed out, or someone else signed in: start clean.
useApp.subscribe((s, prev) => {
  const a = s.session;
  const b = prev.session;
  if (a?.user.id !== b?.user.id || isGuest(a) !== isGuest(b)) useSocial.setState({ friends: null, notes: [], unread: 0, popups: [] });
});
