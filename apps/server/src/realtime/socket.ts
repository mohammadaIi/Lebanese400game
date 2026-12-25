/**
 * Socket.IO transport.
 *
 * - Every connection must present a valid session token (handshake `auth.token`).
 * - Every message is rate-limited, validated with zod (packages/shared) and
 *   answered through an acknowledgement `{ ok, data } | { ok: false, error }`.
 * - Outgoing game data is computed PER USER from the room (`gameSnapshotFor`):
 *   players get their own hand only, approved spectators get all hands.
 *   The raw match state is never sent.
 * - Every connected socket counts as "online" for friends (D35, `SocialHub`),
 *   whatever screen it is on.
 */
import type { Server, Socket } from 'socket.io';
import { type Ack, type C2SEvent, type C2SParsed, parseC2S, type S2CEvents } from '@l400/shared';
import type { AuthUser, TokenService } from '../auth/tokens';
import { RoomError } from '../rooms/errors';
import type { Logger, Room, RoomChange } from '../rooms/Room';
import type { RoomManager } from '../rooms/RoomManager';
import type { SocialHub } from '../social/SocialHub';
import { Presence, TokenBucket } from './presence';

interface SocketData {
  user: AuthUser;
  roomCode: string | null;
}

type AppSocket = Socket<Record<string, never>, S2CEvents, Record<string, never>, SocketData>;

export interface RealtimeOptions {
  /** Messages per socket: burst size and refill per second. */
  rateLimit?: { capacity: number; perSecond: number };
}

export class Realtime {
  readonly presence = new Presence();
  private manager!: RoomManager;

  constructor(
    private readonly io: Server,
    private readonly tokens: TokenService,
    private readonly log: Logger,
    private readonly social: SocialHub | null = null,
    private readonly opts: RealtimeOptions = {},
  ) {}

  /** RoomManager is created with `onRoomChange` as its callback, then attached here. */
  attach(manager: RoomManager): void {
    this.manager = manager;
    this.io.use(async (socket, next) => {
      try {
        (socket as AppSocket).data.user = await this.tokens.verify(socket.handshake.auth?.token);
        (socket as AppSocket).data.roomCode = null;
        next();
      } catch {
        next(new Error('UNAUTHENTICATED'));
      }
    });
    this.io.on('connection', (socket) => this.onConnection(socket as AppSocket));
  }

  // -------------------------------------------------------------------------
  // Outgoing: room changes → per-user payloads
  // -------------------------------------------------------------------------

  onRoomChange = (room: Room, change: RoomChange): void => {
    const code = room.code;
    if (change.type === 'room') this.social?.roomChanged(room); // friends see lobby / playing / watching (D35)
    switch (change.type) {
      case 'room':
        for (const [userId, sockets] of this.presence.users(code)) {
          const snap = room.snapshotFor(userId);
          for (const s of sockets) s.emit('room:state', snap);
        }
        return;
      case 'game':
        // live play goes to players only — spectators get delayed frames (D23)
        for (const [userId, sockets] of this.presence.users(code)) {
          if (room.isSpectator(userId)) continue;
          const snap = room.gameSnapshotFor(userId, change.events);
          if (!snap) continue; // not a player → nothing
          for (const s of sockets) s.emit('game:state', snap);
        }
        return;
      case 'spectatorGame':
        for (const [userId, sockets] of this.presence.users(code)) {
          if (!room.isSpectator(userId)) continue;
          for (const s of sockets) s.emit('game:state', change.snapshot);
        }
        return;
      case 'sticker':
      case 'spectatorSticker': {
        // stickers: live to seated players, delayed to approved spectators (D23, D26) — nobody else
        const wants = change.type === 'spectatorSticker' ? 'spectator' : 'player';
        for (const [userId, sockets] of this.presence.users(code)) {
          if (room.roleOf(userId).role !== wants) continue;
          for (const s of sockets) s.emit('room:sticker', { seat: change.seat, stickerId: change.stickerId });
        }
        return;
      }
      case 'closed':
        for (const s of this.presence.dropRoom(code)) {
          s.emit('room:closed', { code, reason: change.reason });
          this.unbindSocket(s as AppSocket);
        }
        return;
      case 'kicked':
        for (const s of this.presence.removeUser(code, change.userId)) {
          s.emit('room:closed', { code, reason: 'kicked' });
          this.unbindSocket(s as AppSocket);
        }
        return;
      case 'left':
        for (const s of this.presence.removeUser(code, change.userId)) this.unbindSocket(s as AppSocket);
        return;
      case 'spectateResult':
        for (const s of this.presence.socketsOf(code, change.userId)) {
          s.emit('spectate:result', { code, approved: change.approved });
          if (change.approved) {
            s.emit('room:state', room.snapshotFor(change.userId));
            const g = room.gameSnapshotFor(change.userId);
            if (g) s.emit('game:state', g);
          }
        }
        if (!change.approved) {
          for (const s of this.presence.removeUser(code, change.userId)) this.unbindSocket(s as AppSocket);
        }
        return;
    }
  };

  // -------------------------------------------------------------------------
  // Incoming
  // -------------------------------------------------------------------------

  private onConnection(socket: AppSocket): void {
    const user = socket.data.user;
    // D53: the app or browser tab says whether the game is on screen (older clients: it is)
    this.social?.connected(socket, user, socket.handshake.auth?.onScreen !== false);
    const rl = this.opts.rateLimit ?? { capacity: 20, perSecond: 10 };
    const bucket = new TokenBucket(rl.capacity, rl.perSecond);

    const on = <E extends C2SEvent>(event: E, fn: (data: C2SParsed<E>) => unknown) => {
      socket.on(event as never, async (payload: unknown, ack?: unknown) => {
        const reply = (res: Ack) => {
          if (typeof ack === 'function') (ack as (r: Ack) => void)(res);
        };
        if (!bucket.take()) return reply({ ok: false, error: { code: 'RATE_LIMITED', message: 'Too many messages' } });
        const parsed = parseC2S(event, payload);
        if (!parsed.ok) return reply({ ok: false, error: { code: 'BAD_REQUEST', message: parsed.message } });
        try {
          const data = await fn(parsed.data);
          reply({ ok: true, data: data ?? null });
        } catch (err) {
          if (err instanceof RoomError) {
            reply({ ok: false, error: { code: err.code, message: err.message } });
            if (err.code === 'STALE_SEQ') this.resync(socket);
          } else {
            this.log.error({ err, event, user: user.id }, 'handler failed');
            reply({ ok: false, error: { code: 'INTERNAL', message: 'Something went wrong' } });
          }
        }
      });
    };

    const current = (): Room => {
      const code = socket.data.roomCode;
      const room = code ? this.manager.get(code) : undefined;
      if (!room) throw new RoomError('NOT_IN_ROOM', 'Join a room first');
      return room;
    };

    on('room:create', () => {
      const room = this.manager.create(user);
      this.bind(socket, room);
      this.resync(socket);
      return { code: room.code, inviteUrl: room.inviteUrl };
    });

    on('room:join', ({ code }) => {
      const room = this.manager.require(code);
      this.manager.ensureNotSeatedElsewhere(user.id, room.code);
      const { seat } = room.join(user);
      this.bind(socket, room);
      this.resync(socket);
      return { code: room.code, seat };
    });

    on('room:leave', ({ newOwnerUserId }) => {
      const room = current();
      room.leave(user.id, newOwnerUserId);
      for (const s of this.presence.removeUser(room.code, user.id)) this.unbindSocket(s as AppSocket);
      return null;
    });

    on('room:ready', ({ ready }) => current().setReady(user.id, ready));
    on('room:addBot', ({ seat }) => current().addBot(user.id, seat));
    on('room:removeBot', ({ seat }) => current().removeBot(user.id, seat));
    on('room:fillBots', () => current().fillBots(user.id));
    on('room:kick', ({ seat }) => current().kick(user.id, seat));
    on('room:lock', ({ locked }) => current().setLocked(user.id, locked));
    on('room:swapSeats', ({ a, b }) => current().swapSeats(user.id, a, b));
    on('room:transferOwner', ({ userId }) => current().transferOwner(user.id, userId));
    on('room:start', () => current().start(user.id));

    on('spectate:request', ({ code }) => {
      const room = this.manager.require(code);
      const status = room.requestSpectate(user);
      this.bind(socket, room);
      if (status === 'approved') this.resync(socket);
      else socket.emit('room:state', room.snapshotFor(user.id));
      return { status };
    });
    on('spectate:decide', ({ userId, approve }) => current().decideSpectator(user.id, userId, approve));
    on('spectate:leave', () => {
      const room = current();
      if (!room.isSpectator(user.id) && room.roleOf(user.id).role !== 'pendingSpectator') {
        throw new RoomError('NOT_IN_ROOM', 'You are not watching this room');
      }
      room.leave(user.id);
      for (const s of this.presence.removeUser(room.code, user.id)) this.unbindSocket(s as AppSocket);
      return null;
    });

    on('game:action', ({ seq, action }) => current().act(user.id, seq, action));
    on('game:sticker', ({ stickerId }) => current().sendSticker(user.id, stickerId));
    // D28 — owner only; the room checks the authenticated user, never anything the client claims
    on('game:restart', () => current().restart(user.id));

    on('me:activeRoom', () => {
      const room = this.manager.activeRoomOf(user.id);
      return room ? { code: room.code, status: room.status } : null;
    });

    // D36 — invite a friend to the room I am seated in: to play (lobby) or to watch (match)
    on('room:invite', ({ userId }) => {
      if (!this.social) throw new RoomError('INTERNAL', 'Invitations are not available');
      return this.social.invite(user, userId);
    });

    // D53 — the app went to the background (or a browser tab was hidden), or came back
    on('client:screen', ({ onScreen }) => {
      this.social?.screen(socket, onScreen);
      return null;
    });

    socket.on('disconnect', () => {
      this.social?.disconnected(socket, user.id);
      const code = socket.data.roomCode;
      if (!code) return;
      socket.data.roomCode = null;
      const last = this.presence.remove(code, user.id, socket);
      if (last) this.manager.get(code)?.disconnect(user.id);
    });
  }

  // -------------------------------------------------------------------------
  // Helpers
  // -------------------------------------------------------------------------

  /** Attach a socket to a room (detaching it from any previous room). */
  private bind(socket: AppSocket, room: Room): void {
    const prev = socket.data.roomCode;
    if (prev && prev !== room.code) {
      const last = this.presence.remove(prev, socket.data.user.id, socket);
      if (last) this.manager.get(prev)?.disconnect(socket.data.user.id);
    }
    socket.data.roomCode = room.code;
    this.presence.add(room.code, socket.data.user.id, socket);
  }

  private unbindSocket(socket: AppSocket): void {
    socket.data.roomCode = null;
  }

  /** Send this socket the full current room + game state. */
  private resync(socket: AppSocket): void {
    const code = socket.data.roomCode;
    const room = code ? this.manager.get(code) : undefined;
    if (!room) return;
    socket.emit('room:state', room.snapshotFor(socket.data.user.id));
    const g = room.gameSnapshotFor(socket.data.user.id);
    if (g) socket.emit('game:state', g);
  }
}
