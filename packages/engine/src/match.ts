/**
 * Authoritative Lebanese 400 match state machine (spec §5–§7, §18).
 *
 * Pure: `applyAction(state, action, rng)` validates the action and returns a NEW
 * state plus the events it produced. It never mutates its input. The server
 * owns the state; clients only ever receive redacted views (see views.ts).
 *
 * Phases:
 *   dealing             → waiting for the dealer to deal (visual gesture; engine shuffles)
 *   bidding             → each player bids once, in turn, starting left of the dealer
 *                         total < 11 (minTotalBids, D60) → redeal by the next dealer (left)
 *   playing             → 13 tricks; follow suit; hearts trump
 *   awaitingTieDecision → both teams qualified: room owner picks decisive round or tie
 *   matchEnd            → final
 */
import { deepClone } from './clone';
import { ALL_CARD_IDS, type CardId, getCard } from './cards';
import { type Rng, shuffle } from './rng';
import {
  biddingAccepted,
  CARDS_PER_PLAYER,
  DEFAULT_CONFIG,
  isBroken,
  isValidBid,
  legalCards,
  type MatchConfig,
  scoreForBid,
  teamQualifies,
  teamTotals,
  TRICKS_PER_ROUND,
  type TrickPlay,
  trickWinner,
} from './rules';
import { isSeat, nextSeat, type Seat, type TeamId } from './seats';

export type Phase = 'dealing' | 'bidding' | 'playing' | 'awaitingTieDecision' | 'matchEnd';

export interface Trick {
  leader: Seat;
  plays: TrickPlay[];
  winner: Seat | null;
}

export interface Round {
  /** 1-based round number. A redeal keeps the same number. */
  number: number;
  /** 1 + number of redeals so far in this round. */
  attempt: number;
  decisive: boolean;
  dealer: Seat;
  /** Per seat. Empty until dealt. SERVER-ONLY — never send raw to clients. */
  hands: CardId[][];
  bids: (number | null)[];
  tricksWon: number[];
  currentTrick: Trick | null;
  completedTricks: Trick[];
  /** Seat expected to act (deal / bid / play), or null. */
  turn: Seat | null;
}

export interface RoundResult {
  number: number;
  decisive: boolean;
  dealer: Seat;
  bids: number[];
  tricksWon: number[];
  roundScores: number[];
  broken: boolean[];
  teamRoundScores: [number, number];
  scoresAfter: number[];
}

export type MatchResult =
  | { outcome: 'win'; winningTeam: TeamId; by: 'threshold' | 'decisive' }
  | { outcome: 'tie' };

export interface MatchState {
  config: MatchConfig;
  phase: Phase;
  /** Increments on every accepted action. Clients echo it to prevent replays. */
  seq: number;
  /** Individual cumulative scores, per seat. */
  scores: number[];
  round: Round;
  history: RoundResult[];
  decisiveRoundsPlayed: number;
  result: MatchResult | null;
}

export type TieDecision = 'decisive' | 'tie';

export type Action =
  | { type: 'deal'; seat: Seat }
  | { type: 'bid'; seat: Seat; amount: number }
  | { type: 'play'; seat: Seat; cardId: CardId }
  /** Authorisation (room owner only) is enforced by the server, not the engine. */
  | { type: 'decideTie'; decision: TieDecision };

export type GameEvent =
  | { type: 'dealt'; round: number; attempt: number; decisive: boolean; dealer: Seat; hands: CardId[][] }
  | { type: 'bidPlaced'; seat: Seat; amount: number }
  | { type: 'biddingAccepted'; bids: number[]; total: number; leader: Seat }
  | { type: 'redeal'; bids: number[]; total: number; nextDealer: Seat }
  | { type: 'cardPlayed'; seat: Seat; cardId: CardId }
  | { type: 'trickCompleted'; trickNumber: number; trick: Trick; winner: Seat }
  | { type: 'roundScored'; result: RoundResult }
  | { type: 'nextRound'; round: number; dealer: Seat }
  | { type: 'tieDecisionRequired' }
  | { type: 'decisiveRoundStarting'; round: number; dealer: Seat; reason: 'ownerChoice' | 'decisiveTie' }
  | { type: 'matchEnded'; result: MatchResult };

export type ErrorCode =
  | 'WRONG_PHASE'
  | 'NOT_YOUR_TURN'
  | 'NOT_DEALER'
  | 'INVALID_SEAT'
  | 'INVALID_BID'
  | 'UNKNOWN_CARD'
  | 'CARD_NOT_IN_HAND'
  | 'MUST_FOLLOW_SUIT'
  | 'INVALID_DECISION'
  | 'RNG_REQUIRED'
  | 'INVALID_ACTION';

export interface GameError {
  code: ErrorCode;
  message: string;
}

export type ApplyResult =
  | { ok: true; state: MatchState; events: GameEvent[] }
  | { ok: false; error: GameError };

export interface CreateMatchOptions {
  /** The room owner's seat — first dealer of the match (spec §5.1). */
  firstDealer: Seat;
  config?: Partial<MatchConfig>;
}

function emptyRound(number: number, attempt: number, dealer: Seat, decisive: boolean): Round {
  return {
    number,
    attempt,
    decisive,
    dealer,
    hands: [[], [], [], []],
    bids: [null, null, null, null],
    tricksWon: [0, 0, 0, 0],
    currentTrick: null,
    completedTricks: [],
    turn: dealer,
  };
}

export function createMatch(opts: CreateMatchOptions): MatchState {
  if (!isSeat(opts.firstDealer)) throw new Error('firstDealer must be a seat 0..3');
  return {
    config: { ...DEFAULT_CONFIG, ...opts.config },
    phase: 'dealing',
    seq: 0,
    scores: [0, 0, 0, 0],
    round: emptyRound(1, 1, opts.firstDealer, false),
    history: [],
    decisiveRoundsPlayed: 0,
    result: null,
  };
}

const fail = (code: ErrorCode, message: string): ApplyResult => ({ ok: false, error: { code, message } });

export type ExpectedActor =
  | { kind: 'seat'; seat: Seat; action: 'deal' | 'bid' | 'play' }
  | { kind: 'owner'; action: 'decideTie' }
  | { kind: 'none' };

/** Who must act next. Used by the server to run turn timers and bots. */
export function expectedActor(state: MatchState): ExpectedActor {
  const r = state.round;
  switch (state.phase) {
    case 'dealing':
      return { kind: 'seat', seat: r.dealer, action: 'deal' };
    case 'bidding':
      return r.turn === null ? { kind: 'none' } : { kind: 'seat', seat: r.turn, action: 'bid' };
    case 'playing':
      return r.turn === null ? { kind: 'none' } : { kind: 'seat', seat: r.turn, action: 'play' };
    case 'awaitingTieDecision':
      return { kind: 'owner', action: 'decideTie' };
    default:
      return { kind: 'none' };
  }
}

/** The cards `seat` may legally play right now (empty if it is not their turn to play). */
export function legalCardsFor(state: MatchState, seat: Seat): CardId[] {
  if (state.phase !== 'playing' || state.round.turn !== seat) return [];
  return legalCards(state.round.hands[seat] ?? [], state.round.currentTrick?.plays ?? []);
}

export function applyAction(state: MatchState, action: Action, rng?: Rng): ApplyResult {
  if (!action || typeof action !== 'object') return fail('INVALID_ACTION', 'Action must be an object');
  const s: MatchState = deepClone(state);
  const events: GameEvent[] = [];
  let err: ApplyResult | null = null;

  switch (action.type) {
    case 'deal':
      err = doDeal(s, action.seat, rng, events);
      break;
    case 'bid':
      err = doBid(s, action.seat, action.amount, events);
      break;
    case 'play':
      err = doPlay(s, action.seat, action.cardId, events);
      break;
    case 'decideTie':
      err = doDecideTie(s, action.decision, events);
      break;
    default:
      return fail('INVALID_ACTION', `Unknown action type`);
  }
  if (err) return err;
  s.seq += 1;
  return { ok: true, state: s, events };
}

function doDeal(s: MatchState, seat: Seat, rng: Rng | undefined, events: GameEvent[]): ApplyResult | null {
  if (s.phase !== 'dealing') return fail('WRONG_PHASE', 'Not time to deal');
  if (!isSeat(seat)) return fail('INVALID_SEAT', 'Invalid seat');
  if (seat !== s.round.dealer) return fail('NOT_DEALER', 'Only the dealer can deal');
  if (!rng) return fail('RNG_REQUIRED', 'Dealing requires a random source');

  const deck = shuffle(ALL_CARD_IDS, rng);
  const hands: CardId[][] = [[], [], [], []];
  // One card at a time, starting with the player on the dealer's left.
  let to = nextSeat(s.round.dealer);
  for (const id of deck) {
    (hands[to] as CardId[]).push(id);
    to = nextSeat(to);
  }
  s.round.hands = hands;
  s.round.turn = nextSeat(s.round.dealer);
  s.phase = 'bidding';
  events.push({
    type: 'dealt',
    round: s.round.number,
    attempt: s.round.attempt,
    decisive: s.round.decisive,
    dealer: s.round.dealer,
    hands: hands.map((h) => [...h]),
  });
  return null;
}

function doBid(s: MatchState, seat: Seat, amount: number, events: GameEvent[]): ApplyResult | null {
  if (s.phase !== 'bidding') return fail('WRONG_PHASE', 'Not time to bid');
  if (!isSeat(seat)) return fail('INVALID_SEAT', 'Invalid seat');
  if (seat !== s.round.turn) return fail('NOT_YOUR_TURN', 'Not your turn to bid');
  if (!isValidBid(amount, s.config)) {
    return fail('INVALID_BID', `Bid must be a whole number from ${s.config.minBid} to ${s.config.maxBid}`);
  }
  const r = s.round;
  r.bids[seat] = amount;
  events.push({ type: 'bidPlaced', seat, amount });

  if (r.bids.some((b) => b === null)) {
    r.turn = nextSeat(seat);
    return null;
  }

  const bids = r.bids as number[];
  const total = bids.reduce((a, b) => a + b, 0);
  if (!biddingAccepted(bids, s.config)) {
    // Owner-confirmed: redeal is performed by the next dealer (to the left).
    const nextDealer = nextSeat(r.dealer);
    events.push({ type: 'redeal', bids: [...bids], total, nextDealer });
    s.round = emptyRound(r.number, r.attempt + 1, nextDealer, r.decisive);
    s.phase = 'dealing';
    return null;
  }

  const leader = nextSeat(r.dealer);
  r.turn = leader;
  s.phase = 'playing';
  events.push({ type: 'biddingAccepted', bids: [...bids], total, leader });
  return null;
}

function doPlay(s: MatchState, seat: Seat, cardId: CardId, events: GameEvent[]): ApplyResult | null {
  if (s.phase !== 'playing') return fail('WRONG_PHASE', 'Not time to play');
  if (!isSeat(seat)) return fail('INVALID_SEAT', 'Invalid seat');
  if (seat !== s.round.turn) return fail('NOT_YOUR_TURN', 'Not your turn');
  const r = s.round;
  const hand = r.hands[seat] as CardId[];
  try {
    getCard(cardId);
  } catch {
    return fail('UNKNOWN_CARD', 'Unknown card');
  }
  const idx = hand.indexOf(cardId);
  if (idx < 0) return fail('CARD_NOT_IN_HAND', 'You do not hold that card');
  const plays = r.currentTrick?.plays ?? [];
  if (!legalCards(hand, plays).includes(cardId)) return fail('MUST_FOLLOW_SUIT', 'You must follow the led suit');

  hand.splice(idx, 1);
  if (!r.currentTrick) r.currentTrick = { leader: seat, plays: [], winner: null };
  r.currentTrick.plays.push({ seat, cardId });
  events.push({ type: 'cardPlayed', seat, cardId });

  if (r.currentTrick.plays.length < 4) {
    r.turn = nextSeat(seat);
    return null;
  }

  const trick = r.currentTrick;
  const winner = trickWinner(trick.plays);
  trick.winner = winner;
  r.tricksWon[winner] = (r.tricksWon[winner] ?? 0) + 1;
  r.completedTricks.push(trick);
  r.currentTrick = null;
  events.push({ type: 'trickCompleted', trickNumber: r.completedTricks.length, trick: deepClone(trick), winner });

  if (r.completedTricks.length < TRICKS_PER_ROUND) {
    r.turn = winner; // trick winner leads next
    return null;
  }
  r.turn = null;
  finishRound(s, events);
  return null;
}

function finishRound(s: MatchState, events: GameEvent[]): void {
  const r = s.round;
  const bids = r.bids as number[];
  const roundScores = bids.map((b, i) => scoreForBid(b, r.tricksWon[i] ?? 0));
  s.scores = s.scores.map((sc, i) => sc + (roundScores[i] ?? 0));
  const result: RoundResult = {
    number: r.number,
    decisive: r.decisive,
    dealer: r.dealer,
    bids: [...bids],
    tricksWon: [...r.tricksWon],
    roundScores,
    broken: bids.map((b, i) => isBroken(b, r.tricksWon[i] ?? 0)),
    teamRoundScores: teamTotals(roundScores),
    scoresAfter: [...s.scores],
  };
  s.history.push(result);
  events.push({ type: 'roundScored', result });

  const nextDealer = nextSeat(r.dealer);

  if (r.decisive) {
    s.decisiveRoundsPlayed += 1;
    const [a, b] = result.teamRoundScores;
    if (a !== b) {
      endMatch(s, { outcome: 'win', winningTeam: a > b ? 0 : 1, by: 'decisive' }, events);
      return;
    }
    // Owner-confirmed: a tied decisive round is followed by another decisive round.
    startRound(s, nextDealer, true);
    events.push({ type: 'decisiveRoundStarting', round: s.round.number, dealer: nextDealer, reason: 'decisiveTie' });
    return;
  }

  // Victory is only checked here, after the full round (spec §6.6).
  const q0 = teamQualifies(s.scores, 0, s.config);
  const q1 = teamQualifies(s.scores, 1, s.config);
  if (q0 && q1) {
    s.phase = 'awaitingTieDecision';
    events.push({ type: 'tieDecisionRequired' });
    return;
  }
  if (q0 || q1) {
    endMatch(s, { outcome: 'win', winningTeam: q0 ? 0 : 1, by: 'threshold' }, events);
    return;
  }
  startRound(s, nextDealer, false);
  events.push({ type: 'nextRound', round: s.round.number, dealer: nextDealer });
}

function startRound(s: MatchState, dealer: Seat, decisive: boolean): void {
  s.round = emptyRound(s.round.number + 1, 1, dealer, decisive);
  s.phase = 'dealing';
}

function endMatch(s: MatchState, result: MatchResult, events: GameEvent[]): void {
  s.result = result;
  s.phase = 'matchEnd';
  events.push({ type: 'matchEnded', result });
}

function doDecideTie(s: MatchState, decision: TieDecision, events: GameEvent[]): ApplyResult | null {
  if (s.phase !== 'awaitingTieDecision') return fail('WRONG_PHASE', 'No tie decision pending');
  if (decision === 'tie') {
    endMatch(s, { outcome: 'tie' }, events);
    return null;
  }
  if (decision === 'decisive') {
    const dealer = nextSeat(s.round.dealer);
    startRound(s, dealer, true);
    events.push({ type: 'decisiveRoundStarting', round: s.round.number, dealer, reason: 'ownerChoice' });
    return null;
  }
  return fail('INVALID_DECISION', 'Decision must be "decisive" or "tie"');
}

/** Sanity check used by tests and the server in debug mode. Returns problems found. */
export function checkInvariants(s: MatchState): string[] {
  const problems: string[] = [];
  const r = s.round;
  if (s.phase === 'bidding' || s.phase === 'playing') {
    const inHands = r.hands.flat();
    const inTrick = r.currentTrick?.plays.map((p) => p.cardId) ?? [];
    const done = r.completedTricks.flatMap((t) => t.plays.map((p) => p.cardId));
    const all = [...inHands, ...inTrick, ...done];
    if (all.length !== 52) problems.push(`card count ${all.length} != 52`);
    if (new Set(all).size !== all.length) problems.push('duplicate card in play');
    const sizes = r.hands.map((h) => h.length);
    if (s.phase === 'bidding' && sizes.some((n) => n !== CARDS_PER_PLAYER)) problems.push(`hand sizes ${sizes}`);
    const wonTotal = r.tricksWon.reduce((a, b) => a + b, 0);
    if (wonTotal !== r.completedTricks.length) problems.push('tricksWon does not match completed tricks');
  }
  const expectedScores = [0, 1, 2, 3].map((i) => s.history.reduce((acc, h) => acc + (h.roundScores[i] ?? 0), 0));
  if (expectedScores.some((v, i) => v !== s.scores[i])) problems.push('scores do not match history');
  return problems;
}
