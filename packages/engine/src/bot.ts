/**
 * Strategic bot — one strong, human-like level (owner-confirmed).
 *
 * FAIR PLAY BY CONSTRUCTION: the bot receives only its own MatchView (the same
 * redacted data a human sees). It never touches MatchState, so it cannot see
 * hidden hands. It reasons from: its hand, public bids, cards played, known voids
 * (a player who did not follow suit is void in that suit), trick counts and scores.
 *
 * Bidding: hand-strength estimate (honours, trump length, ruffing potential),
 * adjusted for position (last bidder can push the total to the minimum) and score situation.
 *
 * Play: for each legal card, estimate the expected value of the trick outcome
 * (who is likely to win it, and how much each player still needs it) minus the
 * future value of the card spent. Probabilities come from unknown cards and
 * known voids.
 */
import { type Card, type CardId, DECK, getCard, type Suit, TRUMP_SUIT } from './cards';
import type { Action } from './match';
import { ledSuit, type TrickPlay, TRICKS_PER_ROUND, winningPlayIndex } from './rules';
import { isOpponent, nextSeat, partnerOf, type Seat, SEATS, teamOf } from './seats';
import type { MatchView } from './views';

const SIDE_SUITS: readonly Suit[] = ['spades', 'diamonds', 'clubs'];

/** Decide the bot's next action, or null if it has nothing to do. */
export function chooseBotAction(view: MatchView): Action | null {
  if (view.viewer.kind !== 'player') return null;
  const me = view.viewer.seat;
  const r = view.round;
  switch (view.phase) {
    case 'dealing':
      return r.dealer === me ? { type: 'deal', seat: me } : null;
    case 'bidding':
      return r.turn === me ? { type: 'bid', seat: me, amount: chooseBid(view, me) } : null;
    case 'playing':
      return r.turn === me ? { type: 'play', seat: me, cardId: chooseCard(view, me) } : null;
    default:
      return null;
  }
}

// ---------------------------------------------------------------------------
// Bidding
// ---------------------------------------------------------------------------

/** Expected tricks for a 13-card hand with hearts as permanent trump. */
export function estimateTricks(hand: readonly Card[]): number {
  const bySuit = (s: Suit) => hand.filter((c) => c.suit === s);
  let est = 0;

  for (const suit of SIDE_SUITS) {
    const cs = bySuit(suit);
    const n = cs.length;
    if (n === 0) continue;
    const has = (rank: string) => cs.some((c) => c.rank === rank);
    const A = has('A');
    const K = has('K');
    const Q = has('Q');
    if (A) est += n <= 4 ? 0.95 : n <= 6 ? 0.8 : 0.6;
    if (K) {
      if (A) est += n >= 2 && n <= 5 ? 0.8 : n > 5 ? 0.45 : 0;
      else est += n >= 2 && n <= 5 ? 0.5 : n > 5 ? 0.25 : 0.12;
    }
    if (Q) {
      if (A && K && n >= 3 && n <= 5) est += 0.55;
      else if ((A || K) && n >= 3 && n <= 5) est += 0.3;
      else if (n >= 3 && n <= 4) est += 0.12;
    }
  }

  const hearts = bySuit(TRUMP_SUIT);
  const h = hearts.length;
  const hr = (rank: string) => hearts.some((c) => c.rank === rank);
  if (hr('A')) est += 1;
  if (hr('K')) est += h >= 2 ? 0.9 : 0.55;
  if (hr('Q')) est += h >= 3 ? 0.75 : h === 2 ? 0.4 : 0.15;
  if (hr('J')) est += h >= 4 ? 0.55 : h === 3 ? 0.3 : 0.1;
  const honours = ['A', 'K', 'Q', 'J'].filter(hr).length;
  const small = h - honours;
  const shortness = SIDE_SUITS.reduce((acc, s) => {
    const n = bySuit(s).length;
    return acc + (n === 0 ? 2.2 : n === 1 ? 1.1 : n === 2 ? 0.4 : 0);
  }, 0);
  est += Math.min(small, shortness) * 0.65;
  if (h >= 5) est += (h - 4) * 0.45;
  return est;
}

/** Calibration of the raw estimate against simulated bot play (see test/calibration). */
const BID_SCALE = 1.13;
const BID_OFFSET = 0.14;
let BID_AGGRESSION = 0.3;
let LAST_BIDDER_STRETCH = 1.5;

/** Tuning hook for simulations only. */
export function _setBidTuning(aggression: number, lastStretch: number): void {
  BID_AGGRESSION = aggression;
  LAST_BIDDER_STRETCH = lastStretch;
}

export function chooseBid(view: MatchView, me: Seat): number {
  const { minBid, maxBid, minTotalBids, targetScore } = view.config;
  const hand = (view.round.hands[me] ?? []).map(getCard);
  const est = estimateTricks(hand) * BID_SCALE + BID_OFFSET;
  const clamp = (n: number) => Math.max(minBid, Math.min(maxBid, n));

  const myScore = view.scores[me] ?? 0;
  const partner = partnerOf(me);
  const partnerScore = view.scores[partner] ?? 0;

  // Base: bid the expected tricks. Totals must reach the minimum (11, D60), so the
  // table as a whole has to bid near expectation or the hand is redealt.
  let bid = clamp(Math.round(est + BID_AGGRESSION));

  // If our partner is close to winning and I'm negative, I must not go further negative:
  // play safe.
  if (partnerScore >= targetScore - 8 && myScore < 0) bid = clamp(Math.floor(est - 0.2));

  // If making this bid would win the match (partner non-negative), stretch a little.
  const needToWin = targetScore - myScore;
  if (partnerScore >= 0 && needToWin >= minBid && needToWin <= maxBid && needToWin > bid && needToWin <= est + 0.6) {
    bid = needToWin;
  }

  // Last to bid: bids are public. If the total would fall short of the minimum the hand is
  // redealt — push the total up only when the hand can support it.
  const others = view.round.bids.filter((b, i) => i !== me && b !== null) as number[];
  if (others.length === 3) {
    const sumOthers = others.reduce((a, b) => a + b, 0);
    const required = minTotalBids - sumOthers;
    if (sumOthers + bid < minTotalBids && required <= maxBid && required <= est + LAST_BIDDER_STRETCH) bid = clamp(required);
  }
  return bid;
}

// ---------------------------------------------------------------------------
// Card play
// ---------------------------------------------------------------------------

interface Knowledge {
  me: Seat;
  hand: Card[];
  /** Cards held by other players (not mine, not yet played). */
  unknown: Card[];
  voids: Set<Suit>[];
  handCounts: number[];
}

function buildKnowledge(view: MatchView, me: Seat): Knowledge {
  const r = view.round;
  const hand = (r.hands[me] ?? []).map(getCard);
  const seen = new Set<CardId>(hand.map((c) => c.cardId));
  const voids: Set<Suit>[] = [new Set(), new Set(), new Set(), new Set()];
  const tricks = [...r.completedTricks, ...(r.currentTrick ? [r.currentTrick] : [])];
  for (const t of tricks) {
    const led = ledSuit(t.plays);
    for (const p of t.plays) {
      seen.add(p.cardId);
      if (led && getCard(p.cardId).suit !== led) voids[p.seat]?.add(led);
    }
  }
  return { me, hand, unknown: DECK.filter((c) => !seen.has(c.cardId)), voids, handCounts: [...r.handCounts] };
}

/** P(seat t holds at least one of `cards`), given hand sizes and known voids. */
function pHoldsAny(k: Knowledge, t: Seat, cards: readonly Card[]): number {
  if ((k.handCounts[t] ?? 0) === 0) return 0;
  let pNone = 1;
  for (const c of cards) {
    if (k.voids[t]?.has(c.suit)) continue;
    let total = 0;
    for (const o of SEATS) {
      if (o === k.me || k.voids[o]?.has(c.suit)) continue;
      total += k.handCounts[o] ?? 0;
    }
    if (total > 0) pNone *= 1 - (k.handCounts[t] ?? 0) / total;
  }
  return 1 - pNone;
}

function pVoid(k: Knowledge, t: Seat, suit: Suit): number {
  if (k.voids[t]?.has(suit)) return 1;
  const cards = k.unknown.filter((c) => c.suit === suit);
  if (cards.length === 0) return 1;
  return 1 - pHoldsAny(k, t, cards);
}

/** P(seat t, playing later in this trick, can beat `best`). */
function pBeats(k: Knowledge, t: Seat, best: Card, led: Suit): number {
  const higherHearts = k.unknown.filter((c) => c.suit === TRUMP_SUIT && c.rankValue > (best.suit === TRUMP_SUIT ? best.rankValue : 0));
  if (led === TRUMP_SUIT) return pHoldsAny(k, t, higherHearts);
  if (best.suit === TRUMP_SUIT) return pVoid(k, t, led) * pHoldsAny(k, t, higherHearts);
  const higherLed = k.unknown.filter((c) => c.suit === led && c.rankValue > best.rankValue);
  const pHigher = pHoldsAny(k, t, higherLed);
  const pRuff = pVoid(k, t, led) * pHoldsAny(k, t, higherHearts);
  return 1 - (1 - pHigher) * (1 - pRuff);
}

/** How valuable is it (to my team) that seat `s` wins the current trick? */
function seatUtility(view: MatchView, me: Seat, s: Seat): number {
  const r = view.round;
  const bid = r.bids[s] ?? 0;
  const need = bid - (r.tricksWon[s] ?? 0);
  const tricksLeft = TRICKS_PER_ROUND - r.completedTricks.length;
  const live = need > 0 && need <= tricksLeft;
  const imp = importance(view, s);
  if (s === me) return live ? 1.0 * imp : 0.25;
  if (s === partnerOf(me)) return live ? 0.85 * imp : 0.2;
  return live ? -1.0 * imp : -0.2;
}

/** Score-situation weighting: bids that decide the match matter more. */
function importance(view: MatchView, s: Seat): number {
  const target = view.config.targetScore;
  const bid = view.round.bids[s] ?? 0;
  const sc = view.scores[s] ?? 0;
  const p = partnerOf(s);
  let imp = 1;
  if (sc + bid >= target) imp += 0.5;
  if ((view.scores[p] ?? 0) + (view.round.bids[p] ?? 0) >= target && sc + bid >= 0 && sc - bid < 0) imp += 0.4;
  return imp;
}

/** Rough probability that keeping card `c` wins a trick later. */
function futureValue(k: Knowledge, c: Card): number {
  const higher = k.unknown.filter((u) => u.suit === c.suit && u.rankValue > c.rankValue).length;
  const tiny = c.rankValue * 0.002;
  if (c.suit === TRUMP_SUIT) {
    if (higher === 0) return 1.0 + tiny;
    return Math.max(0.25, 0.85 - 0.2 * higher) + tiny;
  }
  const mine = k.hand.filter((h) => h.suit === c.suit).length;
  let v: number;
  if (higher === 0) {
    const remaining = k.unknown.filter((u) => u.suit === c.suit).length;
    v = remaining >= 3 ? 0.8 : remaining >= 1 ? 0.6 : 0.5;
  } else if (higher === 1) v = mine >= 2 ? 0.4 : 0.2;
  else if (higher === 2) v = mine >= 3 ? 0.2 : 0.08;
  else v = 0.03;
  // Emptying a short side suit creates a void for ruffing later.
  const holdsTrump = k.hand.some((h) => h.suit === TRUMP_SUIT);
  if (mine === 1 && holdsTrump) v -= 0.05;
  return v + tiny;
}

export function chooseCard(view: MatchView, me: Seat): CardId {
  const legal = view.legalCards;
  if (legal.length === 0) throw new Error('Bot asked to play with no legal cards');
  if (legal.length === 1) return legal[0] as CardId;

  const k = buildKnowledge(view, me);
  const r = view.round;
  const plays: TrickPlay[] = r.currentTrick?.plays ?? [];
  const partner = partnerOf(me);
  const later: Seat[] = [];
  for (let s: Seat = nextSeat(me), i = plays.length + 1; i < 4; i++, s = nextSeat(s)) later.push(s);
  const laterOpps = later.filter((s) => isOpponent(s, me));
  const U = (s: Seat) => seatUtility(view, me, s);
  const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

  const myNeed = (r.bids[me] ?? 0) - (r.tricksWon[me] ?? 0);
  const lambda = myNeed > 0 ? 0.35 : 0.15;

  let bestId = legal[0] as CardId;
  let bestScore = -Infinity;
  for (const id of legal) {
    const c = getCard(id);
    const newPlays = [...plays, { seat: me, cardId: id }];
    const led = ledSuit(newPlays) as Suit;
    const w = newPlays[winningPlayIndex(newPlays)] as TrickPlay;
    const winCard = getCard(w.cardId);

    let ev: number;
    if (later.length === 0) {
      ev = U(w.seat);
    } else if (teamOf(w.seat) === teamOf(me)) {
      const pLose = 1 - laterOpps.reduce<number>((acc, t) => acc * (1 - pBeats(k, t, winCard, led)), 1);
      let uFail = avg(laterOpps.map(U));
      // Leading: if opponents overtake, partner may still rescue by ruffing.
      if (plays.length === 0 && c.suit !== TRUMP_SUIT) {
        const pRescue = pVoid(k, partner, c.suit) * pHoldsAny(k, partner, k.unknown.filter((u) => u.suit === TRUMP_SUIT));
        uFail = pRescue * U(partner) + (1 - pRescue) * uFail;
      }
      ev = (1 - pLose) * U(w.seat) + pLose * uFail;
    } else if (later.includes(partner)) {
      const pP = U(partner) > U(w.seat) ? pBeats(k, partner, winCard, led) : 0;
      ev = pP * U(partner) + (1 - pP) * U(w.seat);
    } else {
      ev = U(w.seat);
    }

    const score = ev - lambda * futureValue(k, c);
    if (score > bestScore) {
      bestScore = score;
      bestId = id;
    }
  }
  return bestId;
}
