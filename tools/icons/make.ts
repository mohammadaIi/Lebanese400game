/**
 * Makes the app icons and the splash picture (D55) from the card back's art (D20):
 *   pnpm icons
 * - apps/mobile/assets/icon.png            1024 px, iPhone and the stores (no transparency)
 * - apps/mobile/assets/adaptive-icon.png   Android's icon: the mark in the middle, on black
 * - apps/mobile/assets/adaptive-mono.png   Android 13's themed icon (one colour)
 * - apps/mobile/assets/splash-icon.png     the mark on the opening screen
 * - apps/mobile/assets/notification-icon.png  Android's status-bar icon (white on transparent)
 * - assets/icons/icon-180.png, icon-192.png, icon-512.png, badge-96.png  the web (push, home screen)
 * Uses Chromium with the Cairo font, like `pnpm textures`.
 */
import { build } from 'esbuild';
import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright') as typeof import('playwright');

const ROOT = path.resolve(import.meta.dirname, '../..');
const FONT = path.join(ROOT, 'apps/web/node_modules/@fontsource/cairo/files/cairo-latin-900-normal.woff2');
const APP = 'apps/mobile/assets';
const WEB = 'assets/icons';

/** file → [size, background, scale, one colour] */
const ICONS: Record<string, [number, 'black' | null, number, boolean]> = {
  [`${APP}/icon.png`]: [1024, 'black', 0.86, false],
  [`${APP}/adaptive-icon.png`]: [1024, null, 0.64, false],
  [`${APP}/adaptive-mono.png`]: [1024, null, 0.64, true],
  [`${APP}/splash-icon.png`]: [1024, null, 0.9, false],
  [`${APP}/notification-icon.png`]: [96, null, 0.92, true],
  [`${WEB}/icon-180.png`]: [180, 'black', 0.86, false],
  [`${WEB}/icon-192.png`]: [192, 'black', 0.86, false],
  [`${WEB}/icon-512.png`]: [512, 'black', 0.86, false],
  [`${WEB}/badge-96.png`]: [96, null, 0.92, true],
};

const page = `
import { BLACK, paintMark } from './tools/icons/iconArt';
const ICONS = ${JSON.stringify(ICONS)};
window.make = async () => {
  await document.fonts.load('900 100px "Cairo"');
  const out = {};
  for (const [file, [size, bg, scale, mono]] of Object.entries(ICONS)) {
    const c = document.createElement('canvas');
    paintMark(c, size, { background: bg ? BLACK : null, scale, mono });
    out[file] = c.toDataURL('image/png');
  }
  return out;
};
`;

async function main(): Promise<void> {
  const bundle = await build({
    stdin: { contents: page, resolveDir: ROOT, loader: 'ts', sourcefile: 'icons-page.ts' },
    bundle: true,
    format: 'iife',
    platform: 'browser',
    target: 'es2022',
    write: false,
  });
  const font = readFileSync(FONT).toString('base64');
  const browser = await chromium.launch();
  try {
    const tab = await browser.newPage();
    await tab.setContent(`<!doctype html><style>@font-face { font-family: "Cairo"; font-weight: 900; src: url(data:font/woff2;base64,${font}) format("woff2"); }</style>`);
    await tab.addScriptTag({ content: bundle.outputFiles[0]!.text });
    const images = (await tab.evaluate('window.make()')) as Record<string, string>;
    if (!(await tab.evaluate(() => document.fonts.check('900 100px "Cairo"')))) throw new Error('the Cairo font did not load');
    for (const [rel, dataUrl] of Object.entries(images)) {
      const file = path.join(ROOT, rel);
      mkdirSync(path.dirname(file), { recursive: true });
      writeFileSync(file, Buffer.from(dataUrl.slice(dataUrl.indexOf(',') + 1), 'base64'));
      console.log(`wrote ${rel} (${Math.round(statSync(file).size / 1024)} KB)`);
    }
  } finally {
    await browser.close();
  }
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
