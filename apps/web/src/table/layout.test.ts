import { DECK, sortHand } from '@l400/engine';
import { describe, expect, it } from 'vitest';
import { faceSpec, UNO_COLORS } from './cardArt';
import { cameraFor, myHand, pileSlot, posOf, standingFan, trickSlot } from './layout';

describe('card faces (D19 pure UNO style)', () => {
  it('52 distinct faces with the confirmed colours and symbols', () => {
    const keys = new Set(DECK.map((c) => `${faceSpec(c).color}|${faceSpec(c).center}|${faceSpec(c).label}`));
    expect(keys.size).toBe(52);
    const ha = DECK.find((c) => c.cardId === 'HA')!;
    expect(faceSpec(ha)).toMatchObject({ color: UNO_COLORS.red, center: 'text', label: '1' });
    expect(faceSpec(DECK.find((c) => c.cardId === 'SQ')!)).toMatchObject({ color: UNO_COLORS.blue, center: 'draw2' });
    expect(faceSpec(DECK.find((c) => c.cardId === 'DJ')!)).toMatchObject({ color: UNO_COLORS.yellow, center: 'reverse' });
    expect(faceSpec(DECK.find((c) => c.cardId === 'CK')!)).toMatchObject({ color: UNO_COLORS.green, center: 'skip' });
    expect(faceSpec(DECK.find((c) => c.cardId === 'H10')!)).toMatchObject({ label: '0' });
    expect(faceSpec(DECK.find((c) => c.cardId === 'S6')!).underline).toBe(true);
  });
});

describe('table layout (spec §11.2)', () => {
  it('viewer bottom, left-hand player left, partner top', () => {
    expect([0, 1, 2, 3].map((s) => posOf(0, s as 0))).toEqual(['bottom', 'left', 'top', 'right']);
    expect(posOf(2, 0)).toBe('top');
  });

  it('camera adapts from tall phones to wide screens', () => {
    const phone = cameraFor(0.46);
    const desk = cameraFor(16 / 9);
    expect(phone.fov).toBeGreaterThan(desk.fov);
    expect(phone.position[1]).toBeGreaterThan(desk.position[1]);
  });

  it('my hand: one transform per card, left-to-right, selected card lifted, unplayable sunk', () => {
    for (const aspect of [0.46, 1, 16 / 9]) {
      const ids = sortHand(DECK.slice(0, 13).map((c) => c.cardId));
      const plain = myHand(ids, aspect, null);
      expect(plain.size).toBe(13);
      const xs = ids.map((id) => plain.get(id)!.p[0]);
      expect([...xs].sort((a, b) => a - b)).toEqual(xs);
      const lifted = myHand(ids, aspect, ids[3]!);
      expect(lifted.get(ids[3]!)!.p[1]).toBeGreaterThan(plain.get(ids[3]!)!.p[1]);
      const playable = new Set([ids[0]!]);
      const withPlayable = myHand(ids, aspect, null, playable);
      expect(withPlayable.get(ids[0]!)!.p[1]).toBeGreaterThan(withPlayable.get(ids[1]!)!.p[1] - 0.01);
    }
  });

  it('trick slots, fans and piles are distinct per seat position', () => {
    const slots = (['bottom', 'left', 'top', 'right'] as const).map((p) => trickSlot(p, 0, 'HA').p);
    expect(new Set(slots.map((p) => `${p[0].toFixed(2)},${p[2].toFixed(2)}`)).size).toBe(4);
    expect(standingFan('left', 13)).toHaveLength(13);
    expect(pileSlot('top', 3).p[1]).toBeGreaterThan(pileSlot('top', 0).p[1]);
  });
});
