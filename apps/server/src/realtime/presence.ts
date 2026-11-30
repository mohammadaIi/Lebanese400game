import type { Socket } from 'socket.io';

/** Which sockets of which users are attached to which room. A socket is in at most one room. */
export class Presence {
  private readonly byRoom = new Map<string, Map<string, Set<Socket>>>();

  add(code: string, userId: string, socket: Socket): void {
    let users = this.byRoom.get(code);
    if (!users) this.byRoom.set(code, (users = new Map()));
    let sockets = users.get(userId);
    if (!sockets) users.set(userId, (sockets = new Set()));
    sockets.add(socket);
  }

  /** Returns true when the user has no sockets left in that room. */
  remove(code: string, userId: string, socket: Socket): boolean {
    const users = this.byRoom.get(code);
    const sockets = users?.get(userId);
    if (!users || !sockets) return true;
    sockets.delete(socket);
    if (sockets.size > 0) return false;
    users.delete(userId);
    if (users.size === 0) this.byRoom.delete(code);
    return true;
  }

  /** Remove every socket of a user from a room; returns those sockets. */
  removeUser(code: string, userId: string): Socket[] {
    const users = this.byRoom.get(code);
    const sockets = [...(users?.get(userId) ?? [])];
    users?.delete(userId);
    if (users && users.size === 0) this.byRoom.delete(code);
    return sockets;
  }

  users(code: string): [string, Set<Socket>][] {
    return [...(this.byRoom.get(code)?.entries() ?? [])];
  }

  socketsOf(code: string, userId: string): Socket[] {
    return [...(this.byRoom.get(code)?.get(userId) ?? [])];
  }

  dropRoom(code: string): Socket[] {
    const all = this.users(code).flatMap(([, s]) => [...s]);
    this.byRoom.delete(code);
    return all;
  }
}

/** Simple token bucket for per-socket rate limiting. */
export class TokenBucket {
  private tokens: number;
  private last: number;

  constructor(
    private readonly capacity: number,
    private readonly refillPerSecond: number,
    private readonly now: () => number = Date.now,
  ) {
    this.tokens = capacity;
    this.last = now();
  }

  take(): boolean {
    const t = this.now();
    this.tokens = Math.min(this.capacity, this.tokens + ((t - this.last) / 1000) * this.refillPerSecond);
    this.last = t;
    if (this.tokens < 1) return false;
    this.tokens -= 1;
    return true;
  }
}
