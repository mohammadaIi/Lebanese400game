import { chooseBotAction, getCard, type Seat } from '@l400/engine';
import type { Ack, ClientAction, GameSnapshot, RoomSnapshot } from '@l400/shared';
import { io, type Socket } from 'socket.io-client';
import { createServer, type GameServer } from '../src/app';
import { loadConfig } from '../src/config';
import { MemoryMatchRepository } from '../src/db/repository';
import type { RealtimeOptions } from '../src/realtime/socket';
import type { Timing } from '../src/rooms/timing';

/** Fast timings so full matches finish in seconds. */
export const FAST: Partial<Timing> = {
  bidMs: 3_000,
  playMs: 3_000,
  dealMs: 2_000,
  tieDecisionMs: 1_000,
  trickPauseMs: 0,
  roundPauseMs: 0,
  redealPauseMs: 0,
  botDelayMinMs: 0,
  botDelayMaxMs: 2,
  ownerGraceMs: 300,
  abandonAfterMs: 5_000,
  spectatorRequestMs: 3_000,
  spectatorDelayMs: 400,
};

export async function startServer(timing: Partial<Timing> = FAST, realtime?: RealtimeOptions) {
  const config = loadConfig({ NODE_ENV: 'test', PORT: '0', HOST: '127.0.0.1', LOG_LEVEL: 'silent', PUBLIC_WEB_URL: 'https://l400.test' });
  const repo = new MemoryMatchRepository();
  // Scripted clients act far faster than humans; production keeps the default limit (burst 20, 10/s).
  const rt = realtime ?? { rateLimit: { capacity: 10_000, perSecond: 10_000 } };
  const server: GameServer = await createServer({ config, repo, timing, logger: false, realtime: rt });
  const port = await server.listen();
  return { server, repo, url: `http://127.0.0.1:${port}` };
}

const CARD_RE = /"([HSDC](?:10|[2-9JQKA]))"/g;

export class TestClient {
  socket!: Socket;
  token!: string;
  user!: { id: string; displayName: string };
  room: RoomSnapshot | null = null;
  game: GameSnapshot | null = null;
  readonly log: { event: string; payload: unknown }[] = [];
  /** Card-visibility violations seen by this client (must stay empty for players). */
  readonly leaks: string[] = [];
  /** Rejected auto-play actions (should stay empty in normal play). */
  readonly actionErrors: string[] = [];
  autoPlay = false;
  private actedSeq = -1;
  private waiters: (() => void)[] = [];

  constructor(
    readonly url: string,
    readonly name: string,
  ) {}

  static async create(url: string, name: string): Promise<TestClient> {
    const c = new TestClient(url, name);
    const res = await fetch(`${url}/auth/guest`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ displayName: name }),
    });
    const body = (await res.json()) as { token: string; user: { id: string; displayName: string } };
    c.token = body.token;
    c.user = body.user;
    await c.connect();
    return c;
  }

  /** `auth` adds to the handshake, e.g. `{ onScreen: false }` (D53). */
  async connect(token = this.token, auth: Record<string, unknown> = {}): Promise<void> {
    this.socket = io(this.url, { auth: { token, ...auth }, transports: ['websocket'], forceNew: true, reconnection: false });
    this.socket.onAny((event: string, payload: unknown) => this.onEvent(event, payload));
    await new Promise<void>((resolve, reject) => {
      this.socket.once('connect', () => resolve());
      this.socket.once('connect_error', (e) => reject(e));
    });
  }

  disconnect(): void {
    this.socket.disconnect();
  }

  async emit<T = unknown>(event: string, payload: unknown = {}): Promise<Ack<T>> {
    return (await this.socket.timeout(5_000).emitWithAck(event, payload)) as Ack<T>;
  }

  async ok<T = unknown>(event: string, payload: unknown = {}): Promise<T> {
    const r = await this.emit<T>(event, payload);
    if (!r.ok) throw new Error(`${this.name} ${event} failed: ${r.error.code} ${r.error.message}`);
    return r.data;
  }

  get seat(): Seat | null {
    return this.room?.you.seat ?? null;
  }

  waitFor(pred: () => boolean, timeoutMs = 10_000, what = 'condition'): Promise<void> {
    if (pred()) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.waiters = this.waiters.filter((w) => w !== check);
        reject(new Error(`${this.name}: timed out waiting for ${what}`));
      }, timeoutMs);
      const check = () => {
        if (pred()) {
          clearTimeout(timer);
          this.waiters = this.waiters.filter((w) => w !== check);
          resolve();
        }
      };
      this.waiters.push(check);
    });
  }

  private onEvent(event: string, payload: unknown): void {
    this.log.push({ event, payload });
    if (event === 'room:state') {
      this.room = payload as RoomSnapshot;
      if (JSON.stringify(payload).match(CARD_RE)) this.leaks.push('room:state contains card ids');
    }
    if (event === 'game:state') {
      this.game = payload as GameSnapshot;
      this.checkLeaks(this.game);
      if (this.autoPlay) this.maybeAct();
    }
    for (const w of [...this.waiters]) w();
  }

  /** A player may only ever see: their own hand + cards already played on the table. */
  private checkLeaks(g: GameSnapshot): void {
    if (g.view.viewer.kind !== 'player') return;
    const me = g.view.viewer.seat;
    const allowed = new Set<string>(g.view.round.hands[me] ?? []);
    const tricks = [...g.view.round.completedTricks, ...(g.view.round.currentTrick ? [g.view.round.currentTrick] : [])];
    for (const t of tricks) for (const p of t.plays) allowed.add(p.cardId);
    for (const e of g.events) {
      if (e.type === 'cardPlayed') allowed.add(e.cardId);
      if (e.type === 'trickCompleted') for (const p of e.trick.plays) allowed.add(p.cardId);
      if (e.type === 'dealt') for (const c of e.hands[me] ?? []) allowed.add(c);
    }
    g.view.round.hands.forEach((h, i) => {
      if (i !== me && h !== null) this.leaks.push(`seat ${i} hand visible`);
    });
    for (const m of JSON.stringify(g).matchAll(CARD_RE)) {
      const id = m[1] as string;
      getCard(id);
      if (!allowed.has(id)) this.leaks.push(`saw hidden card ${id}`);
    }
  }

  /** Act like a player: when it's my turn, decide from MY view only. */
  maybeAct(): void {
    const g = this.game;
    if (!g || g.view.viewer.kind !== 'player') return;
    if (g.view.seq <= this.actedSeq) return;
    let action: ClientAction | null = null;
    if (g.view.phase === 'awaitingTieDecision') {
      if (this.room?.you.isOwner) action = { type: 'decideTie', decision: 'decisive' };
    } else {
      const a = chooseBotAction(g.view);
      if (a?.type === 'deal') action = { type: 'deal' };
      else if (a?.type === 'bid') action = { type: 'bid', amount: a.amount };
      else if (a?.type === 'play') action = { type: 'play', cardId: a.cardId };
    }
    if (!action) return;
    this.actedSeq = g.view.seq;
    this.emit('game:action', { seq: g.view.seq, action })
      .then((r) => {
        if (!r.ok) this.actionErrors.push(`${r.error.code} at seq ${g.view.seq}`);
      })
      .catch((err: unknown) => {
        // The socket may be closed while a reply is pending (test teardown); anything else is recorded.
        if (this.socket.connected) this.actionErrors.push(`no reply at seq ${g.view.seq}: ${String(err)}`);
      });
  }
}

export async function closeAll(clients: TestClient[]): Promise<void> {
  for (const c of clients) c.socket?.disconnect();
}
