import { describe, expect, it } from 'vitest';
import { parseC2S, RoomCodeSchema, DisplayNameSchema } from '../src';

describe('protocol validation', () => {
  it('accepts valid room codes (case-insensitive) and rejects look-alikes', () => {
    expect(RoomCodeSchema.parse('k7qx2m')).toBe('K7QX2M');
    for (const bad of ['K7QX2', 'K7QX2MM', 'O00000', 'I11111', 'L23456', '!@#$%^']) {
      expect(RoomCodeSchema.safeParse(bad).success, bad).toBe(false);
    }
  });

  it('game actions never accept a seat field (server assigns it)', () => {
    expect(parseC2S('game:action', { seq: 3, action: { type: 'bid', amount: 4 } }).ok).toBe(true);
    expect(parseC2S('game:action', { seq: 3, action: { type: 'bid', amount: 4, seat: 2 } }).ok).toBe(false);
    expect(parseC2S('game:action', { seq: -1, action: { type: 'deal' } }).ok).toBe(false);
    expect(parseC2S('game:action', { seq: 1, action: { type: 'play', cardId: 'HA' } }).ok).toBe(true);
    expect(parseC2S('game:action', { seq: 1, action: { type: 'cheat' } }).ok).toBe(false);
    // D28 — restart carries nothing the server could trust: who asks comes from the login
    expect(parseC2S('game:restart', {}).ok).toBe(true);
    expect(parseC2S('game:restart', { userId: 'x' }).ok).toBe(false);
    expect(parseC2S('game:action', { seq: 1, action: { type: 'decideTie', decision: 'maybe' } }).ok).toBe(false);
  });

  it('rejects unknown fields and bad seats', () => {
    expect(parseC2S('room:addBot', { seat: 4 }).ok).toBe(false);
    expect(parseC2S('room:addBot', { seat: 1.5 }).ok).toBe(false);
    expect(parseC2S('room:addBot', { seat: 3 }).ok).toBe(true);
    expect(parseC2S('room:start', { force: true }).ok).toBe(false);
    expect(parseC2S('room:start', undefined).ok).toBe(true);
  });

  it('validates display names (Arabic allowed, no control characters)', () => {
    expect(DisplayNameSchema.parse('  محمد  ')).toBe('محمد');
    expect(DisplayNameSchema.safeParse('a').success).toBe(false);
    expect(DisplayNameSchema.safeParse('bad\u0000name').success).toBe(false);
    expect(DisplayNameSchema.safeParse('x'.repeat(21)).success).toBe(false);
  });
});
