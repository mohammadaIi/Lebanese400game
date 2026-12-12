/**
 * Phase 5b — friends and notifications over HTTP (D34–D37).
 *
 * Security:
 * - Who is asking always comes from the game session token, never from the body.
 * - Friends are for accounts only (D34); search results and lists carry public
 *   fields only (picture, username, level) — never an email or login id.
 * - Online status is only for friends and never includes a room code (D35).
 * - Answering a request needs that request to exist: nobody can add themselves
 *   to someone's friends.
 * - D42: a player can take no new friend requests (they are not found in search either).
 */
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import {
  type FriendsOverview,
  type NotificationList,
  type PlayerSearchResult,
  type Relation,
  searchPrefix,
  SendFriendRequestSchema,
  type SendRequestResult,
  SOCIAL_LIMITS,
  sortFriends,
  UserIdSchema,
} from '@l400/shared';
import type { TokenService } from '../auth/tokens';
import type { AccountRecord, RequestRecord, Store } from '../db/repository';
import type { SocialHub } from '../social/SocialHub';
import { HttpError } from './errors';
import { callerOf } from './session';
import { publicUser } from './views';

export interface SocialDeps {
  tokens: TokenService;
  repo: Store;
  hub: SocialHub;
}

const limit = (max: number) => ({ config: { rateLimit: { max, timeWindow: '1 minute' } } });

export function registerSocialRoutes(app: FastifyInstance, deps: SocialDeps): void {
  const { tokens, repo, hub } = deps;

  /** The caller's account: guests (and accounts still choosing a username) may not use friends. */
  async function account(req: FastifyRequest): Promise<AccountRecord> {
    const who = await callerOf(tokens, req);
    const u = await repo.getUser(who.id);
    if (!u || u.deleted) throw new HttpError(401, 'UNAUTHENTICATED', 'Account not found — sign in again');
    if (u.isGuest || !u.username) throw new HttpError(403, 'GUEST_NOT_ALLOWED', 'Create an account to add friends');
    return u;
  }

  function idParam(raw: string): string {
    const id = UserIdSchema.safeParse(raw);
    if (!id.success) throw new HttpError(400, 'BAD_REQUEST', 'Invalid player');
    return id.data;
  }

  /** Another player who can be a friend: an account with a username that still exists. */
  async function other(raw: string, me: AccountRecord): Promise<AccountRecord> {
    const id = idParam(raw);
    const u = id !== me.id ? await repo.getUser(id) : null;
    if (!u || u.deleted || u.isGuest || !u.username) throw new HttpError(404, 'NOT_FOUND', 'No such player');
    return u;
  }

  /** The request from → to becomes a friendship (D34). */
  async function befriend(from: AccountRecord, to: AccountRecord): Promise<void> {
    const [a, b] = await Promise.all([repo.friendIds(from.id), repo.friendIds(to.id)]);
    if (a.length >= SOCIAL_LIMITS.friends || b.length >= SOCIAL_LIMITS.friends) throw new HttpError(409, 'FRIENDS_FULL', 'A friend list is full');
    if (!(await repo.acceptRequest(from.id, to.id, new Date()))) throw new HttpError(404, 'NO_SUCH_REQUEST', 'No such request');
    hub.linked(from.id, to.id);
    await hub.removeNotes(to.id, 'friendRequest', from.id);
    await hub.removeNotes(from.id, 'friendRequest', to.id); // when both had asked
    await hub.notify(from.id, { kind: 'friendAccepted', by: publicUser(to) });
    hub.changed(from.id, to.id);
  }

  const newestFirst = (a: RequestRecord, b: RequestRecord) => b.at.getTime() - a.at.getTime();
  const request = (r: RequestRecord) => ({ user: publicUser(r.user), at: r.at.toISOString() });

  // ---- my friends and requests
  app.get('/friends', limit(120), async (req): Promise<FriendsOverview> => {
    const me = await account(req);
    const [friends, incoming, outgoing] = await Promise.all([repo.friends(me.id), repo.incomingRequests(me.id), repo.outgoingRequests(me.id)]);
    return {
      friends: sortFriends(friends.map((f) => ({ user: publicUser(f.user), status: hub.statusOf(f.user.id), since: f.since.toISOString() }))),
      incoming: incoming.sort(newestFirst).map(request),
      outgoing: outgoing.sort(newestFirst).map(request),
    };
  });

  // ---- find players by username (not /users/search: «search» is a valid username)
  app.get<{ Querystring: { q?: string } }>('/friends/search', limit(60), async (req): Promise<PlayerSearchResult[]> => {
    const me = await account(req);
    const prefix = searchPrefix(String(req.query.q ?? ''));
    if (!prefix) return [];
    const found = await repo.searchAccounts(prefix, me.id, SOCIAL_LIMITS.searchResults);
    if (found.length === 0) return [];
    const [friends, incoming, outgoing] = await Promise.all([repo.friendIds(me.id), repo.incomingRequests(me.id), repo.outgoingRequests(me.id)]);
    const rel = new Map<string, Relation>([
      ...outgoing.map((r) => [r.user.id, 'outgoing'] as const),
      ...incoming.map((r) => [r.user.id, 'incoming'] as const),
      ...friends.map((id) => [id, 'friend'] as const),
    ]);
    return found.map((u) => ({ user: publicUser(u), relation: rel.get(u.id) ?? 'none' }));
  });

  // ---- send a request; if they already asked me, we are friends at once
  app.post('/friends/requests', limit(30), async (req): Promise<SendRequestResult> => {
    const me = await account(req);
    const body = SendFriendRequestSchema.safeParse(req.body ?? {});
    if (!body.success) throw new HttpError(400, 'BAD_REQUEST', 'Invalid request');
    const them = await other(body.data.userId, me);
    if (await repo.areFriends(me.id, them.id)) return { status: 'friends' };
    if (await repo.hasRequest(them.id, me.id)) {
      await befriend(them, me);
      return { status: 'friends' };
    }
    if (await repo.hasRequest(me.id, them.id)) return { status: 'sent' };
    if (!(await repo.getSettings(them.id)).privacy.friendRequests) throw new HttpError(403, 'REQUESTS_OFF', 'This player is not taking friend requests');
    if ((await repo.friendIds(me.id)).length >= SOCIAL_LIMITS.friends) throw new HttpError(409, 'FRIENDS_FULL', 'Your friend list is full');
    if ((await repo.outgoingRequests(me.id)).length >= SOCIAL_LIMITS.outgoingRequests) {
      throw new HttpError(429, 'TOO_MANY_REQUESTS', 'Too many requests are waiting for an answer');
    }
    if (!hub.takeRequestSlot(me.id)) throw new HttpError(429, 'RATE_LIMITED', 'Too many requests this hour');
    if (await repo.addRequest(me.id, them.id, new Date())) {
      await hub.notify(them.id, { kind: 'friendRequest', from: publicUser(me) });
      hub.changed(me.id, them.id);
    }
    return { status: 'sent' };
  });

  // ---- answer a request
  app.post<{ Params: { userId: string } }>('/friends/requests/:userId/accept', limit(60), async (req): Promise<SendRequestResult> => {
    const me = await account(req);
    const them = await other(req.params.userId, me);
    if (await repo.areFriends(me.id, them.id)) return { status: 'friends' }; // accepted on another device
    await befriend(them, me);
    return { status: 'friends' };
  });

  // the sender is not told (D34)
  app.post<{ Params: { userId: string } }>('/friends/requests/:userId/reject', limit(60), async (req, reply: FastifyReply) => {
    const me = await account(req);
    const id = idParam(req.params.userId);
    await repo.removeRequest(id, me.id);
    await hub.removeNotes(me.id, 'friendRequest', id);
    hub.changed(me.id);
    return reply.code(204).send();
  });

  // ---- cancel my request
  app.delete<{ Params: { userId: string } }>('/friends/requests/:userId', limit(60), async (req, reply: FastifyReply) => {
    const me = await account(req);
    const id = idParam(req.params.userId);
    if (await repo.removeRequest(me.id, id)) {
      await hub.removeNotes(id, 'friendRequest', me.id);
      hub.changed(me.id, id);
    }
    return reply.code(204).send();
  });

  // ---- remove a friend; the other player is not told (D34)
  app.delete<{ Params: { userId: string } }>('/friends/:userId', limit(60), async (req, reply: FastifyReply) => {
    const me = await account(req);
    const id = idParam(req.params.userId);
    if (await repo.removeFriend(me.id, id)) {
      hub.unlinked(me.id, id);
      hub.changed(me.id);
    }
    return reply.code(204).send();
  });

  // ---- notifications (D37): guests too — level-ups and match results
  app.get('/notifications', limit(120), async (req): Promise<NotificationList> => {
    const who = await callerOf(tokens, req);
    return hub.list(who.id);
  });

  app.post('/notifications/read', limit(60), async (req, reply: FastifyReply) => {
    const who = await callerOf(tokens, req);
    await hub.markRead(who.id);
    return reply.code(204).send();
  });
}
