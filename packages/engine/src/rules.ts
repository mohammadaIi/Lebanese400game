/**
 * Pure rule functions (spec §5, §6). No state, no I/O.
 */
import { type CardId, getCard, type Suit, TRUMP_SUIT } from './cards';
import { type Seat, type TeamId, teamSeats } from './seats';

export interface TrickPlay {
  seat: Seat;
  cardId: CardId;
}

export interface MatchConfig {
  /** Points a player needs to win (with a non-negative partner). */
  targetScore: number;
  minBid: number;
  maxBid: number;
  /** Bids totalling less than this trigger a redeal (11, D60). */
  minTotalBids: number;
}

/** Owner-confirmed values. */
export const DEFAULT_CONFIG: Readonly<MatchConfig> = Object.freeze({
  targetScore: 41,
  minBid: 2,
  maxBid: 11,
  // D60 (owner, 2026-12-25): the round is played when the bids total 11 or more (was 13)
  minTotalBids: 11,
});

export const CARDS_PER_PLAYER = 13;
export const TRICKS_PER_ROUND = 13;

export function isValidBid(amount: unknown, config: MatchConfig = DEFAULT_CONFIG): amount is number {
  return typeof amount === 'number' && Number.isInteger(amount) && amount >= config.minBid && amount <= config.maxBid;
}

export function biddingAccepted(bids: readonly number[], config: MatchConfig = DEFAULT_CONFIG): boolean {
  return bids.reduce((a, b) => a + b, 0) >= config.minTotalBids;
}

/** Suit of the first card in the trick, or null if nothing has been led. */
export function ledSuit(plays: readonly TrickPlay[]): Suit | null {
  const first = plays[0];
  return first ? getCard(first.cardId).suit : null;
}

/**
 * Cards a player may play: must follow the led suit if able; otherwise ANY card
 * (no forced trumping). The leader may play any card.
 */
export function legalCards(hand: readonly CardId[], plays: readonly TrickPlay[]): CardId[] {
  const led = ledSuit(plays);
  if (led === null) return [...hand];
  const following = hand.filter((id) => getCard(id).suit === led);
  return following.length > 0 ? following : [...hand];
}

/** Does `challenger` beat `best`, given the led suit? Hearts always trump. */
export function beats(challenger: CardId, best: CardId, led: Suit): boolean {
  const c = getCard(challenger);
  const b = getCard(best);
  const cTrump = c.suit === TRUMP_SUIT;
  const bTrump = b.suit === TRUMP_SUIT;
  if (cTrump !== bTrump) return cTrump;
  if (c.suit === b.suit) return c.rankValue > b.rankValue;
  // Different non-trump suits: only the led suit can win.
  return c.suit === led && b.suit !== led;
}

/** Index into `plays` of the currently winning play. */
export function winningPlayIndex(plays: readonly TrickPlay[]): number {
  const led = ledSuit(plays);
  if (led === null) throw new Error('Empty trick has no winner');
  let best = 0;
  for (let i = 1; i < plays.length; i++) {
    if (beats((plays[i] as TrickPlay).cardId, (plays[best] as TrickPlay).cardId, led)) best = i;
  }
  return best;
}

/** Highest heart wins; otherwise highest card of the led suit. */
export function trickWinner(plays: readonly TrickPlay[]): Seat {
  return (plays[winningPlayIndex(plays)] as TrickPlay).seat;
}

/** +bid if the player made it (extra tricks give nothing), otherwise −bid (full bid). */
export function scoreForBid(bid: number, tricksWon: number): number {
  return tricksWon >= bid ? bid : -bid;
}

/** A player is "broken" (مكسور) when they win fewer tricks than they bid. */
export function isBroken(bid: number, tricksWon: number): boolean {
  return tricksWon < bid;
}

export function teamTotals(perSeat: readonly number[]): [number, number] {
  return [(perSeat[0] ?? 0) + (perSeat[2] ?? 0), (perSeat[1] ?? 0) + (perSeat[3] ?? 0)];
}

/**
 * A team qualifies to win when one player has reached the target AND their
 * partner is not negative (spec §6.4). A high combined score is not enough.
 */
export function teamQualifies(scores: readonly number[], team: TeamId, config: MatchConfig = DEFAULT_CONFIG): boolean {
  const [a, b] = teamSeats(team);
  const sa = scores[a] ?? 0;
  const sb = scores[b] ?? 0;
  return (sa >= config.targetScore && sb >= 0) || (sb >= config.targetScore && sa >= 0);
}
