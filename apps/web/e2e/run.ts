/**
 * End-to-end tests in real Chromium against the real server (dev timings).
 *   pnpm --filter @l400/web e2e            (writes screenshots to apps/web/e2e-output/)
 *
 * Scenarios
 *  1. Full match through the UI: guest → create → fill bots → deal (tap deck) → bid → play every card
 *     by clicking it, until the match ends. No page errors.
 *  2. Ace of Hearts (D16): every time قص كبة is played (by anyone, bots included) the page plays the
 *     'aceOfHearts' cue exactly once — checked for a player and for a spectator.
 *  3. Spectator (D7): owner approves; the spectator sees all four hands.
 *  4. Invite link: a second browser joins through /join/CODE and both play.
 *  5. Arabic: right-to-left layout.
 * Screenshots: desktop, phone (Arabic), spectator, lobby.
 */
import { type ChildProcess, execSync, spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const require = createRequire(import.meta.url);
// Playwright is pre-installed globally (resolved through NODE_PATH).
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const { chromium, devices } = require('playwright') as any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Page = any;

const WEB = path.resolve(import.meta.dirname, '..');
const SERVER = path.resolve(WEB, '../server');
const OUT = process.env.E2E_OUT ?? path.join(WEB, 'e2e-output');
const API = 8091;
const PORT = 4191;
const BASE = `http://127.0.0.1:${PORT}`;
const procs: ChildProcess[] = [];
const results: { name: string; ok: boolean; detail: string }[] = [];

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function waitHttp(url: string, ms = 60_000): Promise<void> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try {
      if ((await fetch(url)).ok) return;
    } catch {
      /* not up yet */
    }
    await sleep(300);
  }
  throw new Error(`timeout waiting for ${url}`);
}

async function boot(): Promise<void> {
  mkdirSync(OUT, { recursive: true });
  execSync('npx vite build', { cwd: WEB, stdio: 'ignore', env: { ...process.env, VITE_SERVER_URL: `http://127.0.0.1:${API}` } });
  procs.push(
    spawn('npx', ['tsx', 'scripts/dev-fast.ts'], {
      cwd: SERVER,
      stdio: 'ignore',
      detached: true,
      // TEST-ONLY shortcut: matches end at 12 points so a full match fits in a CI run (production = 41).
      env: { ...process.env, PORT: String(API), TIMER_SCALE: '1', PAUSE_SCALE: '0.15', BOT_MIN_MS: '30', BOT_MAX_MS: '80', TARGET_SCORE: '12', SPECTATOR_DELAY_MS: '3000', CORS_ORIGINS: BASE },
    }),
  );
  procs.push(spawn('npx', ['vite', 'preview', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort', '--bypass-lock'], { cwd: WEB, stdio: 'ignore', detached: true }));
  await waitHttp(`http://127.0.0.1:${API}/health`);
  await waitHttp(BASE);
}

function shutdown(): void {
  // kill the whole process group (npx → node)
  for (const p of procs) {
    try {
      if (p.pid) process.kill(-p.pid, 'SIGTERM');
    } catch {
      /* already gone */
    }
  }
}

// ---------------------------------------------------------------------------
// Page helpers
// ---------------------------------------------------------------------------

interface Watch {
  errors: string[];
  aceEvents: number;
  /** D26 — sticker messages received over the socket. */
  stickers: number;
}

async function newPage(
  browser: Page,
  opts: { mobile?: boolean; lang?: 'ar' | 'en'; quality?: string; size?: [number, number] } = {},
): Promise<{ page: Page; watch: Watch }> {
  const [w, h] = opts.size ?? [1280, 760];
  const ctx = await browser.newContext(opts.mobile ? { ...devices['iPhone 13'] } : { viewport: { width: w, height: h }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const watch: Watch = { errors: [], aceEvents: 0, stickers: 0 };
  page.on('pageerror', (e: Error) => watch.errors.push(e.message));
  page.on('console', (m: { type: () => string; text: () => string }) => {
    if (m.type() === 'error') watch.errors.push(m.text());
  });
  page.on('websocket', (ws: Page) =>
    ws.on('framereceived', (f: { payload: unknown }) => {
      const s = String(f.payload);
      if (s.startsWith('42["game:state"')) watch.aceEvents += (s.match(/"type":"cardPlayed","seat":\d,"cardId":"HA"/g) ?? []).length;
      if (s.startsWith('42["room:sticker"')) watch.stickers += 1;
    }),
  );
  await page.addInitScript(
    ({ lang, quality }: { lang: string; quality: string }) => localStorage.setItem('l400.settings', JSON.stringify({ lang, quality, musicOn: false })),
    { lang: opts.lang ?? 'en', quality: opts.quality ?? 'low' },
  );
  return { page, watch };
}

async function login(page: Page, name: string, url = '/'): Promise<void> {
  await page.goto(`${BASE}${url}${url.includes('?') ? '&' : '?'}e2e=1&fast=1`);
  await page.getByTestId('name-input').fill(name);
  await page.getByTestId('guest-login').click();
}

async function createRoom(page: Page): Promise<string> {
  await page.getByTestId('create-room').click();
  await page.getByTestId('lobby').waitFor();
  return (await page.getByTestId('room-code').textContent()).trim();
}

async function gameAttr(page: Page): Promise<Record<string, string | null> | null> {
  return page.evaluate(() => {
    const g = document.querySelector('[data-testid=game]');
    if (!g) return null;
    return {
      phase: g.getAttribute('data-phase'),
      playable: g.getAttribute('data-playable'),
      candeal: g.getAttribute('data-candeal'),
      bidding: document.querySelector('[data-testid=bidding-panel]') ? '1' : null,
      tie: document.querySelector('[data-testid=decide-decisive]') ? '1' : null,
      end: document.querySelector('[data-testid=match-end]') ? '1' : null,
    };
  });
}

/** Click a 3D object (optionally a point on it, in its local units). */
async function click3d(page: Page, name: string, local?: [number, number, number]): Promise<boolean> {
  const p = await page.evaluate(({ n, l }: { n: string; l?: [number, number, number] }) => window.__l400Scene?.project(n, l) ?? null, { n: name, l: local });
  if (!p) return false;
  await page.mouse.click(p.x, p.y);
  return true;
}

/** One step of a human player using only the UI. Returns 'end' when the match is over. */
async function step(page: Page, bid = 3): Promise<'end' | 'acted' | 'idle'> {
  const a = await gameAttr(page);
  if (process.env.E2E_DEBUG) console.log('step', JSON.stringify(a));
  if (!a) return 'idle';
  if (a.end) return 'end';
  if (a.candeal === '1') return (await click3d(page, 'deck-hit')) ? 'acted' : 'idle';
  if (a.bidding) {
    await page.getByTestId(`bid-${bid}`).click();
    return 'acted';
  }
  if (a.tie) {
    await page.getByTestId('decide-decisive').click();
    return 'acted';
  }
  if (a.playable) {
    const id = a.playable.split(',')[Math.floor(Math.random() * a.playable.split(',').length)];
    // tap the visible top-left corner of the card (cards overlap in the fan), then tap again to play
    if (!(await click3d(page, `card-${id}`, [-0.27, 0.38, 0.01]))) return 'idle';
    await sleep(60);
    await click3d(page, `card-${id}`, [-0.27, 0.38, 0.01]);
    await page.waitForFunction((prev: string) => document.querySelector('[data-testid=game]')?.getAttribute('data-playable') !== prev, a.playable, { timeout: 5000 }).catch(() => {});
    return 'acted';
  }
  return 'idle';
}

async function playUntil(page: Page, done: () => Promise<boolean>, ms: number): Promise<void> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await done()) return;
    const r = await step(page);
    if (r === 'end') return;
    if (r === 'idle') await sleep(80);
  }
  throw new Error('timed out playing');
}

async function aceCues(page: Page): Promise<number> {
  return page.evaluate(() => (window.__l400Audio?.log ?? []).filter((l) => l.cue === 'aceOfHearts').length);
}

async function stickerCues(page: Page): Promise<string[]> {
  return page.evaluate(() => (window.__l400Audio?.log ?? []).map((l) => l.cue).filter((c) => c.startsWith('sticker:')));
}

async function check(name: string, fn: () => Promise<string>): Promise<void> {
  // E2E_ONLY=<text> runs just the checks whose name contains it (handy while developing one)
  if (process.env.E2E_ONLY && !name.includes(process.env.E2E_ONLY)) return;
  const t0 = Date.now();
  try {
    const detail = await fn();
    results.push({ name, ok: true, detail: `${detail} (${((Date.now() - t0) / 1000).toFixed(1)} s)` });
  } catch (err) {
    results.push({ name, ok: false, detail: err instanceof Error ? err.message : String(err) });
  }
  console.log(`${results.at(-1)!.ok ? '✔' : '✘'} ${name} — ${results.at(-1)!.detail}`);
}

// ---------------------------------------------------------------------------

async function main(): Promise<void> {
  await boot();
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'] });
  try {
    // Screenshots for the owner
    await check('screenshots: lobby, desktop table, spectator, Arabic phone', async () => {
      const { page } = await newPage(browser, { quality: 'high' });
      await login(page, 'Mohammad');
      const code = await createRoom(page);
      await page.getByTestId('fill-bots').click();
      await sleep(300);
      await page.screenshot({ path: path.join(OUT, 'lobby.png') });
      await page.getByTestId('start').click();
      await playUntil(page, async () => Boolean((await gameAttr(page))?.playable), 120_000);
      await sleep(400);
      await page.screenshot({ path: path.join(OUT, 'table-desktop.png') });

      const { page: fan } = await newPage(browser, { quality: 'medium' });
      await login(fan, 'Fan', `/watch/${code}`);
      await fan.getByTestId('waiting-approval').waitFor({ timeout: 20_000 });
      await playUntil(page, async () => (await page.locator('[data-testid^=approve-]').count()) > 0, 60_000);
      await page.locator('[data-testid^=approve-]').first().click();
      await fan.getByTestId('spectating').waitFor({ timeout: 20_000 });
      // spectators watch behind the live game (D23 — 3 s in this test run)
      await fan.waitForFunction(() => (window.__l400Scene?.names('card-').length ?? 0) >= 13, null, { timeout: 30_000 });
      await sleep(1500);
      await fan.screenshot({ path: path.join(OUT, 'spectator.png') });
      await fan.context().close();
      await page.context().close();

      const { page: phone } = await newPage(browser, { mobile: true, lang: 'ar', quality: 'medium' });
      await login(phone, 'محمد');
      await createRoom(phone);
      await phone.getByTestId('fill-bots').click();
      await sleep(200);
      await phone.getByTestId('start').click();
      await playUntil(phone, async () => Boolean((await gameAttr(phone))?.playable), 150_000);
      await sleep(400);
      await phone.screenshot({ path: path.join(OUT, 'table-phone-ar.png') });
      const dir = await phone.evaluate(() => document.documentElement.dir);
      if (dir !== 'rtl') throw new Error(`expected rtl, got ${dir}`);
      await phone.context().close();
      return 'saved lobby, desktop table, spectator and Arabic phone screenshots; Arabic is RTL';
    });

    // Full match + Ace of Hearts sound for a player and a spectator
    await check('full match through the UI (1 human + 3 bots) with an approved spectator', async () => {
      const { page, watch } = await newPage(browser, { size: [900, 560] });
      await login(page, 'Player');
      const code = await createRoom(page);
      await page.getByTestId('fill-bots').click();
      await sleep(200);
      await page.getByTestId('start').click();
      await playUntil(page, async () => Boolean((await gameAttr(page))?.playable), 120_000);

      const { page: fan, watch: fanWatch } = await newPage(browser, { size: [640, 400] });
      await login(fan, 'Fan', `/watch/${code}`);
      await fan.getByTestId('waiting-approval').waitFor({ timeout: 20_000 });
      await playUntil(page, async () => (await page.locator('[data-testid^=approve-]').count()) > 0, 60_000);
      await page.locator('[data-testid^=approve-]').first().click();
      await fan.getByTestId('spectating').waitFor({ timeout: 20_000 });
      const badge = await fan.getByTestId('spectating').textContent();
      if (!/3 s delay/.test(badge ?? '')) throw new Error(`spectator badge should show the delay, got "${badge}"`);
      await fan.waitForFunction(() => (window.__l400Scene?.names('card-').length ?? 0) >= 13, null, { timeout: 30_000 });
      const faces = await fan.evaluate(() => window.__l400Scene?.names('card-').length ?? 0);

      await playUntil(page, async () => (await gameAttr(page))?.end === '1', 25 * 60_000);
      await sleep(4500); // let the spectator's delayed frames (3 s) catch up before comparing sounds
      await page.screenshot({ path: path.join(OUT, 'match-end.png') });

      const playerAce = await aceCues(page);
      const fanAce = await aceCues(fan);
      if (watch.aceEvents < 1) throw new Error('the Ace of Hearts was never played?');
      if (playerAce !== watch.aceEvents) throw new Error(`player: ${watch.aceEvents} Ace plays but ${playerAce} Ace sounds`);
      if (fanAce !== fanWatch.aceEvents) throw new Error(`spectator: ${fanWatch.aceEvents} Ace plays but ${fanAce} Ace sounds`);
      if (faces < 13) throw new Error(`spectator should see all hands, saw ${faces} face cards`);
      const errs = [...watch.errors, ...fanWatch.errors].filter((e) => !/GPU stall|THREE\.Clock|WebGL/.test(e));
      if (errs.length) throw new Error(`page errors: ${errs.slice(0, 3).join(' | ')}`);
      await page.context().close();
      await fan.context().close();
      return `match finished; Ace of Hearts played ${watch.aceEvents}× → ${playerAce} Ace sounds for the player; spectator heard ${fanAce} of ${fanWatch.aceEvents}; spectator saw ${faces} face-up cards`;
    });

    await check('invite link: a second browser joins via /join/CODE and both play', async () => {
      const { page: a } = await newPage(browser, { size: [800, 500] });
      await login(a, 'Host');
      const code = await createRoom(a);
      const { page: b, watch: bw } = await newPage(browser, { size: [800, 500] });
      await login(b, 'Friend', `/join/${code}`);
      await b.getByTestId('lobby').waitFor({ timeout: 20_000 });
      await b.getByTestId('ready').click();
      await a.getByTestId('fill-bots').click();
      await sleep(300);
      await a.getByTestId('start').click();
      const countTricks = () =>
        a.evaluate(() => {
          let n = 0;
          document.querySelectorAll('[data-testid^=badge-] span[title]').forEach((s) => {
            const m = s.textContent?.match(/🃏\s*(\d+)/);
            if (m) n += Number(m[1]);
          });
          return n;
        });
      let tricks = 0;
      const end = Date.now() + 6 * 60_000;
      while (Date.now() < end && tricks < 4) {
        await step(a);
        await step(b);
        tricks = await countTricks();
      }
      if (tricks < 4) throw new Error(`only ${tricks} tricks completed`);
      const errs = bw.errors.filter((e) => !/GPU stall|THREE\.Clock|WebGL/.test(e));
      if (errs.length) throw new Error(errs[0]!);
      await a.context().close();
      await b.context().close();
      return `${tricks} tricks played by two browsers in room ${code}`;
    });

    await check('swipe to play: sliding a card up toward the table plays it (mouse on desktop, touch on an iPhone); short or sideways slides do not', async () => {
      const played = (p: Page) => {
        const ids: string[] = [];
        p.on('websocket', (ws: Page) =>
          ws.on('framereceived', (f: { payload: unknown }) => {
            for (const m of String(f.payload).matchAll(/"type":"cardPlayed","seat":\d,"cardId":"(\w+)"/g)) ids.push(m[1]!);
          }),
        );
        return ids;
      };
      const myTurnToPlay = async (p: Page) => {
        await playUntil(p, async () => Boolean((await gameAttr(p))?.playable), 120_000);
        return (await gameAttr(p))!.playable!.split(',');
      };
      // the visible top-left corner of a card in my hand (cards overlap in the fan)
      const spot = (p: Page, id: string) =>
        p.evaluate((n: string) => window.__l400Scene?.project(n, [-0.25, 0.3, 0.01]) ?? null, `card-${id}`) as Promise<{ x: number; y: number }>;

      // desktop, mouse
      const { page: d, watch: dw } = await newPage(browser, { size: [1000, 640] });
      const dPlayed = played(d);
      await login(d, 'Swiper');
      await createRoom(d);
      await d.getByTestId('fill-bots').click();
      await sleep(200);
      await d.getByTestId('start').click();
      const card = (await myTurnToPlay(d))[0]!;
      const drag = async (dx: number, dy: number) => {
        const s = await spot(d, card);
        await d.mouse.move(s.x, s.y);
        await d.mouse.down();
        await d.mouse.move(s.x + dx, s.y + dy, { steps: 10 });
        await d.mouse.up();
        await sleep(1200);
      };
      await drag(0, -20); // too short
      await drag(160, -15); // sideways, as when browsing the hand
      if (dPlayed.includes(card)) throw new Error('a short or sideways slide must not play the card');
      if (!(await gameAttr(d))?.playable?.split(',').includes(card)) throw new Error('the card should still be in my hand');
      await drag(10, -150);
      await d.waitForFunction(() => document.querySelector('[data-testid=game]')?.getAttribute('data-playable') === '', null, { timeout: 5_000 }).catch(() => {});
      if (!dPlayed.includes(card)) throw new Error(`swiping ${card} up should have played it`);

      // iPhone, real touch events
      const { page: ph, watch: pw } = await newPage(browser, { mobile: true, lang: 'ar' });
      const pPlayed = played(ph);
      await login(ph, 'لاعب');
      await createRoom(ph);
      await ph.getByTestId('fill-bots').click();
      await sleep(200);
      await ph.getByTestId('start').click();
      const tcard = (await myTurnToPlay(ph))[0]!;
      const s = await spot(ph, tcard);
      const cdp = await ph.context().newCDPSession(ph);
      const touch = (type: string, x: number, y: number) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
      await touch('touchStart', s.x, s.y);
      for (let i = 1; i <= 10; i++) {
        await touch('touchMove', s.x, s.y - i * 12);
        await sleep(16);
      }
      await touch('touchEnd', s.x, s.y - 120);
      for (let i = 0; i < 50 && !pPlayed.includes(tcard); i++) await sleep(100);
      if (!pPlayed.includes(tcard)) throw new Error(`a touch swipe on ${tcard} should have played it`);

      const errs = [...dw.errors, ...pw.errors].filter((e) => !/GPU stall|THREE\.Clock|WebGL/.test(e));
      if (errs.length) throw new Error(`page errors: ${errs.slice(0, 3).join(' | ')}`);
      await d.context().close();
      await ph.context().close();
      return `mouse: 20 px and sideways slides kept ${card}, a 150 px swipe played it; touch: a swipe played ${tcard}`;
    });

    await check('restart (D28): only the host has the button; after confirming, both players start over at round 1, 0:0', async () => {
      const { page: a, watch: aw } = await newPage(browser, { size: [800, 500] });
      await login(a, 'Host');
      const code = await createRoom(a);
      const { page: b, watch: bw } = await newPage(browser, { size: [800, 500] });
      await login(b, 'Friend', `/join/${code}`);
      await b.getByTestId('lobby').waitFor({ timeout: 20_000 });
      await b.getByTestId('ready').click();
      await a.getByTestId('fill-bots').click();
      await sleep(300);
      await a.getByTestId('start').click();
      const tricks = (p: Page) =>
        p.evaluate(() => {
          let n = 0;
          document.querySelectorAll('[data-testid^=badge-] span[title]').forEach((s) => {
            const m = s.textContent?.match(/🃏\s*(\d+)/);
            if (m) n += Number(m[1]);
          });
          return n;
        });
      const end = Date.now() + 4 * 60_000;
      while (Date.now() < end && (await tricks(a)) < 1) {
        await step(a);
        await step(b);
      }
      if ((await tricks(a)) < 1) throw new Error('no trick was won before restarting');
      if (await b.getByTestId('restart').count()) throw new Error('only the host may see the restart button');

      await a.getByTestId('restart').click();
      await a.getByTestId('cancel-restart').click();
      if (await a.getByTestId('restart-dialog').count()) throw new Error('cancel should close the dialog');
      if ((await tricks(a)) < 1) throw new Error('cancel must not restart anything');
      await a.getByTestId('restart').click();
      await a.getByTestId('confirm-restart').click();

      for (const p of [a, b]) await p.getByTestId('banner').filter({ hasText: 'Host restarted the match' }).waitFor({ timeout: 10_000 });
      for (const [who, p] of [['host', a], ['friend', b]] as const) {
        const g = await gameAttr(p);
        if (g?.phase !== 'dealing') throw new Error(`${who}: expected a new deal, got ${g?.phase}`);
        if ((await tricks(p)) !== 0) throw new Error(`${who}: tricks should be back to 0`);
        const score = await p.locator('header').textContent();
        if (!/Round 1\s*0\s*:\s*0/.test(score ?? '')) throw new Error(`${who}: expected "Round 1 0 : 0", got "${score}"`);
      }
      if ((await gameAttr(a))?.candeal !== '1') throw new Error('the host should deal first');
      const errs = [...aw.errors, ...bw.errors].filter((e) => !/GPU stall|THREE\.Clock|WebGL/.test(e));
      if (errs.length) throw new Error(`page errors: ${errs.slice(0, 3).join(' | ')}`);
      await a.context().close();
      await b.context().close();
      return 'friend had no button; cancel kept the match; confirm restarted it for both (banner, round 1, 0:0, tricks 0, host deals)';
    });

    await check('stickers (D26): both players see and hear each sticker once; the spectator gets them after the delay', async () => {
      const { page: a, watch: aw } = await newPage(browser, { size: [800, 500] });
      await login(a, 'Host');
      const code = await createRoom(a);
      const { page: b, watch: bw } = await newPage(browser, { mobile: true, lang: 'ar' });
      await login(b, 'Friend', `/join/${code}`);
      await b.getByTestId('lobby').waitFor({ timeout: 20_000 });
      await b.getByTestId('ready').click();
      await a.getByTestId('fill-bots').click();
      await sleep(300);
      await a.getByTestId('start').click();
      await Promise.all([a, b].map((p) => p.getByTestId('sticker-button').waitFor({ timeout: 30_000 })));

      const { page: fan, watch: fw } = await newPage(browser, { size: [640, 400] });
      await login(fan, 'Fan', `/watch/${code}`);
      await fan.getByTestId('waiting-approval').waitFor({ timeout: 20_000 });
      await a.locator('[data-testid^=approve-]').first().click({ timeout: 20_000 });
      await fan.getByTestId('spectating').waitFor({ timeout: 20_000 });
      if (await fan.getByTestId('sticker-button').count()) throw new Error('spectators must not have the sticker button');

      // a sticker only shows for ~3 s and SwiftShader pages are slow, so start watching for it the moment it is sent
      const seen = (p: Page, id: string): Promise<number> => {
        const at = p.locator(`[data-sticker=${id}]`).waitFor({ state: 'attached', timeout: 20_000 }).then(() => Date.now());
        at.catch(() => {}); // awaited below
        return at;
      };
      // the host sends from the tray, the friend (iPhone, Arabic) answers
      await a.getByTestId('sticker-button').click();
      await a.getByTestId('send-s4').click();
      const sentS4 = Date.now();
      const s4 = [seen(a, 's4'), seen(b, 's4'), seen(fan, 's4')] as const;
      if (!(await a.getByTestId('sticker-button').isDisabled())) throw new Error('the sticker button should wait out the 3 s cooldown');
      await b.getByTestId('sticker-button').click();
      await b.getByTestId('send-s1').click();
      const sentS1 = Date.now();
      const s1 = [seen(a, 's1'), seen(b, 's1'), seen(fan, 's1')] as const;
      const [, , fanS4] = await Promise.all(s4);
      const [, , fanS1] = await Promise.all(s1);
      const fanAfter = Math.min(fanS4 - sentS4, fanS1 - sentS1);
      if (fanAfter < 2000) throw new Error(`the spectator got a sticker after ${fanAfter} ms — expected the 3 s delay`);
      await sleep(1000);

      const lines: string[] = [];
      for (const [who, p, w] of [['host', a, aw], ['friend', b, bw], ['spectator', fan, fw]] as const) {
        const cues = await stickerCues(p);
        for (const id of ['s4', 's1']) if (!cues.includes(`sticker:${id}`)) throw new Error(`${who} never heard ${id}`);
        if (cues.length !== w.stickers) throw new Error(`${who}: ${w.stickers} stickers received but ${cues.length} sticker sounds`);
        lines.push(`${who} ${cues.length}/${w.stickers}`);
      }
      const errs = [...aw.errors, ...bw.errors, ...fw.errors].filter((e) => !/GPU stall|THREE\.Clock|WebGL/.test(e));
      if (errs.length) throw new Error(`page errors: ${errs.slice(0, 3).join(' | ')}`);
      for (const p of [a, b, fan]) await p.context().close();
      return `bubbles on both players' screens; spectator got them ${(fanAfter / 1000).toFixed(1)} s later; sounds/stickers: ${lines.join(', ')}`;
    });
  } finally {
    await browser.close();
    shutdown();
  }
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} passed. Output: ${OUT}`);
  process.exit(failed.length ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  shutdown();
  process.exit(1);
});
