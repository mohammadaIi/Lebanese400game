import { readFileSync } from 'node:fs';
import { colors, FONT_FAMILY } from '@l400/client/theme';
import { describe, expect, it } from 'vitest';

// The phone apps take their look from @l400/client/theme; the web from styles.css.
const css = readFileSync(new URL('./styles.css', import.meta.url), 'utf8');
const block = /@theme\s*\{([^}]*)\}/.exec(css)?.[1] ?? '';
const tokens = Object.fromEntries([...block.matchAll(/--color-([\w-]+):\s*(#[0-9a-f]{3,8})\s*;/gi)].map((m) => [m[1], m[2]!.toLowerCase()]));

describe('one look on the web and in the phone apps (D44)', () => {
  it('has the same colours', () => {
    expect(Object.keys(tokens).length).toBeGreaterThan(5);
    expect(tokens).toEqual(colors);
  });

  it('uses the same font first', () => {
    expect(block).toMatch(new RegExp(`--font-sans:\\s*"${FONT_FAMILY}"`));
  });
});
