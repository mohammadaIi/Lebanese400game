import { RoomError } from './errors';
import { generateRoomCode } from './codes';
import { Room, type RoomDeps, type RoomUser } from './Room';

/** Creates, finds and cleans up rooms. Single process: rooms live in memory. */
export class RoomManager {
  private readonly rooms = new Map<string, Room>();

  constructor(
    private readonly deps: RoomDeps,
    private readonly makeCode: () => string = () => generateRoomCode(),
  ) {}

  get size(): number {
    return this.rooms.size;
  }

  create(owner: RoomUser): Room {
    this.ensureNotSeatedElsewhere(owner.id, null);
    let code = this.makeCode();
    for (let i = 0; this.rooms.has(code); i++) {
      if (i > 50) throw new RoomError('INTERNAL', 'Could not allocate a room code');
      code = this.makeCode();
    }
    const room = new Room(code, owner, this.deps);
    this.rooms.set(code, room);
    this.deps.onChange(room, { type: 'room' });
    return room;
  }

  get(code: string): Room | undefined {
    return this.rooms.get(code.toUpperCase());
  }

  require(code: string): Room {
    const room = this.get(code);
    if (!room) throw new RoomError('ROOM_NOT_FOUND', 'Room not found');
    return room;
  }

  /** The active room (lobby or match) where this user still holds a seat. */
  activeRoomOf(userId: string): Room | undefined {
    for (const room of this.rooms.values()) {
      if (room.isActive() && room.activeSeatOf(userId) !== null) return room;
    }
    return undefined;
  }

  /** The match this user is watching as an approved spectator, if any (D35 status). */
  watchingRoomOf(userId: string): Room | undefined {
    for (const room of this.rooms.values()) {
      if (room.status === 'playing' && room.isSpectator(userId)) return room;
    }
    return undefined;
  }

  /** A user may hold a seat in only one active room at a time. */
  ensureNotSeatedElsewhere(userId: string, code: string | null): void {
    const other = this.activeRoomOf(userId);
    if (other && other.code !== code) {
      throw new RoomError('ALREADY_SEATED', `You are already in room ${other.code}`);
    }
  }

  /** Remove finished/closed rooms and idle lobbies. Call periodically. */
  sweep(): number {
    const now = this.deps.clock.now();
    const idle = this.deps.timing.roomIdleMs;
    let removed = 0;
    for (const [code, room] of this.rooms) {
      const stale = now - room.lastActivityAt >= idle;
      const done = !room.isActive();
      const deadLobby = room.status === 'lobby' && !room.hasConnectedHuman() && stale;
      if ((done && stale) || deadLobby) {
        if (deadLobby) room.close();
        room.dispose();
        this.rooms.delete(code);
        removed++;
      }
    }
    return removed;
  }

  /**
   * Server shutdown: rooms live in memory, so matches still running are
   * recorded as abandoned. Waits for pending database writes.
   */
  async shutdown(): Promise<void> {
    for (const room of this.rooms.values()) if (room.status === 'playing') room.abandon();
    await Promise.all([...this.rooms.values()].map((r) => r.flush()));
    this.disposeAll();
  }

  disposeAll(): void {
    for (const room of this.rooms.values()) room.dispose();
    this.rooms.clear();
  }
}
