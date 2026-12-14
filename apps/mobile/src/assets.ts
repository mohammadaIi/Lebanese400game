/**
 * Files bundled into the app: the game's sounds, music and stickers (repo
 * `assets/`, shared with the web) and the baked table pictures (D45). Metro
 * needs each file written out; keys are the paths @l400/shared uses, and a
 * test checks that nothing is missing.
 */
import type { TextureName } from '@l400/client/config';
import type { StickerId } from '@l400/shared';

export const MEDIA: Readonly<Record<string, number>> = {
  'sounds/card.mp3': require('../../../assets/sounds/card.mp3'),
  'sounds/ace-of-hearts.mp3': require('../../../assets/sounds/ace-of-hearts.mp3'),
  'sounds/deal.mp3': require('../../../assets/sounds/deal.mp3'),
  'sounds/bid.mp3': require('../../../assets/sounds/bid.mp3'),
  'sounds/trick.mp3': require('../../../assets/sounds/trick.mp3'),
  'sounds/round.mp3': require('../../../assets/sounds/round.mp3'),
  'sounds/win.mp3': require('../../../assets/sounds/win.mp3'),
  'sounds/lose.mp3': require('../../../assets/sounds/lose.mp3'),
  'sounds/turn.mp3': require('../../../assets/sounds/turn.mp3'),
  'sounds/tick.mp3': require('../../../assets/sounds/tick.mp3'),
  'sounds/click.mp3': require('../../../assets/sounds/click.mp3'),
  'music/lounge-loop.mp3': require('../../../assets/music/lounge-loop.mp3'),
  'stickers/s1.mp4': require('../../../assets/stickers/s1.mp4'),
  'stickers/s1-sound.mp3': require('../../../assets/stickers/s1-sound.mp3'),
  'stickers/s1.jpg': require('../../../assets/stickers/s1.jpg'),
  'stickers/s2.mp4': require('../../../assets/stickers/s2.mp4'),
  'stickers/s2-sound.mp3': require('../../../assets/stickers/s2-sound.mp3'),
  'stickers/s2.jpg': require('../../../assets/stickers/s2.jpg'),
  'stickers/s3.mp4': require('../../../assets/stickers/s3.mp4'),
  'stickers/s3-sound.mp3': require('../../../assets/stickers/s3-sound.mp3'),
  'stickers/s3.jpg': require('../../../assets/stickers/s3.jpg'),
  'stickers/s4.mp4': require('../../../assets/stickers/s4.mp4'),
  'stickers/s4-sound.mp3': require('../../../assets/stickers/s4-sound.mp3'),
  'stickers/s4.jpg': require('../../../assets/stickers/s4.jpg'),
  'stickers/s5.mp4': require('../../../assets/stickers/s5.mp4'),
  'stickers/s5-sound.mp3': require('../../../assets/stickers/s5-sound.mp3'),
  'stickers/s5.jpg': require('../../../assets/stickers/s5.jpg'),
};

/** The table pictures, baked from the web's paint code by `pnpm textures`. */
export const TEXTURES: Readonly<Record<TextureName, number>> = {
  cards: require('../assets/textures/cards.png'),
  wood: require('../assets/textures/wood.jpg'),
  mat: require('../assets/textures/mat.jpg'),
  tiles: require('../assets/textures/tiles.jpg'),
  city: require('../assets/textures/city.jpg'),
};

/** A bundled file by its shared path (e.g. `sounds/card.mp3`). */
export function media(path: string): number | undefined {
  return MEDIA[path];
}

export type { StickerId };
