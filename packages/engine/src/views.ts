/**
 * Redaction layer (spec §8.2, §10).
 *
 * Every client — human player, bot, or spectator — receives ONLY a MatchView.
 * - A player sees their own hand; other hands are null (only counts are shown).
 * - A spectator sees all four hands (intentional, owner-confirmed).
 * Bids are public as soon as they are made (owner-confirmed).
 * Played cards and completed tricks are public (everyone saw them hit the table).
 */
import type { CardId } from './cards';
import { deepClone } from './clone';
import {
  type GameEvent,
  legalCardsFor,
  type MatchResult,
  type MatchState,
  type Phase,
  type RoundResult,
  type Trick,
} from './match';
import { DEFAULT_CONFIG, type MatchConfig, teamTotals } from './rules';
import type { Seat } from './seats';

export type Viewer = { kind: 'player'; seat: Seat } | { kind: 'spectator' };

export interface RoundView {
  number: number;
  attempt: number;
  decisive: boolean;
  dealer: Seat;
  /** null = hidden from this viewer. */
  hands: (CardId[] | null)[];
  handCounts: number[];
  bids: (number | null)[];
  tricksWon: number[];
  currentTrick: Trick | null;
  completedTricks: Trick[];
  turn: Seat | null;
}

export interface MatchView {
  viewer: Viewer;
  config: MatchConfig;
  phase: Phase;
  seq: number;
  scores: number[];
  teamScores: [number, number];
  round: RoundView;
  history: RoundResult[];
  decisiveRoundsPlayed: number;
  result: MatchResult | null;
  /** Cards the viewing player may play right now (empty otherwise). */
  legalCards: CardId[];
}

function canSee(viewer: Viewer, seat: Seat): boolean {
  return viewer.kind === 'spectator' || viewer.seat === seat;
}

export function viewFor(state: MatchState, viewer: Viewer): MatchView {
  const r = state.round;
  return deepClone({
    viewer,
    config: { ...DEFAULT_CONFIG, ...state.config },
    phase: state.phase,
    seq: state.seq,
    scores: state.scores,
    teamScores: teamTotals(state.scores),
    round: {
      number: r.number,
      attempt: r.attempt,
      decisive: r.decisive,
      dealer: r.dealer,
      hands: r.hands.map((h, i) => (canSee(viewer, i as Seat) ? h : null)),
      handCounts: r.hands.map((h) => h.length),
      bids: r.bids,
      tricksWon: r.tricksWon,
      currentTrick: r.currentTrick,
      completedTricks: r.completedTricks,
      turn: r.turn,
    },
    history: state.history,
    decisiveRoundsPlayed: state.decisiveRoundsPlayed,
    result: state.result,
    legalCards: viewer.kind === 'player' ? legalCardsFor(state, viewer.seat) : [],
  });
}

export const playerView = (state: MatchState, seat: Seat): MatchView => viewFor(state, { kind: 'player', seat });
export const spectatorView = (state: MatchState): MatchView => viewFor(state, { kind: 'spectator' });

/** Event as a given viewer may receive it ('dealt' carries hidden hands). */
export type ViewEvent =
  | Exclude<GameEvent, { type: 'dealt' }>
  | (Omit<Extract<GameEvent, { type: 'dealt' }>, 'hands'> & { hands: (CardId[] | null)[] });

export function eventForViewer(event: GameEvent, viewer: Viewer): ViewEvent {
  if (event.type !== 'dealt') return deepClone(event);
  return {
    ...deepClone(event),
    hands: event.hands.map((h, i) => (canSee(viewer, i as Seat) ? [...h] : null)),
  };
}
