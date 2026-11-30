import { chooseBotAction, expectedActor, seededRng, type Seat } from '@l400/engine';
import type { ClientAction } from '@l400/shared';
import { MemoryMatchRepository } from '../src/db/repository';
import { ManualClock } from '../src/rooms/clock';
import type { Room, RoomChange, RoomDeps, RoomUser } from '../src/rooms/Room';
import { RoomManager } from '../src/rooms/RoomManager';
import { DEFAULT_TIMING, type Timing } from '../src/rooms/timing';

export const user = (n: number): RoomUser => ({
  id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
  displayName: `Player${n}`,
});

export function setup(timing: Partial<Timing> = {}) {
  const clock = new ManualClock();
  const repo = new MemoryMatchRepository();
  const changes: { room: string; change: RoomChange }[] = [];
  let ids = 0;
  let codes = 0;
  const deps: RoomDeps = {
    clock,
    rng: seededRng(42),
    jitter: () => 0.5,
    timing: { ...DEFAULT_TIMING, ...timing },
    repo,
    newId: () => `10000000-0000-4000-8000-${String(++ids).padStart(12, '0')}`,
    publicWebUrl: 'https://l400.test',
    onChange: (room, change) => changes.push({ room: room.code, change }),
  };
  const manager = new RoomManager(deps, () => `ROOM${String.fromCharCode(65 + (codes++ % 26))}${'ABCDEFGH'[codes % 8]}`);
  return { clock, repo, changes, deps, manager };
}

/** Owner + `humans` extra humans (all ready), remaining seats bots. Not started. */
export function lobbyWith(ctx: ReturnType<typeof setup>, extraHumans: number) {
  const owner = user(1);
  const room = ctx.manager.create(owner);
  const others: RoomUser[] = [];
  for (let i = 0; i < extraHumans; i++) {
    const u = user(i + 2);
    room.join(u);
    room.setReady(u.id, true);
    others.push(u);
  }
  room.fillBots(owner.id);
  return { room, owner, others, humans: [owner, ...others] };
}

/** Make a move for `userId` exactly as a client would (bot brain, own view only). */
export function clientMove(room: Room, userId: string): void {
  const snap = room.gameSnapshotFor(userId);
  if (!snap) throw new Error('no snapshot');
  const action = chooseBotAction(snap.view);
  if (!action) throw new Error('no action');
  room.act(userId, snap.view.seq, toClient(action));
}

export function toClient(action: NonNullable<ReturnType<typeof chooseBotAction>>): ClientAction {
  switch (action.type) {
    case 'deal':
      return { type: 'deal' };
    case 'bid':
      return { type: 'bid', amount: action.amount };
    case 'play':
      return { type: 'play', cardId: action.cardId };
    case 'decideTie':
      return { type: 'decideTie', decision: action.decision };
  }
}

/** The user (if any) who must act now as a connected human with control. */
export function humanToAct(room: Room, humans: RoomUser[]): RoomUser | null {
  const m = room.match;
  if (!m) return null;
  const a = expectedActor(m);
  if (a.kind === 'owner') return humans.find((h) => h.id === room.ownerUserId) ?? null;
  if (a.kind !== 'seat') return null;
  const snap = room.snapshotFor(humans[0]!.id);
  const occ = snap.seats[a.seat as Seat]!.occupant;
  if (occ.kind !== 'human' || !occ.connected || occ.control !== 'human') return null;
  return humans.find((h) => h.id === occ.userId) ?? null;
}

/** Drive the room until the match ends: humans act immediately, bots/timers via the clock. */
export function playToEnd(ctx: ReturnType<typeof setup>, room: Room, humans: RoomUser[], maxSteps = 20_000): void {
  for (let i = 0; i < maxSteps && room.status === 'playing'; i++) {
    if (room.paused) throw new Error('room paused');
    const h = humanToAct(room, humans);
    if (h) {
      const m = room.match!;
      if (m.phase === 'awaitingTieDecision') room.act(h.id, m.seq, { type: 'decideTie', decision: 'decisive' });
      else clientMove(room, h.id);
      continue;
    }
    const before = room.match!.seq;
    ctx.clock.runUntil(() => room.match!.seq !== before || room.status !== 'playing');
  }
}
