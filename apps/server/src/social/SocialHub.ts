/**
 * Phase 5b — friends' online status, invitations and notifications (D34–D37).
 *
 * - Who is online: every connected socket counts, whatever screen it is on.
 * - Status goes to FRIENDS only and never carries a room code (D35): getting
 *   into a friend's room takes an invitation.
 * - Notifications are stored (the latest 100) and pushed live to every device
 *   of the player; the list is rebuilt from storage with each player's
 *   current public info (D37).
 * - Settings (D41–D43): kinds a player switched off are never created; a player
 *   who appears offline is offline to their friends; invitations can be refused.
 * - Push (D53): a new notification also goes to the player's phones and browsers
 *   when none of their devices has the game open on screen.
 *
 * Single process, in memory — like the rooms. Several servers would share this
 * through Redis (Phase 8).
 */
import { randomUUID } from 'node:crypto';
import type { Socket } from 'socket.io';
import {
  type AccountSettings,
  type AchievementId,
  type AppNotification,
  isAchievementId,
  levelFor,
  type NotificationBody,
  type NotificationKind,
  type NotificationList,
  notificationAllowed,
  type PresenceStatus,
  type PublicUser,
  type S2CEvents,
  SOCIAL_LIMITS,
} from '@l400/shared';
import type { AuthUser } from '../auth/tokens';
import { outcomeOf, type Store, type StoredNotification } from '../db/repository';
import { publicUser } from '../http/views';
import { RoomError } from '../rooms/errors';
import type { Logger, MatchRecorded, Room } from '../rooms/Room';
import type { RoomManager } from '../rooms/RoomManager';

/** The hub only sends: anything with a typed `emit` will do (tests pass fakes). */
export type HubSocket = Pick<Socket<Record<string, never>, S2CEvents>, 'emit'>;

export interface SocialHubDeps {
  repo: Store;
  clock?: { now(): number };
  newId?: () => string;
  log?: Logger;
  /** D53 — push to phones and browsers. */
  push?: { send(userId: string, n: AppNotification): Promise<void> };
}

const HOUR = 60 * 60 * 1000;

export class SocialHub {
  private manager: RoomManager | null = null;
  private readonly repo: Store;
  private readonly now: () => number;
  private readonly newId: () => string;
  private readonly log?: Logger;
  private readonly push?: SocialHubDeps['push'];

  /** Every connected socket of every user. */
  private readonly sockets = new Map<string, Set<HubSocket>>();
  /** Friend ids of online accounts (loaded when they connect, kept up to date). */
  private readonly friendsOf = new Map<string, Set<string>>();
  /** The status last sent to their friends. */
  private readonly sent = new Map<string, PresenceStatus>();
  /** Who was in each room at the last change — to catch those who just left. */
  private readonly roomPeople = new Map<string, Set<string>>();
  /** D36 — when each (inviter, friend, room) was last invited. */
  private readonly invitedAt = new Map<string, number>();
  /** D34 — when each player sent their recent friend requests. */
  private readonly requestTimes = new Map<string, number[]>();
  /** D42 — online accounts that appear offline to their friends. */
  private readonly hidden = new Set<string>();
  /** Bumped by each settings change of an online player, so a slower load never undoes a newer change. */
  private readonly settingsGen = new Map<string, number>();
  /** D53 — connected sockets whose game is not on screen (app in the background, browser tab hidden). */
  private readonly offScreen = new Set<HubSocket>();

  constructor(deps: SocialHubDeps) {
    this.repo = deps.repo;
    this.now = deps.clock ? () => deps.clock!.now() : Date.now;
    this.newId = deps.newId ?? randomUUID;
    this.log = deps.log;
    this.push = deps.push;
  }

  attach(manager: RoomManager): void {
    this.manager = manager;
  }

  // -------------------------------------------------------------------------
  // Online status (D35)
  // -------------------------------------------------------------------------

  connected(socket: HubSocket, user: AuthUser, onScreen = true): void {
    if (!onScreen) this.offScreen.add(socket);
    let set = this.sockets.get(user.id);
    const first = !set;
    if (!set) this.sockets.set(user.id, (set = new Set()));
    set.add(socket);
    if (first && !user.isGuest) void this.loadFriends(user.id);
  }

  disconnected(socket: HubSocket, userId: string): void {
    this.offScreen.delete(socket);
    const set = this.sockets.get(userId);
    if (!set?.delete(socket) || set.size > 0) return;
    this.sockets.delete(userId);
    this.publish(userId); // → offline
    this.friendsOf.delete(userId);
    this.sent.delete(userId);
    this.hidden.delete(userId);
    this.settingsGen.delete(userId);
  }

  isOnline(userId: string): boolean {
    return this.sockets.has(userId);
  }

  /** D53 — the app went to the background or came back; a browser tab was hidden or shown. */
  screen(socket: HubSocket, onScreen: boolean): void {
    if (onScreen) this.offScreen.delete(socket);
    else this.offScreen.add(socket);
  }

  /** D53 — does the player have the game open on screen on any device? Then pop-ups show there and nothing is pushed. */
  onScreen(userId: string): boolean {
    for (const s of this.sockets.get(userId) ?? []) if (!this.offScreen.has(s)) return true;
    return false;
  }

  /**
   * What friends see — never where (D35). Offline for a player who appears offline (D42),
   * and until their settings and friends are loaded, so a hidden player never flashes online.
   */
  statusOf(userId: string): PresenceStatus {
    if (!this.sockets.has(userId) || !this.friendsOf.has(userId) || this.hidden.has(userId)) return 'offline';
    const seated = this.manager?.activeRoomOf(userId);
    if (seated) return seated.status === 'playing' ? 'playing' : 'lobby';
    if (this.manager?.watchingRoomOf(userId)) return 'watching';
    return 'online';
  }

  /** A room changed: everyone who is (or just was) in it may have a new status. */
  roomChanged(room: Room): void {
    const now = new Set(room.isActive() ? room.gameRecipients() : []);
    const before = this.roomPeople.get(room.code);
    if (now.size > 0) this.roomPeople.set(room.code, now);
    else this.roomPeople.delete(room.code);
    for (const id of new Set([...(before ?? []), ...now])) this.publish(id);
  }

  private async loadFriends(userId: string): Promise<void> {
    const gen = this.settingsGen.get(userId) ?? 0;
    try {
      const [ids, settings] = await Promise.all([this.repo.friendIds(userId), this.repo.getSettings(userId)]);
      if (!this.sockets.has(userId)) return; // gone again meanwhile
      if ((this.settingsGen.get(userId) ?? 0) === gen) this.hide(userId, !settings.privacy.onlineStatus);
      this.friendsOf.set(userId, new Set(ids));
      this.publish(userId, true);
    } catch (err) {
      this.log?.error({ err, userId }, 'could not load friends');
    }
  }

  private hide(userId: string, hidden: boolean): void {
    if (hidden) this.hidden.add(userId);
    else this.hidden.delete(userId);
  }

  /** D42/D43 — new settings: friends see the new status at once, and the player's other devices update. */
  settingsChanged(userId: string, settings: AccountSettings): void {
    if (this.sockets.has(userId)) {
      this.settingsGen.set(userId, (this.settingsGen.get(userId) ?? 0) + 1);
      this.hide(userId, !settings.privacy.onlineStatus);
      this.publish(userId);
    }
    this.emitTo(userId, 'me:settings', settings);
  }

  /** Tell this player's online friends their status, if it changed. */
  private publish(userId: string, force = false): void {
    const friends = this.friendsOf.get(userId);
    if (!friends) return; // a guest, or not loaded yet
    const status = this.statusOf(userId);
    if (!force && this.sent.get(userId) === status) return;
    this.sent.set(userId, status);
    for (const f of friends) this.emitTo(f, 'friend:status', { userId, status });
  }

  // -------------------------------------------------------------------------
  // Friends (D34) — the routes change storage, then tell the hub
  // -------------------------------------------------------------------------

  /** Two players became friends: from now on each sees the other's status. */
  linked(a: string, b: string): void {
    this.friendsOf.get(a)?.add(b);
    this.friendsOf.get(b)?.add(a);
    this.emitTo(a, 'friend:status', { userId: b, status: this.statusOf(b) });
    this.emitTo(b, 'friend:status', { userId: a, status: this.statusOf(a) });
  }

  /** No longer friends: neither sees the other's status any more. */
  unlinked(a: string, b: string): void {
    this.friendsOf.get(a)?.delete(b);
    this.friendsOf.get(b)?.delete(a);
  }

  /** These players should fetch their friends and requests again. */
  changed(...userIds: string[]): void {
    for (const id of new Set(userIds)) this.emitTo(id, 'friends:changed');
  }

  /** Friends and players with a request to or from this player. */
  async relatedTo(userId: string): Promise<string[]> {
    const [friends, incoming, outgoing] = await Promise.all([
      this.repo.friendIds(userId),
      this.repo.incomingRequests(userId),
      this.repo.outgoingRequests(userId),
    ]);
    return [...new Set([...friends, ...incoming.map((r) => r.user.id), ...outgoing.map((r) => r.user.id)])];
  }

  /** A new name or picture: the lists that show it are stale. */
  async profileChanged(userId: string): Promise<void> {
    try {
      this.changed(...(await this.relatedTo(userId)));
    } catch (err) {
      this.log?.error({ err, userId }, 'could not tell friends about a profile change');
    }
  }

  /** The account is gone (storage already removed its friends, requests and notifications). */
  accountDeleted(userId: string, related: string[]): void {
    for (const id of related) this.friendsOf.get(id)?.delete(userId);
    this.friendsOf.delete(userId);
    this.changed(...related);
  }

  /** D34 — at most 30 new requests an hour per player. */
  takeRequestSlot(userId: string): boolean {
    const now = this.now();
    const recent = (this.requestTimes.get(userId) ?? []).filter((t) => now - t < HOUR);
    if (recent.length >= SOCIAL_LIMITS.requestsPerHour) {
      this.requestTimes.set(userId, recent);
      return false;
    }
    recent.push(now);
    this.requestTimes.set(userId, recent);
    return true;
  }

  // -------------------------------------------------------------------------
  // Invitations (D36)
  // -------------------------------------------------------------------------

  /** A seated player invites a friend: to play (lobby) or to watch (match). */
  async invite(from: AuthUser, toId: string): Promise<{ kind: 'roomInvite' | 'gameInvite' }> {
    if (from.isGuest) throw new RoomError('GUEST_NOT_ALLOWED', 'Create an account to invite friends');
    const room = this.manager?.activeRoomOf(from.id);
    if (!room) throw new RoomError('NOT_IN_ROOM', 'Take a seat in a room first');
    if (toId === from.id) throw new RoomError('BAD_REQUEST', 'You cannot invite yourself');
    if (!(await this.repo.areFriends(from.id, toId))) throw new RoomError('NOT_FRIENDS', 'You can only invite friends');
    if (room.activeSeatOf(toId) !== null || room.isSpectator(toId)) throw new RoomError('ALREADY_IN_ROOM', 'Already in this room');
    if (!(await this.repo.getSettings(toId)).privacy.invitations) throw new RoomError('INVITES_OFF', 'They are not taking invitations'); // D42
    const key = `${from.id}:${toId}:${room.code}`;
    const now = this.now();
    const last = this.invitedAt.get(key);
    if (last !== undefined && now - last < SOCIAL_LIMITS.inviteCooldownMs) throw new RoomError('RATE_LIMITED', 'You just invited them');
    const me = await this.repo.getUser(from.id);
    if (!me || me.deleted) throw new RoomError('UNAUTHENTICATED', 'Sign in again');
    this.invitedAt.set(key, now);
    const kind = room.status === 'playing' ? 'gameInvite' : 'roomInvite';
    await this.notify(toId, { kind, from: publicUser(me), code: room.code });
    return { kind };
  }

  // -------------------------------------------------------------------------
  // Notifications (D37)
  // -------------------------------------------------------------------------

  /** Store a notification and push it to the player's devices — unless the player switched that kind off (D41). */
  async notify(userId: string, body: NotificationBody): Promise<AppNotification | null> {
    const { subjectId, data } = split(body);
    const createdAt = new Date(this.now());
    const id = this.newId();
    try {
      if (!notificationAllowed(await this.repo.getSettings(userId), body.kind)) return null;
      await this.repo.addNotification({ id, userId, kind: body.kind, subjectId, data, createdAt }, SOCIAL_LIMITS.notificationsKept);
    } catch (err) {
      this.log?.error({ err, userId, kind: body.kind }, 'could not store a notification');
      return null;
    }
    const out = { ...body, id, at: createdAt.toISOString(), read: false } as AppNotification;
    this.emitTo(userId, 'notify:new', out);
    if (this.push && !this.onScreen(userId)) void this.push.send(userId, out); // D53
    return out;
  }

  /** The latest notifications, with each player's current name and picture. */
  async list(userId: string): Promise<NotificationList> {
    const rows = await this.repo.notifications(userId, SOCIAL_LIMITS.notificationsKept);
    const ids = [...new Set(rows.flatMap((r) => (r.subjectId ? [r.subjectId] : [])))];
    const people = new Map((await this.repo.getUsers(ids)).filter((u) => !u.deleted).map((u) => [u.id, publicUser(u)]));
    const items = rows.flatMap((r) => {
      const n = join(r, r.subjectId ? (people.get(r.subjectId) ?? null) : null);
      return n ? [n] : [];
    });
    return { items, unread: items.filter((n) => !n.read).length };
  }

  async markRead(userId: string): Promise<void> {
    await this.repo.markNotificationsRead(userId, new Date(this.now()));
    this.emitTo(userId, 'notify:read');
  }

  /** E.g. the friend request from X was answered or cancelled: its notification goes. */
  async removeNotes(userId: string, kind: NotificationKind, subjectId: string): Promise<void> {
    for (const id of await this.repo.removeNotifications(userId, kind, subjectId)) this.emitTo(userId, 'notify:removed', { id });
  }

  /** A match was saved: results for players who were not at the table, and level-ups. */
  matchRecorded = (m: MatchRecorded): void => {
    const result = m.result;
    if (m.status !== 'completed' || !result) return;
    void (async () => {
      for (const h of m.humans) {
        const award = m.awards.find((a) => a.userId === h.userId);
        if (h.absent) {
          await this.notify(h.userId, {
            kind: 'matchResult',
            matchId: m.matchId,
            result: outcomeOf(result, h.team, h.left),
            left: h.left,
            team: h.team,
            teamScores: m.teamScores,
            xp: award?.xp ?? 0,
          });
        }
        if (award && levelFor(award.after).level > levelFor(award.before).level) {
          await this.notify(h.userId, { kind: 'levelUp', level: levelFor(award.after).level });
        }
      }
    })();
  };

  /** A new account (or a guest who became one, D30). */
  accountCreated(userId: string, keptGuest: boolean): void {
    void this.notify(userId, { kind: 'welcome', keptGuest });
  }

  // -------------------------------------------------------------------------

  /** Forget old invitation and request times (call every minute or so). */
  sweep(): void {
    const now = this.now();
    for (const [k, t] of this.invitedAt) if (now - t >= SOCIAL_LIMITS.inviteCooldownMs) this.invitedAt.delete(k);
    for (const [k, times] of this.requestTimes) {
      const recent = times.filter((t) => now - t < HOUR);
      if (recent.length) this.requestTimes.set(k, recent);
      else this.requestTimes.delete(k);
    }
  }

  /** Send to every device of a player (nothing when they are offline). */
  private emitTo<E extends keyof S2CEvents>(userId: string, event: E, ...args: Parameters<S2CEvents[E]>): void {
    for (const s of this.sockets.get(userId) ?? []) (s.emit as (e: string, ...a: unknown[]) => boolean)(event, ...args);
  }
}

/** Split a notification into the player it is about and the rest (stored as data). */
function split(body: NotificationBody): { subjectId: string | null; data: Record<string, unknown> } {
  switch (body.kind) {
    case 'friendRequest':
      return { subjectId: body.from.id, data: {} };
    case 'roomInvite':
    case 'gameInvite':
      return { subjectId: body.from.id, data: { code: body.code } };
    case 'friendAccepted':
      return { subjectId: body.by.id, data: {} };
    case 'matchResult': {
      const { kind: _k, ...rest } = body;
      return { subjectId: null, data: rest };
    }
    case 'levelUp':
      return { subjectId: null, data: { level: body.level } };
    case 'welcome':
      return { subjectId: null, data: { keptGuest: body.keptGuest } };
    case 'achievement':
      return { subjectId: null, data: { ids: body.ids, matchId: body.matchId } };
  }
}

/** Rebuild a stored notification; null when the player it is about is gone. */
function join(n: StoredNotification, subject: PublicUser | null): AppNotification | null {
  const base = { id: n.id, at: n.createdAt.toISOString(), read: n.readAt !== null };
  const d = n.data;
  switch (n.kind) {
    case 'friendRequest':
      return subject ? { ...base, kind: 'friendRequest', from: subject } : null;
    case 'friendAccepted':
      return subject ? { ...base, kind: 'friendAccepted', by: subject } : null;
    case 'roomInvite':
    case 'gameInvite':
      return subject && typeof d.code === 'string' ? { ...base, kind: n.kind, from: subject, code: d.code } : null;
    case 'matchResult':
      return {
        ...base,
        kind: 'matchResult',
        matchId: String(d.matchId),
        result: d.result === 'win' || d.result === 'tie' ? d.result : 'loss',
        left: d.left === true,
        team: d.team === 1 ? 1 : 0,
        teamScores: Array.isArray(d.teamScores) ? [Number(d.teamScores[0]) || 0, Number(d.teamScores[1]) || 0] : [0, 0],
        xp: Number(d.xp) || 0,
      };
    case 'levelUp':
      return { ...base, kind: 'levelUp', level: Number(d.level) || 1 };
    case 'welcome':
      return { ...base, kind: 'welcome', keptGuest: d.keptGuest === true };
    case 'achievement': {
      // badges retired from the catalogue are left out; nothing left → nothing to show
      const ids = Array.isArray(d.ids) ? d.ids.filter((x): x is AchievementId => typeof x === 'string' && isAchievementId(x)) : [];
      return ids.length ? { ...base, kind: 'achievement', ids, matchId: String(d.matchId ?? '') } : null;
    }
    default:
      return null;
  }
}
