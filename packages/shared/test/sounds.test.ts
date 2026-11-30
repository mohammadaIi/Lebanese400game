/// <reference types="node" />
import { ALL_CARD_IDS, type Seat, type ViewEvent } from '@l400/engine';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { cardSound, MUSIC, SOUND_FILES, soundCuesForEvents, soundForEvent } from '../src';

const played = (seat: Seat, cardId: string): ViewEvent => ({ type: 'cardPlayed', seat, cardId });

describe('sound cues (D16, D17)', () => {
  it('the Ace of Hearts has its own sound; every other card uses the normal one', () => {
    expect(cardSound('HA')).toBe('aceOfHearts');
    for (const id of ALL_CARD_IDS.filter((c) => c !== 'HA')) expect(cardSound(id)).toBe('cardPlay');
  });

  it('everyone hears the Ace of Hearts — every seat that plays it, every viewer (players + spectators)', () => {
    for (const playedBy of [0, 1, 2, 3] as const) {
      for (const viewer of [0, 1, 2, 3, null] as const) {
        expect(soundForEvent(played(playedBy, 'HA'), viewer)).toBe('aceOfHearts');
      }
    }
  });

  it('the Ace replaces the normal card sound (exactly one cue per card)', () => {
    const cues = soundCuesForEvents([played(1, 'S2'), played(2, 'HA'), played(3, 'H2')], 0);
    expect(cues).toEqual(['cardPlay', 'aceOfHearts', 'cardPlay']);
  });

  it('maps the other game events', () => {
    const trick = { leader: 0 as Seat, plays: [], winner: 0 as Seat };
    expect(soundForEvent({ type: 'bidPlaced', seat: 1, amount: 3 }, 0)).toBe('bid');
    expect(soundForEvent({ type: 'trickCompleted', trickNumber: 1, trick, winner: 0 }, 0)).toBe('trickWon');
    const win = { type: 'matchEnded', result: { outcome: 'win', winningTeam: 1, by: 'threshold' } } as const;
    expect(soundForEvent(win, 1)).toBe('win');
    expect(soundForEvent(win, 0)).toBe('lose');
    expect(soundForEvent(win, null)).toBe('win');
    expect(soundForEvent({ type: 'redeal', bids: [2, 2, 2, 2], total: 8, nextDealer: 1 }, 0)).toBeNull();
  });

  it('every sound file exists in assets/', () => {
    const root = path.resolve(import.meta.dirname, '../../../assets');
    for (const f of [...Object.values(SOUND_FILES), MUSIC.file]) expect(existsSync(path.join(root, f)), f).toBe(true);
    expect((60 / MUSIC.bpm) * 4 * MUSIC.bars).toBeCloseTo(MUSIC.loopDuration, 9);
  });
});
