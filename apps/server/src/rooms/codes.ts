import { randomInt } from 'node:crypto';
import { ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH } from '@l400/shared';

/** Unpredictable 6-character room code without look-alike characters, e.g. "K7QX2M". */
export function generateRoomCode(int: (max: number) => number = randomInt): string {
  let code = '';
  for (let i = 0; i < ROOM_CODE_LENGTH; i++) code += ROOM_CODE_ALPHABET[int(ROOM_CODE_ALPHABET.length)];
  return code;
}
