import {
  deepClone,
  type Action,
  applyAction,
  type CardId,
  cardIdOf,
  createMatch,
  getCard,
  legalCardsFor,
  type MatchState,
  type MatchView,
  type Policy,
  RANKS,
  type Rng,
  type Seat,
  seededRng,
  seatsFrom,
  nextSeat,
  type Suit,
  winningPlayIndex,
  type TrickPlay,
} from '../src';

export function apply(state: MatchState, action: Action, rng: Rng = seededRng(1)) {
  const r = applyAction(state, action, rng);
  if (!r.ok) throw new Error(`${r.error.code}: ${r.error.message} (${JSON.stringify(action)})`);
  return r;
}

export function dealtMatch(firstDealer: Seat = 0, seed = 1): MatchState {
  return apply(createMatch({ firstDealer }), { type: 'deal', seat: firstDealer }, seededRng(seed)).state;
}

/** Replace the dealt hands (test-only) — state must be in the bidding phase. */
export function withHands(state: MatchState, hands: CardId[][]): MatchState {
  const s = deepClone(state);
  if (s.phase !== 'bidding') throw new Error('withHands requires bidding phase');
  s.round.hands = hands.map((h) => [...h]);
  return s;
}

/** Apply bids given per seat, in the correct turn order. */
export function bidAll(state: MatchState, bidsBySeat: number[]): MatchState {
  let s = state;
  for (const seat of seatsFrom(nextSeat(s.round.dealer))) {
    s = apply(s, { type: 'bid', seat, amount: bidsBySeat[seat] as number }).state;
  }
  return s;
}

/** Everyone plays their first legal card until the round ends. */
export function playOutFirstLegal(state: MatchState): MatchState {
  let s = state;
  while (s.phase === 'playing') {
    const seat = s.round.turn as Seat;
    s = apply(s, { type: 'play', seat, cardId: legalCardsFor(s, seat)[0] as CardId }).state;
  }
  return s;
}

export const suitCards = (suit: Suit, ranks: readonly string[] = RANKS): CardId[] =>
  ranks.map((r) => cardIdOf(suit, r as (typeof RANKS)[number]));

/** Seat `trumpSeat` holds all 13 hearts; the other seats each hold one full side suit. */
export function allHeartsHands(trumpSeat: Seat): CardId[][] {
  const others: Suit[] = ['spades', 'diamonds', 'clubs'];
  return [0, 1, 2, 3].map((s) => (s === trumpSeat ? suitCards('hearts') : suitCards(others.shift() as Suit)));
}

// ---------------------------------------------------------------------------
// Baseline policies used to prove the strategic bot is not random.
// ---------------------------------------------------------------------------

export function randomPolicy(rng: Rng): Policy {
  return (view: MatchView) => {
    if (view.viewer.kind !== 'player') return null;
    const me = view.viewer.seat;
    if (view.phase === 'dealing') return { type: 'deal', seat: me };
    if (view.phase === 'bidding') return { type: 'bid', seat: me, amount: 2 + rng.int(3) };
    const legal = view.legalCards;
    return { type: 'play', seat: me, cardId: legal[rng.int(legal.length)] as CardId };
  };
}

/** Naive human: bids honours, plays its highest card if it would win the trick now, else lowest. */
export const greedyPolicy: Policy = (view) => {
  if (view.viewer.kind !== 'player') return null;
  const me = view.viewer.seat;
  if (view.phase === 'dealing') return { type: 'deal', seat: me };
  const hand = (view.round.hands[me] ?? []).map(getCard);
  if (view.phase === 'bidding') {
    const honours = hand.filter((c) => c.rank === 'A' || c.rank === 'K' || (c.suit === 'hearts' && c.rankValue >= 11)).length;
    return { type: 'bid', seat: me, amount: Math.max(2, Math.min(11, honours)) };
  }
  const plays: TrickPlay[] = view.round.currentTrick?.plays ?? [];
  const sorted = [...view.legalCards].sort((a, b) => getCard(b).rankValue - getCard(a).rankValue);
  const top = sorted[0] as CardId;
  const wins = plays.length === 0 || (winningPlayIndex([...plays, { seat: me, cardId: top }]) === plays.length);
  return { type: 'play', seat: me, cardId: wins ? top : (sorted[sorted.length - 1] as CardId) };
};
