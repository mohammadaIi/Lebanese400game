/**
 * Game driver: turns server snapshots (view + events) into a sequence of
 * display steps so animations play in order — card flies to the table, the
 * trick is shown, then swept to the winner — and fires each sound at the
 * moment its animation lands (D16: the Ace of Hearts sound plays on landing,
 * for every viewer, whoever played it).
 *
 * The server view is always the truth: every snapshot ends with a `sync` step
 * that snaps the display to it. Framework-free and deterministic (testable).
 */
import type { CardId, MatchResult, MatchView, Phase, RoundResult, Seat, TrickPlay, ViewEvent } from '@l400/engine';
import { DEFAULT_CONFIG } from '@l400/engine';
import { type SoundCue, soundForEvent } from '@l400/shared';
import type { GameSnapshot } from '@l400/shared';

/** Base durations in ms (divided by the current speed). */
export const DUR = { play: 320, trickHold: 650, sweep: 380, deal: 1900, bid: 220, round: 2600, banner: 1500, restartBanner: 3500 } as const;

export interface Banner {
  key: string;
  params?: Record<string, string | number>;
  id: number;
}

export interface DisplayState {
  ready: boolean;
  viewerSeat: Seat | null;
  /** Seat drawn at the bottom (spectators watch from seat 0). */
  perspective: Seat;
  phase: Phase;
  seq: number;
  dealer: Seat;
  turn: Seat | null;
  hands: (CardId[] | null)[];
  handCounts: number[];
  table: TrickPlay[];
  trickWinner: Seat | null;
  sweeping: boolean;
  piles: number[];
  bids: (number | null)[];
  scores: number[];
  history: RoundResult[];
  roundNumber: number;
  decisive: boolean;
  dealing: boolean;
  dealId: number;
  banner: Banner | null;
  roundOverlay: RoundResult | null;
  result: MatchResult | null;
  /** Current animation speed multiplier (tweens use it too). */
  speed: number;
  /** True while queued animations are still playing (input waits for them). */
  busy: boolean;
}

type Step =
  | { kind: 'deal'; event: Extract<ViewEvent, { type: 'dealt' }> }
  | { kind: 'bid'; event: Extract<ViewEvent, { type: 'bidPlaced' }> }
  | { kind: 'play'; event: Extract<ViewEvent, { type: 'cardPlayed' }> }
  | { kind: 'trick'; event: Extract<ViewEvent, { type: 'trickCompleted' }> }
  | { kind: 'round'; event: Extract<ViewEvent, { type: 'roundScored' }> }
  | { kind: 'end'; event: Extract<ViewEvent, { type: 'matchEnded' }> }
  | { kind: 'banner'; key: string; params?: Record<string, string | number> }
  | { kind: 'sync'; view: MatchView };

export interface DriverOptions {
  playSound: (cue: SoundCue) => void;
  schedule?: (fn: () => void, ms: number) => unknown;
  /** Extra speed-up (reduced motion, background tab). */
  boost?: () => number;
}

export function emptyDisplay(): DisplayState {
  return {
    ready: false,
    viewerSeat: null,
    perspective: 0,
    phase: 'dealing',
    seq: 0,
    dealer: 0,
    turn: null,
    hands: [null, null, null, null],
    handCounts: [0, 0, 0, 0],
    table: [],
    trickWinner: null,
    sweeping: false,
    piles: [0, 0, 0, 0],
    bids: [null, null, null, null],
    scores: [0, 0, 0, 0],
    history: [],
    roundNumber: 1,
    decisive: false,
    dealing: false,
    dealId: 0,
    banner: null,
    roundOverlay: null,
    result: null,
    speed: 1,
    busy: false,
  };
}

function stepsFor(e: ViewEvent): Step[] {
  switch (e.type) {
    case 'dealt':
      return [{ kind: 'deal', event: e }];
    case 'bidPlaced':
      return [{ kind: 'bid', event: e }];
    case 'biddingAccepted':
      return [{ kind: 'banner', key: 'game.accepted', params: { total: e.total } }];
    case 'redeal':
      return [{ kind: 'banner', key: 'game.redeal', params: { total: e.total, min: DEFAULT_CONFIG.minTotalBids } }];
    case 'cardPlayed':
      return [{ kind: 'play', event: e }];
    case 'trickCompleted':
      return [{ kind: 'trick', event: e }];
    case 'roundScored':
      return [{ kind: 'round', event: e }];
    case 'decisiveRoundStarting':
      return [{ kind: 'banner', key: 'game.decisive' }];
    case 'matchEnded':
      return [{ kind: 'end', event: e }];
    default:
      return [];
  }
}

export class GameDriver {
  state: DisplayState = emptyDisplay();
  private queue: Step[] = [];
  private running = false;
  private bannerId = 0;
  /** The match being shown — a different one means the owner restarted it (D28). */
  private matchId: string | null = null;
  /** Bumped whenever the display starts over; animation callbacks from before are then ignored. */
  private generation = 0;
  private listeners = new Set<() => void>();
  private readonly schedule: (fn: () => void, ms: number) => unknown;

  constructor(private readonly opts: DriverOptions) {
    this.schedule = opts.schedule ?? ((fn, ms) => setTimeout(fn, ms));
  }

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  getState = (): DisplayState => this.state;

  /** True when every queued animation has finished (UI may accept input). */
  get idle(): boolean {
    return !this.running && this.queue.length === 0;
  }

  reset(): void {
    this.generation++;
    this.queue = [];
    this.running = false;
    this.matchId = null;
    this.set(emptyDisplay());
  }

  push(snap: GameSnapshot): void {
    if (this.matchId !== null && snap.matchId !== this.matchId) this.startOver(snap.restartedBy);
    this.matchId = snap.matchId;
    if (this.state.ready) for (const e of snap.events) this.queue.push(...stepsFor(e));
    this.queue.push({ kind: 'sync', view: snap.view });
    this.pump();
  }

  // -------------------------------------------------------------------------

  private set(next: DisplayState): void {
    this.state = next;
    for (const l of this.listeners) l();
  }

  private patch(p: Partial<DisplayState>): void {
    this.set({ ...this.state, ...p });
  }

  private later(ms: number, fn: () => void): void {
    const generation = this.generation;
    this.schedule(() => {
      if (generation === this.generation) fn();
    }, Math.max(0, ms / this.state.speed));
  }

  /**
   * D28 — the owner restarted the match: drop whatever was still animating from
   * the old one, start from an empty table and tell everyone who restarted it.
   */
  private startOver(by: string | null): void {
    this.generation++;
    this.queue = [];
    this.running = false;
    const banner: Banner | null = by ? { key: 'game.restarted', params: { name: by }, id: ++this.bannerId } : null;
    this.set({ ...emptyDisplay(), banner });
    if (banner) this.later(DUR.restartBanner, () => this.state.banner?.id === banner.id && this.patch({ banner: null }));
  }

  private pump(): void {
    if (this.running) return;
    const step = this.queue.shift();
    if (!step) {
      if (this.state.busy) this.patch({ busy: false });
      return;
    }
    this.running = true;
    const backlog = this.queue.length;
    const speed = (this.opts.boost?.() ?? 1) * (backlog > 12 ? 6 : backlog > 6 ? 3 : backlog > 3 ? 1.6 : 1);
    const animated = step.kind !== 'sync';
    if (speed !== this.state.speed || (animated && !this.state.busy)) this.patch({ speed, busy: this.state.busy || animated });
    this.run(step, () => {
      this.running = false;
      this.pump();
    });
  }

  private viewerSeat(): Seat | null {
    return this.state.viewerSeat;
  }

  private run(step: Step, done: () => void): void {
    const s = this.state;
    switch (step.kind) {
      case 'sync':
        this.sync(step.view);
        return done();

      case 'deal': {
        const e = step.event;
        this.opts.playSound('deal');
        this.patch({
          dealing: true,
          dealId: s.dealId + 1,
          dealer: e.dealer,
          hands: e.hands.map((h) => (h ? [...h] : null)),
          handCounts: [13, 13, 13, 13],
          table: [],
          piles: [0, 0, 0, 0],
          bids: [null, null, null, null],
          trickWinner: null,
          roundNumber: e.round,
          decisive: e.decisive,
        });
        return this.later(DUR.deal, () => {
          this.patch({ dealing: false });
          done();
        });
      }

      case 'bid': {
        const bids = [...s.bids];
        bids[step.event.seat] = step.event.amount;
        this.patch({ bids });
        this.opts.playSound('bid');
        return this.later(DUR.bid, done);
      }

      case 'play': {
        const { seat, cardId } = step.event;
        const hands = s.hands.map((h, i) => (h && i === seat ? h.filter((c) => c !== cardId) : h));
        const handCounts = s.handCounts.map((n, i) => (i === seat ? Math.max(0, n - 1) : n));
        this.patch({ hands, handCounts, table: [...s.table.filter((p) => p.cardId !== cardId), { seat, cardId }] });
        // The sound plays when the card lands on the table (Ace of Hearts → its own sound).
        return this.later(DUR.play, () => {
          const cue = soundForEvent(step.event, this.viewerSeat());
          if (cue) this.opts.playSound(cue);
          done();
        });
      }

      case 'trick': {
        const winner = step.event.winner;
        this.patch({ trickWinner: winner });
        return this.later(DUR.trickHold, () => {
          this.patch({ sweeping: true });
          this.opts.playSound('trickWon');
          this.later(DUR.sweep, () => {
            const piles = this.state.piles.map((n, i) => (i === winner ? n + 1 : n));
            this.patch({ table: [], piles, trickWinner: null, sweeping: false });
            done();
          });
        });
      }

      case 'round': {
        const r = step.event.result;
        this.opts.playSound('roundEnd');
        this.patch({ roundOverlay: r, scores: [...r.scoresAfter] });
        return this.later(DUR.round, () => {
          this.patch({ roundOverlay: null });
          done();
        });
      }

      case 'end': {
        const cue = soundForEvent(step.event, this.viewerSeat());
        if (cue) this.opts.playSound(cue);
        this.patch({ result: step.event.result });
        return done();
      }

      case 'banner': {
        const banner: Banner = { key: step.key, params: step.params, id: ++this.bannerId };
        this.patch({ banner });
        this.later(DUR.banner, () => {
          if (this.state.banner?.id === banner.id) this.patch({ banner: null });
        });
        return this.later(Math.min(DUR.banner, 600), done);
      }
    }
  }

  private sync(view: MatchView): void {
    const r = view.round;
    const viewerSeat = view.viewer.kind === 'player' ? view.viewer.seat : null;
    const prev = this.state;
    const myTurnNow = viewerSeat !== null && isActing(view, viewerSeat);
    const myTurnBefore = prev.ready && prev.viewerSeat !== null && prev.turn === prev.viewerSeat && prev.phase === view.phase && prev.seq === view.seq;
    this.set({
      ...prev,
      ready: true,
      viewerSeat,
      perspective: viewerSeat ?? 0,
      phase: view.phase,
      seq: view.seq,
      dealer: r.dealer,
      turn: view.phase === 'dealing' ? r.dealer : r.turn,
      hands: r.hands.map((h) => (h ? [...h] : null)),
      handCounts: [...r.handCounts],
      table: r.currentTrick ? r.currentTrick.plays.map((p) => ({ ...p })) : [],
      trickWinner: null,
      sweeping: false,
      piles: [...r.tricksWon],
      bids: [...r.bids],
      scores: [...view.scores],
      history: view.history,
      roundNumber: r.number,
      decisive: r.decisive,
      dealing: false,
      result: view.result,
    });
    if (myTurnNow && !myTurnBefore) this.opts.playSound('yourTurn');
  }
}

function isActing(view: MatchView, seat: Seat): boolean {
  if (view.phase === 'dealing') return view.round.dealer === seat;
  if (view.phase === 'bidding' || view.phase === 'playing') return view.round.turn === seat;
  return false;
}
