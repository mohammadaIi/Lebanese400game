/**
 * Headless match runner for tests, bot tuning and server-side bot turns.
 * Each seat is driven by a policy that only receives that seat's MatchView.
 */
import { type Action, applyAction, checkInvariants, createMatch, type GameEvent, type MatchState, type TieDecision } from './match';
import type { Rng } from './rng';
import type { Seat } from './seats';
import { type MatchView, playerView } from './views';

export type Policy = (view: MatchView) => Action | null;

export interface SimOptions {
  policies: [Policy, Policy, Policy, Policy];
  rng: Rng;
  firstDealer?: Seat;
  /** What the room owner chooses when both teams qualify. Default: decisive round. */
  tieDecision?: TieDecision;
  /** Safety cap on actions. */
  maxActions?: number;
  /** Run checkInvariants after every action (slower). */
  checkEveryAction?: boolean;
  onEvent?: (e: GameEvent, state: MatchState) => void;
}

export interface SimResult {
  state: MatchState;
  actions: number;
  redeals: number;
}

export function simulateMatch(opts: SimOptions): SimResult {
  let state = createMatch({ firstDealer: opts.firstDealer ?? 0 });
  const max = opts.maxActions ?? 200_000;
  let actions = 0;
  let redeals = 0;
  while (state.phase !== 'matchEnd') {
    if (actions++ > max) throw new Error('simulateMatch exceeded maxActions');
    let action: Action | null = null;
    if (state.phase === 'awaitingTieDecision') {
      action = { type: 'decideTie', decision: opts.tieDecision ?? 'decisive' };
    } else {
      const actor = state.round.turn;
      if (actor === null) throw new Error(`No actor in phase ${state.phase}`);
      action = opts.policies[actor](playerView(state, actor));
      if (!action) throw new Error(`Policy for seat ${actor} returned no action in phase ${state.phase}`);
    }
    const res = applyAction(state, action, opts.rng);
    if (!res.ok) throw new Error(`Illegal action ${JSON.stringify(action)}: ${res.error.code} ${res.error.message}`);
    state = res.state;
    for (const e of res.events) {
      if (e.type === 'redeal') redeals++;
      opts.onEvent?.(e, state);
    }
    if (opts.checkEveryAction) {
      const problems = checkInvariants(state);
      if (problems.length) throw new Error(`Invariant violation: ${problems.join('; ')}`);
    }
  }
  return { state, actions, redeals };
}
