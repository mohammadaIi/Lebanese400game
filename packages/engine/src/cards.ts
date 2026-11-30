/**
 * Lebanese 400 card system.
 *
 * The deck LOOKS like UNO cards but behaves exactly like a traditional
 * 52-card deck. Card identity (suit + rank) is separate from appearance
 * (UNO colour + symbol). Gameplay only ever uses suit + rank.
 *
 * Mappings below are owner-confirmed (spec §4) — do not change without approval.
 */

export const SUITS = ['hearts', 'spades', 'diamonds', 'clubs'] as const;
export type Suit = (typeof SUITS)[number];

/** Hearts (كبة / UNO red) are permanently trump. */
export const TRUMP_SUIT: Suit = 'hearts';

/** Ranks in ascending strength: 2 < 3 < … < 10 < J < Q < K < A. */
export const RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'] as const;
export type Rank = (typeof RANKS)[number];

export type UnoColor = 'red' | 'blue' | 'yellow' | 'green';
export type UnoSymbol =
  | '0' | '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9'
  | 'draw2' | 'reverse' | 'skip';

export type Localized = { en: string; ar: string };

/** Card id = suit letter + rank, e.g. "HA" (Ace of hearts), "S10", "DQ". */
export type CardId = string;

export interface Card {
  cardId: CardId;
  /** Traditional identity — the only thing the rules engine looks at. */
  suit: Suit;
  rank: Rank;
  /** 2..14 (A = 14). Higher beats lower within a suit. */
  rankValue: number;
  /** Visual identity. */
  unoColor: UnoColor;
  unoSymbol: UnoSymbol;
  /** Short label printed on the card face (e.g. "1", "0", "+2"). */
  unoLabel: string;
  displayName: Localized;
}

/** Red = كبة, Blue = بستوني, Yellow = ديناري, Green = سباتي. */
export const SUIT_TO_UNO_COLOR: Readonly<Record<Suit, UnoColor>> = {
  hearts: 'red',
  spades: 'blue',
  diamonds: 'yellow',
  clubs: 'green',
};

export const UNO_COLOR_TO_SUIT: Readonly<Record<UnoColor, Suit>> = {
  red: 'hearts',
  blue: 'spades',
  yellow: 'diamonds',
  green: 'clubs',
};

/** 1 = Ace, 0 = 10, +2 = Queen, Reverse = Jack, Stop = King. No UNO effects apply. */
export const RANK_TO_UNO_SYMBOL: Readonly<Record<Rank, UnoSymbol>> = {
  A: '1',
  '2': '2',
  '3': '3',
  '4': '4',
  '5': '5',
  '6': '6',
  '7': '7',
  '8': '8',
  '9': '9',
  '10': '0',
  Q: 'draw2',
  J: 'reverse',
  K: 'skip',
};

const UNO_SYMBOL_LABEL: Readonly<Record<UnoSymbol, string>> = {
  '0': '0', '1': '1', '2': '2', '3': '3', '4': '4', '5': '5', '6': '6', '7': '7', '8': '8', '9': '9',
  draw2: '+2',
  reverse: '⇄',
  skip: '⊘',
};

export const SUIT_NAMES: Readonly<Record<Suit, Localized>> = {
  hearts: { en: 'Hearts', ar: 'كبة' },
  spades: { en: 'Spades', ar: 'بستوني' },
  diamonds: { en: 'Diamonds', ar: 'ديناري' },
  clubs: { en: 'Clubs', ar: 'سباتي' },
};

export const RANK_NAMES: Readonly<Record<Rank, Localized>> = {
  A: { en: 'Ace', ar: 'قص' },
  K: { en: 'King', ar: 'ري' },
  Q: { en: 'Queen', ar: 'بنت' },
  J: { en: 'Jack', ar: 'شب' },
  '10': { en: '10', ar: '10' },
  '9': { en: '9', ar: '9' },
  '8': { en: '8', ar: '8' },
  '7': { en: '7', ar: '7' },
  '6': { en: '6', ar: '6' },
  '5': { en: '5', ar: '5' },
  '4': { en: '4', ar: '4' },
  '3': { en: '3', ar: '3' },
  '2': { en: '2', ar: '2' },
};

const SUIT_LETTER: Readonly<Record<Suit, string>> = { hearts: 'H', spades: 'S', diamonds: 'D', clubs: 'C' };

export function cardIdOf(suit: Suit, rank: Rank): CardId {
  return `${SUIT_LETTER[suit]}${rank}`;
}

function buildCard(suit: Suit, rank: Rank): Card {
  const unoSymbol = RANK_TO_UNO_SYMBOL[rank];
  return {
    cardId: cardIdOf(suit, rank),
    suit,
    rank,
    rankValue: RANKS.indexOf(rank) + 2,
    unoColor: SUIT_TO_UNO_COLOR[suit],
    unoSymbol,
    unoLabel: UNO_SYMBOL_LABEL[unoSymbol],
    displayName: {
      en: `${RANK_NAMES[rank].en} of ${SUIT_NAMES[suit].en}`,
      ar: `${RANK_NAMES[rank].ar} ${SUIT_NAMES[suit].ar}`,
    },
  };
}

/** The full 52-card deck in canonical (unshuffled) order. Frozen. */
export const DECK: readonly Card[] = Object.freeze(
  SUITS.flatMap((suit) => RANKS.map((rank) => Object.freeze(buildCard(suit, rank)))),
);

const CARD_BY_ID: ReadonlyMap<CardId, Card> = new Map(DECK.map((c) => [c.cardId, c]));

export const ALL_CARD_IDS: readonly CardId[] = Object.freeze(DECK.map((c) => c.cardId));

export function isCardId(id: unknown): id is CardId {
  return typeof id === 'string' && CARD_BY_ID.has(id);
}

export function getCard(id: CardId): Card {
  const card = CARD_BY_ID.get(id);
  if (!card) throw new Error(`Unknown card id: ${id}`);
  return card;
}

export function suitOf(id: CardId): Suit {
  return getCard(id).suit;
}

export function rankValueOf(id: CardId): number {
  return getCard(id).rankValue;
}

/** Sort helper for displaying a hand: by suit (hearts first), then rank descending. */
export function sortHand(ids: readonly CardId[]): CardId[] {
  return [...ids].sort((a, b) => {
    const ca = getCard(a);
    const cb = getCard(b);
    const s = SUITS.indexOf(ca.suit) - SUITS.indexOf(cb.suit);
    return s !== 0 ? s : cb.rankValue - ca.rankValue;
  });
}
