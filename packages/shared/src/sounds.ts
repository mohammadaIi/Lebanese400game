/**
 * Sound cues shared by web and mobile clients (D16, D17).
 * Clients play the cue for each game event at the moment its animation lands.
 */
import { type CardId, type Seat, teamOf, type ViewEvent } from '@l400/engine';

export type SoundCue =
  | 'cardPlay'
  | 'aceOfHearts'
  | 'deal'
  | 'bid'
  | 'trickWon'
  | 'roundEnd'
  | 'win'
  | 'lose'
  | 'yourTurn'
  | 'tick'
  | 'click';

/** D16 — the Ace of Hearts (قص كبة, red "1") has its own sound. */
export const ACE_OF_HEARTS: CardId = 'HA';

/** Asset paths, relative to the shared `assets/` folder. */
export const SOUND_FILES: Readonly<Record<SoundCue, string>> = {
  cardPlay: 'sounds/card.mp3',
  aceOfHearts: 'sounds/ace-of-hearts.mp3',
  deal: 'sounds/deal.mp3',
  bid: 'sounds/bid.mp3',
  trickWon: 'sounds/trick.mp3',
  roundEnd: 'sounds/round.mp3',
  win: 'sounds/win.mp3',
  lose: 'sounds/lose.mp3',
  yourTurn: 'sounds/turn.mp3',
  tick: 'sounds/tick.mp3',
  click: 'sounds/click.mp3',
};

/**
 * Background music (original, generated in code). The file holds one bar of
 * margin around the loop, so looping [loopStart, loopStart + loopDuration] is
 * seamless even if a decoder shifts the audio by a few milliseconds.
 */
export const MUSIC = {
  file: 'music/lounge-loop.mp3',
  bpm: 100,
  bars: 16,
  loopStart: 0.5,
  loopDuration: 38.4,
} as const;

/** The sound of a card hitting the table — any seat (bots included), every viewer. */
export function cardSound(cardId: CardId): SoundCue {
  return cardId === ACE_OF_HEARTS ? 'aceOfHearts' : 'cardPlay';
}

/** Sound for one game event, or null. `viewerSeat` is null for spectators. */
export function soundForEvent(event: ViewEvent, viewerSeat: Seat | null): SoundCue | null {
  switch (event.type) {
    case 'dealt':
      return 'deal';
    case 'bidPlaced':
      return 'bid';
    case 'cardPlayed':
      return cardSound(event.cardId);
    case 'trickCompleted':
      return 'trickWon';
    case 'roundScored':
      return 'roundEnd';
    case 'matchEnded': {
      const r = event.result;
      if (r.outcome === 'tie') return 'roundEnd';
      if (viewerSeat === null) return 'win';
      return teamOf(viewerSeat) === r.winningTeam ? 'win' : 'lose';
    }
    default:
      return null;
  }
}

/** Cues for a batch of events, in order (for tests and simple clients). */
export function soundCuesForEvents(events: readonly ViewEvent[], viewerSeat: Seat | null): SoundCue[] {
  return events.map((e) => soundForEvent(e, viewerSeat)).filter((c): c is SoundCue => c !== null);
}
