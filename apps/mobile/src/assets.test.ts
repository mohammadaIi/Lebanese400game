/**
 * Metro needs every bundled file written out in src/assets.ts. This keeps that
 * list in step with the sounds, music and stickers the game uses (@l400/shared),
 * and checks that each file and baked table picture exists.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { MUSIC, SOUND_FILES, STICKERS } from '@l400/shared';
import { describe, expect, it } from 'vitest';

const here = import.meta.dirname;
const source = readFileSync(join(here, 'assets.ts'), 'utf8');

/** `'key': require('path')` pairs in one of the records. */
function entries(record: string): Map<string, string> {
  const body = source.slice(source.indexOf(`export const ${record}`));
  const block = body.slice(0, body.indexOf('};'));
  const out = new Map<string, string>();
  for (const m of block.matchAll(/'?([\w/.-]+)'?:\s*require\('([^']+)'\)/g)) out.set(m[1]!, m[2]!);
  return out;
}

describe('app media list', () => {
  const media = entries('MEDIA');
  const needed = [...Object.values(SOUND_FILES), MUSIC.file, ...STICKERS.flatMap((s) => [s.video, s.audio, s.poster])];

  it('bundles every sound, the music and every sticker', () => {
    expect([...new Set(needed)].sort()).toEqual([...media.keys()].sort());
  });

  it('points each one at its own file in the shared assets folder', () => {
    for (const [key, path] of media) {
      expect(path).toBe(`../../../assets/${key}`);
      expect(existsSync(resolve(here, path)), path).toBe(true);
    }
  });

  it('bundles the baked table pictures', () => {
    const textures = entries('TEXTURES');
    expect([...textures.keys()].sort()).toEqual(['cards', 'city', 'mat', 'tiles', 'wood']);
    for (const path of textures.values()) expect(existsSync(resolve(here, path)), path).toBe(true);
  });

  it('gives every file its own Android resource name', () => {
    // Android files them by folder and name without the extension, pictures in one
    // place and everything else in another: `s1.mp3` beside `s1.mp4` breaks the build
    const owner = new Map<string, string>();
    for (const path of [...media.values(), ...entries('TEXTURES').values()]) {
      const file = resolve(here, path);
      const kind = /\.(png|jpe?g|gif|webp|bmp)$/i.test(file) ? 'drawable' : 'raw';
      const name = file.replace(/\.[^./]+$/, '').toLowerCase().replace(/\//g, '_').replace(/[^a-z0-9_]/g, '');
      const key = `${kind}/${name}`;
      expect(owner.get(key), `${path} clashes with ${owner.get(key)}`).toBeUndefined();
      owner.set(key, path);
    }
    expect(owner.size).toBe(media.size + 5);
  });
});
