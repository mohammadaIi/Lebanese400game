/**
 * Bakes the table pictures for the phone apps (D45): the card faces and back
 * (one atlas) and the café terrace (wood, mat, floor tiles, city). It runs the
 * web's own paint code in Chromium with the Cairo font, so the apps look the
 * same as the web.
 *   pnpm textures      (writes apps/mobile/assets/textures/*)
 * Run it again after changing cardArt.ts or terraceArt.ts.
 */
import { build } from 'esbuild';
import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright') as typeof import('playwright');

const ROOT = path.resolve(import.meta.dirname, '../..');
const OUT = path.join(ROOT, 'apps/mobile/assets/textures');
const FONT = path.join(ROOT, 'apps/web/node_modules/@fontsource/cairo/files/cairo-latin-900-normal.woff2');

/** Card faces need sharp edges and text: PNG. The terrace is photographic: JPEG keeps the app small. */
const FORMAT: Record<string, { type: 'image/png' | 'image/jpeg'; ext: string; quality?: number }> = {
  cards: { type: 'image/png', ext: 'png' },
  wood: { type: 'image/jpeg', ext: 'jpg', quality: 0.9 },
  mat: { type: 'image/jpeg', ext: 'jpg', quality: 0.9 },
  tiles: { type: 'image/jpeg', ext: 'jpg', quality: 0.92 },
  city: { type: 'image/jpeg', ext: 'jpg', quality: 0.88 },
};

const page = `
import { paintAtlas } from './packages/client/src/table/cardArt';
import { TERRACE_ART, TERRACE_NAMES } from './packages/client/src/table/terraceArt';

const FORMAT = ${JSON.stringify(FORMAT)};

window.bake = async () => {
  const out = {};
  const save = (name, canvas) => {
    const f = FORMAT[name];
    out[name] = canvas.toDataURL(f.type, f.quality);
  };
  const atlas = document.createElement('canvas');
  await paintAtlas(atlas);
  save('cards', atlas);
  for (const name of TERRACE_NAMES) {
    const { size, paint } = TERRACE_ART[name];
    const c = document.createElement('canvas');
    c.width = c.height = size;
    paint(c.getContext('2d'));
    save(name, c);
  }
  return out;
};
`;

async function main(): Promise<void> {
  const bundle = await build({
    stdin: { contents: page, resolveDir: ROOT, loader: 'ts', sourcefile: 'bake-page.ts' },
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
    const images = (await tab.evaluate('window.bake()')) as Record<string, string>;
    const fontsReady = await tab.evaluate(() => document.fonts.check('900 100px "Cairo"'));
    if (!fontsReady) throw new Error('the Cairo font did not load: card numbers would use another font');
    mkdirSync(OUT, { recursive: true });
    for (const [name, dataUrl] of Object.entries(images)) {
      const file = path.join(OUT, `${name}.${FORMAT[name]!.ext}`);
      writeFileSync(file, Buffer.from(dataUrl.slice(dataUrl.indexOf(',') + 1), 'base64'));
      console.log(`wrote ${path.relative(ROOT, file)} (${Math.round(statSync(file).size / 1024)} KB)`);
    }
  } finally {
    await browser.close();
  }
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
