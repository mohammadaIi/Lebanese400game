/**
 * D26 — video stickers with sound. Shared by server (validation, bots) and clients.
 * Files live in the repo-level assets/ folder (made by tools/stickers/make-stickers.sh).
 * The video plays muted; its sound plays through the game's audio engine.
 */
export const STICKER_IDS = ['s1', 's2', 's3', 's4', 's5'] as const;
export type StickerId = (typeof STICKER_IDS)[number];

/** Which bot moments a sticker suits (owner can retag any sticker here). */
export type StickerMood = 'celebrate' | 'tease' | 'any';

export interface Sticker {
  id: StickerId;
  video: string;
  audio: string;
  poster: string;
  width: number;
  height: number;
  durationMs: number;
  mood: StickerMood;
}

// the sound is not `${id}.mp3`: Android files the phone app's sounds and videos by name without the extension
const files = (id: StickerId) => ({ video: `stickers/${id}.mp4`, audio: `stickers/${id}-sound.mp3`, poster: `stickers/${id}.jpg` });

export const STICKERS: readonly Sticker[] = [
  { id: 's1', ...files('s1'), width: 320, height: 316, durationMs: 2267, mood: 'tease' }, // shouting, then laughing
  { id: 's2', ...files('s2'), width: 136, height: 320, durationMs: 2467, mood: 'celebrate' }, // barbecue throw, laughing
  { id: 's3', ...files('s3'), width: 320, height: 126, durationMs: 3167, mood: 'tease' }, // series scene, men laughing
  { id: 's4', ...files('s4'), width: 272, height: 230, durationMs: 2633, mood: 'any' }, // toy flip phone
  { id: 's5', ...files('s5'), width: 240, height: 282, durationMs: 3633, mood: 'any' }, // bird on a bare tree
];

/** One sticker every 3 seconds per player (server-enforced). */
export const STICKER_COOLDOWN_MS = 3_000;

export function getSticker(id: string): Sticker | undefined {
  return STICKERS.find((s) => s.id === id);
}
