import { describe, expect, it } from 'vitest';
import { ALL_CARD_IDS, DECK, getCard, RANKS, SUITS, SUIT_TO_UNO_COLOR, UNO_COLOR_TO_SUIT, nextSeat } from '../src';
import { dealtMatch } from './helpers';

describe('deck (spec §4, §20.1)', () => {
  it('has exactly 52 unique cards, 13 per suit', () => {
    expect(DECK).toHaveLength(52);
    expect(new Set(ALL_CARD_IDS).size).toBe(52);
    for (const s of SUITS) expect(DECK.filter((c) => c.suit === s)).toHaveLength(13);
  });

  it('maps UNO colours to traditional suits exactly as confirmed', () => {
    expect(SUIT_TO_UNO_COLOR).toEqual({ hearts: 'red', spades: 'blue', diamonds: 'yellow', clubs: 'green' });
    expect(UNO_COLOR_TO_SUIT).toEqual({ red: 'hearts', blue: 'spades', yellow: 'diamonds', green: 'clubs' });
    expect(getCard('HA').displayName.ar).toBe('قص كبة');
    expect(getCard('S2').displayName.ar).toContain('بستوني');
    expect(getCard('D9').displayName.ar).toContain('ديناري');
    expect(getCard('C10').displayName.ar).toContain('سباتي');
  });

  it('maps UNO symbols to ranks exactly as confirmed', () => {
    const symbolOf = (rank: string) => getCard(`H${rank}`).unoSymbol;
    expect(symbolOf('A')).toBe('1');
    expect(symbolOf('10')).toBe('0');
    expect(symbolOf('Q')).toBe('draw2');
    expect(symbolOf('J')).toBe('reverse');
    expect(symbolOf('K')).toBe('skip');
    for (const n of ['2', '3', '4', '5', '6', '7', '8', '9']) expect(symbolOf(n)).toBe(n);
    expect(getCard('HQ').unoLabel).toBe('+2');
    expect(getCard('HK').displayName.ar).toBe('ري كبة');
    expect(getCard('HQ').displayName.ar).toBe('بنت كبة');
    expect(getCard('HJ').displayName.ar).toBe('شب كبة');
  });

  it('contains no wild / colour-change / duplicate UNO cards', () => {
    const symbols = DECK.map((c) => `${c.unoColor}:${c.unoSymbol}`);
    expect(new Set(symbols).size).toBe(52);
    expect(DECK.some((c) => !['red', 'blue', 'yellow', 'green'].includes(c.unoColor))).toBe(false);
  });

  it('ranks A > K > Q > J > 10 > … > 2', () => {
    const order = ['A', 'K', 'Q', 'J', '10', '9', '8', '7', '6', '5', '4', '3', '2'];
    const values = order.map((r) => getCard(`S${r}`).rankValue);
    for (let i = 1; i < values.length; i++) expect(values[i - 1]).toBeGreaterThan(values[i] as number);
    expect(RANKS).toHaveLength(13);
  });

  it('deals 13 cards to each player, all 52 cards, none left over', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const s = dealtMatch(0, seed);
      expect(s.round.hands.map((h) => h.length)).toEqual([13, 13, 13, 13]);
      expect(new Set(s.round.hands.flat()).size).toBe(52);
    }
  });

  it('shuffles: different seeds give different deals', () => {
    const a = dealtMatch(0, 1).round.hands;
    const b = dealtMatch(0, 2).round.hands;
    expect(a).not.toEqual(b);
  });

  it('first dealer is the room owner; bidding starts on the dealer’s left', () => {
    for (const owner of [0, 1, 2, 3] as const) {
      const s = dealtMatch(owner);
      expect(s.round.dealer).toBe(owner);
      expect(s.round.turn).toBe(nextSeat(owner));
    }
  });
});
