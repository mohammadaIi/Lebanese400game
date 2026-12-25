/**
 * End-to-end tests in real Chromium against the real server (dev timings).
 *   pnpm --filter @l400/web e2e            (writes screenshots to apps/web/e2e-output/)
 *
 * The test players act only through the UI (tap the deck, bid buttons, tap or swipe cards); they choose
 * their bid and card as the server's bots would, from the game state their own page receives.
 *
 * Scenarios
 *  1. Full match through the UI: guest → create → fill bots → deal (tap deck) → bid → play every card
 *     by clicking it, until the match ends. No page errors.
 *  2. Ace of Hearts (D16): every time قص كبة is played (by anyone, bots included) the page plays the
 *     'aceOfHearts' cue exactly once — checked for a player and for a spectator.
 *  3. Spectator (D7): owner approves; the spectator sees all four hands.
 *  4. Invite link: a second browser joins through /join/CODE and both play.
 *  5. Arabic: right-to-left layout.
 *  6. Accounts (D29–D33), swipe to play, restart (D28), stickers (D26).
 *  7. Friends & notifications (D34–D37): two accounts — look-alike search, request → pop-up + bell → accept,
 *     live status without a room code, lobby invitation → Join → seated, silent removal.
 *  8. Rankings & achievements (D38–D40): two accounts finish a ranked match through the UI — badge pop-ups,
 *     the winner #1 this week and the loser not ranked, friends board, badges, ranks and streaks on profiles.
 *  9. Settings (D41–D43): friend requests, pop-ups, online status, invitations and rankings switched off and
 *     on, each checked from the other player's side; saved with the player and followed live on a second device.
 * The phone app's browser build (Phase 6), beside the web app:
 *  app match — an Arabic app hosts a web player through the invite link; both play a whole match.
 *  app host — the app approves a web spectator, sends a sticker and restarts the match.
 *  app accounts (6b) — sign up with an Arabic username, picture and photo (system picker → 256 px JPEG), rename,
 *     badges, the four settings tabs saved on the server, sign out and in, Google round trip (PKCE) to a username.
 *  app social (6b) — the app and a web account become friends (pop-up → accept), see each other online, invite
 *     each other from the lobby and are seated through the pop-up's Join; the rankings page.
 *  app three (6c) — web, an Android-sized app and an iPhone-sized app at one table for a whole match; the
 *     push switches; the web's service worker and app-link files (D52, D53).
 * Screenshots: desktop, phone (Arabic), spectator, lobby, friends, rankings, badges and settings (Arabic phone + English desktop),
 * and the app's lobby, table, match end, restart, sign-in, profile, settings, friends and rankings.
 * E2E_ONLY=<text> runs only the checks whose name contains it, e.g. E2E_ONLY=rankings (E2E_ONLY=app: the app's checks).
 * E2E_DEBUG=1 also logs each player step (time taken, what the page showed), every 30 s the pages still open,
 * and at the end how many of the test players' moves were the bots' choice.
 * The 3D table is drawn in software here, so run this on an otherwise idle machine: a build running beside it
 * can push the long matches past their time limits.
 */
import { type ChildProcess, execSync, spawn } from 'node:child_process';
import { createReadStream, existsSync, mkdirSync, statSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { createRequire } from 'node:module';
import path from 'node:path';
import { chooseBotAction, type MatchView } from '@l400/engine';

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
/** The phone app's browser build (Phase 6a), served beside the web app. */
const MOBILE = path.resolve(WEB, '../mobile');
const APP_DIST = path.join(MOBILE, 'dist-e2e');
const APP_PORT = 4192;
const APP = `http://127.0.0.1:${APP_PORT}`;
const APP_CHECKS = {
  match: 'app (6a): an Arabic phone app hosts a web player through the invite link; both play a whole match',
  host: 'app (6a): the app hosts — approves a web spectator, sends a sticker, restarts the match for everyone',
  accounts: 'app (6b): accounts in the Arabic app — sign up, Arabic username, picture and photo, rename, badges, settings tabs, sign out/in, Google round trip',
  social: 'app (6b): the app and the web — friend request pop-up → accept, live status, invitations both ways → seated, rankings',
  three: 'app (6c): three screens at one table — a web host, an Android-sized app (Arabic, invite link) and an iPhone-sized app (room code) play a whole match; push switches; the web serves sw.js and the app-link files',
} as const;
// D52 — test values for the app-link files the web build makes (the owner's real ones come later)
const LINK_ENV = { APPLE_TEAM_ID: 'ABCDE12345', ANDROID_CERT_SHA256: 'AA:BB:CC:DD:EE:FF:00:11:22:33:44:55:66:77:88:99:AA:BB:CC:DD:EE:FF:00:11:22:33:44:55:66:77:88:99' };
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

/** E2E_ONLY filter (see the header). */
const wanted = (name: string) => !process.env.E2E_ONLY || name.includes(process.env.E2E_ONLY);

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css',
  '.json': 'application/json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.ttf': 'font/ttf',
  '.woff2': 'font/woff2',
  '.mp3': 'audio/mpeg',
  '.mp4': 'video/mp4',
};

/** A small static server for the app's browser build: files with byte ranges (media), every other path → index.html. */
function serveApp(dir: string): Promise<Server> {
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', APP);
    let file = path.join(dir, decodeURIComponent(url.pathname));
    if (!file.startsWith(dir) || !existsSync(file) || statSync(file).isDirectory()) file = path.join(dir, 'index.html');
    const size = statSync(file).size;
    const type = TYPES[path.extname(file)] ?? 'application/octet-stream';
    const range = /bytes=(\d*)-(\d*)/.exec(req.headers.range ?? '');
    if (range) {
      const start = range[1] ? Number(range[1]) : 0;
      const end = range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
      res.writeHead(206, { 'content-type': type, 'accept-ranges': 'bytes', 'content-range': `bytes ${start}-${end}/${size}`, 'content-length': end - start + 1 });
      createReadStream(file, { start, end }).pipe(res);
      return;
    }
    res.writeHead(200, { 'content-type': type, 'accept-ranges': 'bytes', 'content-length': size });
    createReadStream(file).pipe(res);
  });
  return new Promise((resolve) => server.listen(APP_PORT, '127.0.0.1', () => resolve(server)));
}

let appServer: Server | null = null;

async function boot(): Promise<void> {
  mkdirSync(OUT, { recursive: true });
  if (Object.values(APP_CHECKS).some(wanted)) {
    // the app's browser build talks to the same test server (EXPO_PUBLIC_* values are fixed at build time)
    // accounts (D49): like the web build, it signs in against the test stand-in for Supabase Auth
    execSync(`npx expo export -p web --output-dir ${APP_DIST} --clear`, {
      cwd: MOBILE,
      stdio: 'ignore',
      env: { ...process.env, EXPO_PUBLIC_SERVER_URL: `http://127.0.0.1:${API}`, EXPO_PUBLIC_SUPABASE_URL: `http://127.0.0.1:${API}`, EXPO_PUBLIC_SUPABASE_ANON_KEY: 'fake-anon-key', EXPO_NO_TELEMETRY: '1' },
    });
    appServer = await serveApp(APP_DIST);
  }
  // accounts (D29): the web app signs in against the test stand-in for Supabase Auth on the dev-fast server
  execSync('npx vite build', {
    cwd: WEB,
    stdio: 'ignore',
    env: { ...process.env, ...LINK_ENV, VITE_SERVER_URL: `http://127.0.0.1:${API}`, VITE_SUPABASE_URL: `http://127.0.0.1:${API}`, VITE_SUPABASE_ANON_KEY: 'fake-anon-key' },
  });
  procs.push(
    spawn('npx', ['tsx', 'scripts/dev-fast.ts'], {
      cwd: SERVER,
      stdio: 'ignore',
      detached: true,
      // TEST-ONLY shortcut: matches end at 12 points so a full match fits in a CI run (production = 41).
      env: { ...process.env, PORT: String(API), TIMER_SCALE: '1', PAUSE_SCALE: '0.15', BOT_MIN_MS: '30', BOT_MAX_MS: '80', TARGET_SCORE: '12', SPECTATOR_DELAY_MS: '3000', CORS_ORIGINS: `${BASE},${APP}`, PUBLIC_WEB_URL: BASE, FAKE_AUTH: '1' },
    }),
  );
  procs.push(spawn('npx', ['vite', 'preview', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort', '--bypass-lock'], { cwd: WEB, stdio: 'ignore', detached: true, env: { ...process.env, ...LINK_ENV } }));
  await waitHttp(`http://127.0.0.1:${API}/health`);
  await waitHttp(BASE);
}

function shutdown(): void {
  appServer?.close();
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

/** Browser contexts not closed yet; `check` closes the ones a check left open (e.g. when it failed half-way). */
const openContexts = new Set<Page>();

async function newPage(
  browser: Page,
  opts: { mobile?: boolean; device?: string; lang?: 'ar' | 'en'; quality?: string; size?: [number, number] } = {},
): Promise<{ page: Page; watch: Watch }> {
  const [w, h] = opts.size ?? [1280, 760];
  // `mobile`: an iPhone; `device`: any phone Playwright knows (e.g. 'Pixel 7')
  const phone = opts.device ?? (opts.mobile ? 'iPhone 13' : null);
  const ctx = await browser.newContext(phone ? { ...devices[phone] } : { viewport: { width: w, height: h }, deviceScaleFactor: 1 });
  openContexts.add(ctx);
  ctx.on('close', () => openContexts.delete(ctx));
  const page = await ctx.newPage();
  const watch: Watch = { errors: [], aceEvents: 0, stickers: 0 };
  page.on('pageerror', (e: Error) => watch.errors.push(e.message));
  page.on('console', (m: { type: () => string; text: () => string }) => {
    if (m.type() === 'error') watch.errors.push(m.text());
  });
  page.on('websocket', (ws: Page) =>
    ws.on('framereceived', (f: { payload: unknown }) => {
      const s = String(f.payload);
      if (s.startsWith('42["game:state"')) {
        watch.aceEvents += (s.match(/"type":"cardPlayed","seat":\d,"cardId":"HA"/g) ?? []).length;
        try {
          views.set(page, (JSON.parse(s.slice(2)) as [string, { view: MatchView }])[1].view);
        } catch {
          /* unreadable frame: this player falls back to a random card */
        }
      }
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

/** A new account through the sign-up form (the dev-fast server's stand-in for Supabase Auth), ending on the dashboard. */
async function signUp(p: Page, email: string, username: string): Promise<void> {
  await p.goto(`${BASE}/?e2e=1&fast=1`);
  await p.getByTestId('mode-signup').click();
  await p.getByTestId('email-input').fill(email);
  await p.getByTestId('password-input').fill('long-enough-9');
  await p.getByTestId('account-submit').click();
  await p.getByTestId('username-input').waitFor({ timeout: 15_000 });
  await p.getByTestId('username-input').fill(username);
  await p.getByTestId('username-save').click();
  await p.getByTestId('dashboard').waitFor({ timeout: 15_000 });
}

/** Waits until a friend's row on the page shows `status` (D35). */
function waitStatus(p: Page, username: string, status: string): Promise<unknown> {
  return p.waitForFunction(
    ({ u, s }: { u: string; s: string }) => document.querySelector(`[data-testid="friend-${u}"] [data-testid=friend-status]`)?.getAttribute('data-status') === s,
    { u: username, s: status },
    { timeout: 15_000 },
  );
}

/** The kinds of the notifications the server keeps for the page's player (D37), newest first. */
function notesOf(p: Page): Promise<string[]> {
  return p.evaluate(async (api: string) => {
    const s = JSON.parse(localStorage.getItem('l400.session') ?? '{}') as { token?: string };
    const r = await fetch(`${api}/notifications`, { headers: { authorization: `Bearer ${s.token}` } });
    return ((await r.json()) as { items: { kind: string }[] }).items.map((n) => n.kind);
  }, `http://127.0.0.1:${API}`);
}

/** Fails with `what` when the promise takes longer than `ms`. */
function within<T>(promise: Promise<T>, ms: number, what: string): Promise<T> {
  return Promise.race([promise, sleep(ms).then((): never => {
    throw new Error(`timed out: ${what}`);
  })]);
}

/** Invisible direction marks (isolates) removed, for comparing text. */
const plain = (s: string | null) => (s ?? '').replace(/[⁦-⁩]/g, '').trim();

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

/**
 * The last game:state each page received: that player's own view, as the server sends it (other hands hidden).
 * The test players choose their bid and card as the server's bots would, then use the UI like a person.
 * Random play made matches drag on: a team only wins while the partner is not negative, and a player who
 * misses bid after bid holds the team back (matches to 12 points of 15+ rounds were seen).
 * MATCH_ROUNDS_NOTE: even bots go negative now and then, so a match to 12 is usually 5–6 rounds but sometimes
 * far more (2,000 simulated: 0.8% over 20 rounds, 0.1% over 25, none over 40). Whole-match checks allow ~30.
 */
const views = new WeakMap<Page, MatchView>();
const choices = { bot: 0, random: 0 };

function botMove(page: Page): ReturnType<typeof chooseBotAction> {
  const view = views.get(page);
  try {
    return view ? chooseBotAction(view) : null;
  } catch {
    return null;
  }
}

/** One step of a human player using only the UI. Returns 'end' when the match is over. */
async function step(page: Page, bid = 3): Promise<'end' | 'acted' | 'idle'> {
  if (!process.env.E2E_DEBUG) return stepOnce(page, bid);
  // E2E_DEBUG: one line per step — clock, page width, result, how long it took, what the page showed
  const t0 = Date.now();
  const before = await gameAttr(page);
  const r = await stepOnce(page, bid);
  console.log(`${new Date().toISOString().slice(11, 23)} w${page.viewportSize()?.width} ${r} ${Date.now() - t0}ms ${JSON.stringify(before)}`);
  return r;
}

async function stepOnce(page: Page, bid: number): Promise<'end' | 'acted' | 'idle'> {
  const a = await gameAttr(page);
  if (!a) return 'idle';
  if (a.end) return 'end';
  if (a.candeal === '1') return (await click3d(page, 'deck-hit')) ? 'acted' : 'idle';
  if (a.bidding) {
    const move = botMove(page);
    choices[move?.type === 'bid' ? 'bot' : 'random'] += 1;
    await page.getByTestId(`bid-${move?.type === 'bid' ? move.amount : bid}`).click();
    return 'acted';
  }
  if (a.tie) {
    await page.getByTestId('decide-decisive').click();
    return 'acted';
  }
  if (a.playable) {
    const ids = a.playable.split(',');
    const move = botMove(page);
    const pick = move?.type === 'play' && ids.includes(move.cardId) ? move.cardId : null;
    choices[pick ? 'bot' : 'random'] += 1;
    const id = pick ?? ids[Math.floor(Math.random() * ids.length)];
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

/** The phone app (its browser build): sign in as a guest, like `login` on the web. */
async function appLogin(page: Page, name: string, url = '/'): Promise<void> {
  await page.goto(`${APP}${url}${url.includes('?') ? '&' : '?'}e2e=1&fast=1`);
  await page.getByTestId('name-input').fill(name);
  await page.getByTestId('guest-login').click();
}

/** A new account in the phone app (its browser build), ending on its home screen. */
async function appSignUp(p: Page, email: string, username: string): Promise<void> {
  await p.goto(`${APP}/?e2e=1&fast=1`);
  await p.getByTestId('mode-signup').click();
  await p.getByTestId('email-input').fill(email);
  await p.getByTestId('password-input').fill('long-enough-9');
  await p.getByTestId('account-submit').click();
  await p.getByTestId('username-input').waitFor({ timeout: 15_000 });
  await p.getByTestId('username-input').fill(username);
  await p.getByTestId('username-save').click();
  await p.getByTestId('dashboard').waitFor({ timeout: 15_000 });
}

/** The game session the page keeps (token and who I am). */
function sessionOf(p: Page): Promise<{ token: string; user: { id: string; avatar: string | null; username: string | null } }> {
  return p.evaluate(() => JSON.parse(localStorage.getItem('l400.session') ?? '{}'));
}

/** My notification and privacy settings as the server keeps them (D41–D42). */
async function serverSettings(p: Page): Promise<{ notify: Record<string, boolean>; privacy: Record<string, boolean> }> {
  const { token } = await sessionOf(p);
  return (await fetch(`http://127.0.0.1:${API}/me/settings`, { headers: { authorization: `Bearer ${token}` } })).json() as never;
}

/** Width and height from a JPEG's frame header. */
function jpegSize(b: Buffer): [number, number] | null {
  let i = 2;
  while (i + 9 < b.length && b[i] === 0xff) {
    const marker = b[i + 1]!;
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return [b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)];
    i += 2 + b.readUInt16BE(i + 2);
  }
  return null;
}

/** Tricks won so far, from the app's seat badges. */
function appTricks(page: Page): Promise<number> {
  return page.evaluate(() => [...document.querySelectorAll('[data-testid^=badge-][data-tricks]')].reduce((n, el) => n + Number(el.getAttribute('data-tricks')), 0));
}

/** Resolves with the time a sticker bubble appears (they only show for ~3 s, so start watching when it is sent). */
function stickerSeen(p: Page, id: string): Promise<number> {
  const at = p.locator(`[data-sticker=${id}]`).waitFor({ state: 'attached', timeout: 20_000 }).then(() => Date.now());
  at.catch(() => {}); // awaited by the caller
  return at;
}

const noise = (e: string) => /GPU stall|THREE\.Clock|WebGL/.test(e);

async function check(name: string, fn: () => Promise<string>): Promise<void> {
  // E2E_ONLY=<text> runs just the checks whose name contains it (handy while developing one)
  if (!wanted(name)) return;
  const t0 = Date.now();
  const took = () => `${((Date.now() - t0) / 1000).toFixed(1)} s`;
  try {
    const detail = await fn();
    results.push({ name, ok: true, detail: `${detail} (${took()})` });
  } catch (err) {
    results.push({ name, ok: false, detail: `${err instanceof Error ? err.message : String(err)} (after ${took()})` });
  }
  // a check that failed half-way leaves its pages open, and every open 3D table slows the checks after it
  for (const ctx of [...openContexts]) await ctx.close().catch(() => {});
  console.log(`${results.at(-1)!.ok ? '✔' : '✘'} ${name} — ${results.at(-1)!.detail}`);
}

// ---------------------------------------------------------------------------

async function main(): Promise<void> {
  await boot();
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'] });
  if (process.env.E2E_DEBUG) {
    // E2E_DEBUG: every 30 s, the pages still open (a page left open keeps drawing its 3D table)
    setInterval(() => {
      const pages = browser.contexts().flatMap((c: { pages: () => Page[] }) => c.pages());
      const where = pages.map((p: Page) => (p.url() as string).replace(/^https?:\/\/[^/]+/, '').split('?')[0]);
      console.log(`${new Date().toISOString().slice(11, 23)} open: ${browser.contexts().length} contexts, ${pages.length} pages ${where.join(' ')}`);
    }, 30_000).unref();
  }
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

    await check('accounts (D29–D33): a guest plays, creates an account and keeps the match; username, picture, photo, sign out/in, invite return, Google/Apple', async () => {
      const PNG_1PX = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
      const stamp = Date.now().toString(36);
      const email = `player_${stamp}@example.com`;
      const statNumber = async (p: Page, key: string) => Number((await p.getByTestId(`stat-${key}`).locator('div').first().textContent())?.replace('%', '') ?? 'NaN');

      // 1. a guest plays a whole match against bots
      const { page: a, watch: aw } = await newPage(browser, { size: [1000, 700] });
      await login(a, 'Guesty');
      await createRoom(a);
      await a.getByTestId('fill-bots').click();
      await sleep(200);
      await a.getByTestId('start').click();
      // ~30 rounds: a match to 12 is usually 5–6 rounds but can run long (MATCH_ROUNDS_NOTE)
      await playUntil(a, async () => (await gameAttr(a))?.end === '1', 16 * 60_000);
      await a.getByTestId('back-home').click();
      await a.getByTestId('dashboard').waitFor({ timeout: 20_000 });
      await a.waitForFunction(() => document.querySelector('[data-testid=stat-games] div')?.textContent === '1', null, { timeout: 10_000 });
      const xpText = (await a.getByTestId('xp-bar').locator('..').textContent()) ?? '';

      // 2. the guest creates an account: the match and XP move with them (D30)
      await a.getByTestId('create-account-banner').click();
      await a.getByTestId('email-input').fill(email);
      await a.getByTestId('password-input').fill('long-enough-1');
      await a.getByTestId('account-submit').click();
      await a.getByTestId('username-input').waitFor({ timeout: 15_000 });
      let username = `e2e_${stamp}`.slice(0, 20);
      await a.getByTestId('username-input').fill(username);
      await a.getByTestId('username-save').click();
      await a.getByTestId('dashboard').waitFor();
      await a.waitForFunction(() => document.querySelector('[data-testid=stat-games] div')?.textContent === '1', null, { timeout: 10_000 });
      if (await a.getByTestId('create-account-banner').count()) throw new Error('an account should not see the create-account banner');
      const xpAfter = (await a.getByTestId('xp-bar').locator('..').textContent()) ?? '';
      if (xpAfter !== xpText) throw new Error(`XP changed when the guest became an account: "${xpText}" → "${xpAfter}"`);

      // 3. profile: the match is in the history; pick a character, then upload a photo
      await a.getByTestId('profile-card').click();
      await a.getByTestId('profile').waitFor();
      if ((await a.getByTestId('match-row').count()) < 1) throw new Error('the match should be in the history');
      await a.getByTestId('edit-profile').click();
      await a.getByTestId('preset-cedar').click();
      await a.waitForFunction(() => document.querySelector('[data-testid=profile] img[data-avatar="preset:cedar"]') !== null, null, { timeout: 10_000 });
      await a.getByTestId('photo-input').setInputFiles({ name: 'me.png', mimeType: 'image/png', buffer: PNG_1PX });
      await a.waitForFunction(() => document.querySelector('[data-testid=profile] img[data-avatar^="photo:"]') !== null, null, { timeout: 10_000 });
      // change the username: the page follows the new name to its new address, still mine
      const renamed = `r_${stamp}`.slice(0, 20);
      await a.getByTestId('username-input').fill(renamed);
      await a.getByTestId('username-save').click();
      await a.waitForURL((u: URL) => decodeURIComponent(u.pathname) === `/u/${renamed}`, { timeout: 10_000 });
      await a.waitForFunction((n: string) => document.querySelector('[data-testid=profile-name]')?.textContent === n, renamed, { timeout: 10_000 });
      if (!(await a.getByTestId('edit-profile').count())) throw new Error('after a rename the profile should still be editable');
      username = renamed;
      await a.keyboard.press('Escape');
      await a.getByTestId('profile-editor').click({ position: { x: 5, y: 5 } }).catch(() => {});

      // 4. the photo shows on my seat in the lobby
      await a.getByTestId('profile-back').click();
      const code = await createRoom(a);
      await a.waitForFunction(() => document.querySelector('[data-testid=seat-0] img[data-avatar^="photo:"]') !== null, null, { timeout: 10_000 });

      // 5. an invite link while signed out: sign up, choose a username, land in that room
      const { page: b, watch: bw } = await newPage(browser, { size: [900, 640] });
      await b.goto(`${BASE}/join/${code}?e2e=1&fast=1`);
      await b.getByTestId('mode-signup').click();
      await b.getByTestId('email-input').fill(`friend_${stamp}@example.com`);
      await b.getByTestId('password-input').fill('long-enough-2');
      await b.getByTestId('account-submit').click();
      await b.getByTestId('username-input').waitFor({ timeout: 15_000 });
      await b.getByTestId('username-input').fill(`f_${stamp}`.slice(0, 20));
      await b.getByTestId('username-save').click();
      await b.getByTestId('lobby').waitFor({ timeout: 20_000 });
      if (!b.url().includes(`/room/${code}`)) throw new Error(`the invite should end in room ${code}, got ${b.url()}`);

      // 6. sign out and sign in again
      await a.goto(`${BASE}/?e2e=1&fast=1`); // (still seated in that lobby — fine)
      await a.getByTestId('open-settings').click();
      await a.getByTestId('settings-tab-account').click();
      await a.getByTestId('sign-out').click();
      await a.getByTestId('account-panel').waitFor();
      await a.getByTestId('email-input').fill(email);
      await a.getByTestId('password-input').fill('long-enough-1');
      await a.getByTestId('account-submit').click();
      await a.getByTestId('dashboard').waitFor({ timeout: 15_000 });
      const name = (await a.getByTestId('dashboard-name').textContent()) ?? '';
      if (!name.includes(username)) throw new Error(`signed back in as "${name}", expected ${username}`);
      if ((await statNumber(a, 'games')) !== 1) throw new Error('the match should still be there after signing in again');

      // 7. Google and Apple open their sign-in pages (here the test stand-in; the real ones need the owner's project);
      //    Apple goes all the way: back to /auth/callback with a one-time code (PKCE), then a username for the new account
      const { page: c } = await newPage(browser, { size: [800, 600] });
      for (const provider of ['google', 'apple']) {
        await c.goto(`${BASE}/?e2e=1&fast=1`);
        await c.getByTestId(`oauth-${provider}`).click();
        await c.waitForURL((u: URL) => u.pathname === '/auth/v1/authorize' && u.searchParams.get('provider') === provider, { timeout: 10_000 });
      }
      await c.getByTestId('fake-email').fill(`apple_${stamp}@example.com`);
      await c.getByTestId('fake-continue').click();
      await c.getByTestId('username-input').waitFor({ timeout: 20_000 });
      if (new URL(c.url()).pathname !== '/') throw new Error(`after Apple the page should be home, got ${c.url()}`);

      const errs = [...aw.errors, ...bw.errors].filter((e) => !/GPU stall|THREE\.Clock|WebGL|404/.test(e));
      if (errs.length) throw new Error(`page errors: ${errs.slice(0, 3).join(' | ')}`);
      for (const p of [a, b, c]) await p.context().close();
      return `guest match kept after sign-up (${xpAfter.replace(/[⁦-⁩]/g, '').trim()}); username → renamed ${username}; preset + photo (shown in the lobby); invite → sign-up → room ${code}; sign out/in; Google & Apple pages open, Apple → back → username`;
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

    await check('friends & notifications (D34–D37): look-alike search, request → pop-up + bell → accept, live status without a room code, lobby invite → Join → seated, silent removal', async () => {
      const digits = String(Date.now()).slice(-6);
      const nameA = `sami_${digits}`;
      const nameB = `أمل_${digits}`;
      const { page: a, watch: aw } = await newPage(browser, { size: [1100, 760] });
      const { page: b, watch: bw } = await newPage(browser, { mobile: true, lang: 'ar' });
      const framesB: string[] = [];
      b.on('websocket', (ws: Page) => ws.on('framereceived', (f: { payload: unknown }) => framesB.push(String(f.payload))));
      await signUp(a, `sami_${digits}@example.com`, nameA);
      await signUp(b, `amal_${digits}@example.com`, nameB);
      // D37: a new account starts with a welcome notification
      await a.getByTestId('bell-count').filter({ hasText: '1' }).waitFor({ timeout: 10_000 });

      // 1. A finds B by a look-alike spelling (no hamza, D31) and asks
      await a.getByTestId('find-friends').click();
      await a.getByTestId('friend-search').fill(`امل_${digits}`);
      const rowB = a.getByTestId('search-results').getByTestId(`friend-${nameB}`);
      await rowB.waitFor({ timeout: 10_000 });
      await rowB.getByTestId('add-friend').click();
      await rowB.getByTestId('cancel-request').waitFor({ timeout: 10_000 });

      // 2. B (Arabic phone): a live pop-up and the bell (welcome + request); the list has Accept
      await b.locator('[data-testid=note-popup][data-kind=friendRequest]').waitFor({ timeout: 10_000 });
      await b.getByTestId('bell-count').filter({ hasText: '2' }).waitFor({ timeout: 10_000 });
      await sleep(600); // let the pop-up animation finish before the screenshot
      await b.screenshot({ path: path.join(OUT, 'friend-request-ar.png') });
      await b.getByTestId('bell').click();
      const panel = b.getByTestId('notifications');
      await panel.locator('[data-kind=friendRequest]').waitFor({ timeout: 10_000 });
      await sleep(600);
      await b.screenshot({ path: path.join(OUT, 'notifications-ar.png') });
      await panel.getByTestId('note-accept').click();
      // the answered request leaves the list (the list stays open for the next one)
      await panel.locator('[data-kind=friendRequest]').waitFor({ state: 'detached', timeout: 10_000 });
      await panel.getByLabel('close').click();
      // opening the list marked everything read
      await b.getByTestId('bell-count').waitFor({ state: 'detached', timeout: 10_000 });

      // 3. A hears it was accepted and sees B online
      await a.locator('[data-testid=note-popup][data-kind=friendAccepted]').waitFor({ timeout: 10_000 });
      await a.getByTestId('tab-friends').click();
      await waitStatus(a, nameB, 'online');
      await a.screenshot({ path: path.join(OUT, 'friends-desktop.png') });

      // 4. A opens a room: B sees "in a room" live — and never the room code (D35)
      await a.getByTestId('friends-back').click();
      const code = await createRoom(a);
      await waitStatus(b, nameA, 'lobby');
      if (framesB.some((f) => f.includes(code))) throw new Error('the room code reached a friend before any invitation (D35)');

      // 5. A invites B from the lobby (D36); B joins from the pop-up and is seated
      await a.getByTestId('invite-friends-open').click();
      const inv = a.getByTestId('invite-friends');
      await inv.getByTestId(`friend-${nameB}`).getByTestId('invite-friend').click();
      await inv.getByTestId(`friend-${nameB}`).getByTestId('invite-sent').waitFor({ timeout: 10_000 });
      await a.screenshot({ path: path.join(OUT, 'invite-friends.png') });
      const invite = b.locator('[data-testid=note-popup][data-kind=roomInvite]');
      await invite.waitFor({ timeout: 10_000 });
      await invite.getByTestId('note-join').click();
      await b.getByTestId('lobby').waitFor({ timeout: 20_000 });
      if (!b.url().includes(`/room/${code}`)) throw new Error(`the invitation should seat B in ${code}, got ${b.url()}`);
      await inv.getByTestId(`friend-${nameB}`).filter({ hasText: 'In this room' }).waitFor({ timeout: 10_000 });

      // 6. B leaves, opens the friends page (Arabic) and removes A — silently (D34)
      await b.getByTestId('lobby-leave').click();
      await b.getByTestId('confirm-leave-lobby').click();
      await b.getByTestId('dashboard').waitFor({ timeout: 15_000 });
      await b.getByTestId('friends-all').click();
      await b.getByTestId('friends-page').waitFor();
      await waitStatus(b, nameA, 'lobby');
      await b.screenshot({ path: path.join(OUT, 'friends-ar.png') });
      const before = await notesOf(a);
      await b.getByTestId(`friend-${nameA}`).getByTestId('remove-friend').click();
      await b.getByTestId('confirm-remove-friend').click();
      await b.getByTestId(`friend-${nameA}`).waitFor({ state: 'detached', timeout: 10_000 });
      // nothing is pushed to A (D34: not told) — A's list is simply right the next time A looks
      await sleep(1000);
      if (!(await inv.getByTestId(`friend-${nameB}`).count())) throw new Error('A was told about the removal live (D34: the other player is not told)');
      await inv.getByLabel('close').click();
      await a.getByTestId('invite-friends-open').click();
      await a.getByTestId('invite-friends').getByTestId(`friend-${nameB}`).waitFor({ state: 'detached', timeout: 10_000 });
      const after = await notesOf(a);
      if (after.length !== before.length) throw new Error(`removing a friend must be silent, A got: ${after.join(', ')}`);
      const notesB = await notesOf(b);

      const errs = [...aw.errors, ...bw.errors].filter((e) => !/GPU stall|THREE\.Clock|WebGL/.test(e));
      if (errs.length) throw new Error(`page errors: ${errs.slice(0, 3).join(' | ')}`);
      for (const p of [a, b]) await p.context().close();
      return `«امل» found «${nameB}»; request → pop-up + bell 2 → accepted (bell cleared); B online → in a room (no code leaked); invite → Join → seated in ${code}; removal silent; A's notes: ${after.join(', ')}; B's: ${notesB.join(', ')}`;
    });

    await check('rankings & achievements (D38–D40): two accounts finish a ranked match; badge pop-ups; the winner is #1 this week, the loser not ranked; badges, ranks and streaks on the profiles', async () => {
      const digits = String(Date.now()).slice(-6);
      const names = { a: `rank_${digits}`, b: `نجم_${digits}` };
      const { page: a, watch: aw } = await newPage(browser, { size: [1100, 760] });
      const { page: b, watch: bw } = await newPage(browser, { mobile: true, lang: 'ar' });
      await signUp(a, `rank_${digits}@example.com`, names.a);
      await signUp(b, `star_${digits}@example.com`, names.b);
      // new accounts are not ranked yet (D38)
      for (const p of [a, b]) {
        await p.getByTestId('my-rank').waitFor({ timeout: 10_000 });
        if (await p.getByTestId('my-rank').getAttribute('data-rank')) throw new Error('a new account should not be ranked');
      }

      // a ranked match (D32): A (seat 0) against B (seat 1), each with a bot partner, both playing through the UI
      const code = await createRoom(a);
      await b.goto(`${BASE}/join/${code}?e2e=1&fast=1`);
      await b.getByTestId('lobby').waitFor({ timeout: 20_000 });
      await b.getByTestId('ready').click();
      await a.getByTestId('fill-bots').click();
      await sleep(300);
      await a.getByTestId('start').click();
      // a pop-up can come and go while the other player is still stepping, so watch for it from the start
      const popup = (p: Page, shot: string): Promise<string> => {
        const pop = p.locator('[data-testid=note-popup][data-kind=achievement]').first();
        const seen = pop.waitFor({ timeout: 25 * 60_000 }).then(async () => {
          const text = plain(await pop.textContent());
          await sleep(700); // let it finish appearing
          await p.screenshot({ path: path.join(OUT, shot) });
          return text;
        });
        seen.catch(() => {}); // awaited below
        return seen;
      };
      const pops = [popup(a, 'badge-popup.png'), popup(b, 'badge-popup-ar.png')] as const;
      const deadline = Date.now() + 22 * 60_000; // ~30 rounds (MATCH_ROUNDS_NOTE)
      const done = { a: false, b: false };
      while (Date.now() < deadline && !(done.a && done.b)) {
        const ra = done.a ? 'end' : await step(a);
        const rb = done.b ? 'end' : await step(b);
        done.a = ra === 'end';
        done.b = rb === 'end';
        if (ra !== 'acted' && rb !== 'acted') await sleep(80);
      }
      if (!(done.a && done.b)) throw new Error('the match did not finish in time');
      const outcome = { a: await a.getByTestId('match-end').getAttribute('data-outcome'), b: await b.getByTestId('match-end').getAttribute('data-outcome') };
      const tie = outcome.a === 'tie';
      if (tie ? outcome.b !== 'tie' : outcome.a === outcome.b) throw new Error(`opponents cannot both get "${outcome.a}"/"${outcome.b}"`);

      // D39: everyone who finished gets one notification for the match — at least "Table regular" (first match)
      const [popA, popB] = await within(Promise.all(pops), 20_000, 'badge pop-ups after the match');
      if (!popA.includes('Table regular')) throw new Error(`A's badge pop-up: "${popA}"`);
      if (!popB.includes('ابن الطاولة')) throw new Error(`B's badge pop-up: "${popB}"`);

      const [winner, loser] = outcome.a === 'win' ? [a, b] : [b, a];
      const [winnerName, loserName] = outcome.a === 'win' ? [names.a, names.b] : [names.b, names.a];
      for (const p of [a, b]) {
        await p.getByTestId('back-home').click();
        await p.getByTestId('dashboard').waitFor({ timeout: 20_000 });
      }
      const streakIs = (p: Page, n: number) =>
        p.waitForFunction((v: string) => document.querySelector('[data-testid=stat-streak] div')?.textContent === v, String(n), { timeout: 15_000 });
      const myRankIs = (p: Page, rank: string) =>
        p.waitForFunction((r: string) => document.querySelector('[data-testid=my-rank]')?.getAttribute('data-rank') === r, rank, { timeout: 15_000 });

      // dashboard (D38, D40): this week's rank and the win streak
      if (tie) {
        for (const p of [a, b]) {
          await myRankIs(p, '');
          await streakIs(p, 0);
        }
      } else {
        await myRankIs(winner, '1');
        await myRankIs(loser, '');
        await streakIs(winner, 1);
        await streakIs(loser, 0);
      }

      // rankings page: the winner on top (highlighted); the loser, with no ranked win, is not listed
      for (const p of [a, b]) {
        await p.getByTestId('rankings-link').click();
        await p.locator('[data-testid=leaderboard][data-loaded="1"]').waitFor({ timeout: 15_000 });
        if (tie) {
          if (await p.locator('[data-testid=rank-row][data-me="1"]').count()) throw new Error('after a tie neither player has a ranked win');
          continue;
        }
        const top = p.locator('[data-testid=rank-row]').first();
        if ((await top.getAttribute('data-username')) !== winnerName || (await top.getAttribute('data-rank')) !== '1') throw new Error(`#1 should be ${winnerName}, got ${await top.getAttribute('data-username')}`);
        if ((await top.getAttribute('data-me')) !== (p === winner ? '1' : '0')) throw new Error('my own row should be highlighted, and only mine');
        if (await p.locator(`[data-testid=rank-row][data-username="${loserName}"]`).count()) throw new Error('the loser has no ranked win and must not be listed');
      }
      if (!tie) await loser.getByTestId('not-ranked').waitFor({ timeout: 5_000 });
      // close the match's pop-ups (result, level, badges) so they don't cover the board in the screenshots
      for (const p of [a, b]) {
        const close = p.locator('[data-testid=note-popup] button[aria-label=close]');
        for (let i = 0; i < 6 && (await close.count()); i++) await close.first().click().catch(() => {});
      }
      await sleep(400);
      await a.screenshot({ path: path.join(OUT, 'rankings-desktop.png') });
      await b.screenshot({ path: path.join(OUT, 'rankings-ar.png') });
      // all time, and my friends only (A has none: just A, or nobody)
      await a.getByTestId('period-all').click();
      await a.locator('[data-testid=leaderboard][data-period=all][data-loaded="1"]').waitFor({ timeout: 15_000 });
      await a.getByTestId('scope-friends').click();
      await a.locator('[data-testid=leaderboard][data-period=all][data-scope=friends][data-loaded="1"]').waitFor({ timeout: 15_000 });
      const friendsRows = await a.locator('[data-testid=rank-row]').evaluateAll((els: HTMLElement[]) => els.map((e) => e.dataset.username));
      if (friendsRows.join() !== (outcome.a === 'win' ? names.a : '')) throw new Error(`friends board for A: ${friendsRows.join() || 'empty'}`);

      // profiles (D39, D40): badges, ranks and streak — public, so the loser can see the winner's
      const badgesOf = (p: Page) => p.locator('[data-testid=achievements] [data-unlocked="1"]').evaluateAll((els: HTMLElement[]) => els.map((e) => e.dataset.testid!.slice(4)));
      for (const p of [a, b]) {
        await p.getByTestId('rankings-back').click();
        await p.getByTestId('profile-card').click();
        await p.getByTestId('achievements-section').waitFor({ timeout: 15_000 });
        if ((await p.getByTestId('ach-played-1').getAttribute('data-unlocked')) !== '1') throw new Error('"Table regular" (first match) should be unlocked');
      }
      const won = tie ? [] : await badgesOf(winner);
      if (!tie) {
        if (!won.includes('wins-1')) throw new Error(`the winner's badges: ${won.join(', ')}`);
        await winner.getByTestId('rank-week').filter({ hasText: '1' }).waitFor({ timeout: 5_000 });
        if ((await winner.getByTestId('rank-week').getAttribute('data-rank')) !== '1') throw new Error('the winner should be #1 this week on the profile');
        await winner.getByTestId('ach-wins-1').click();
        if ((await winner.getByTestId('ach-detail-status').getAttribute('data-unlocked')) !== '1') throw new Error('badge details should say unlocked');
        await sleep(300);
        await winner.screenshot({ path: path.join(OUT, winner === a ? 'badge-detail.png' : 'badge-detail-ar.png') });
        await winner.getByTestId('ach-detail').getByLabel('close').click();
      }
      const lost = tie ? [a, b] : [loser];
      for (const p of lost) {
        if ((await p.getByTestId('ach-wins-1').getAttribute('data-unlocked')) !== '0') throw new Error('no win yet: "Winner" should be locked');
        if (plain(await p.getByTestId('ach-wins-1').getByTestId('ach-progress').textContent()) !== '0/1') throw new Error('"Winner" should show 0/1');
        await p.getByTestId('ranks-strip').getByTestId('not-ranked').waitFor({ timeout: 5_000 });
      }
      await a.getByTestId('achievements-section').scrollIntoViewIfNeeded();
      await a.getByTestId('achievements-section').screenshot({ path: path.join(OUT, 'achievements-desktop.png') });
      await b.getByTestId('achievements-section').scrollIntoViewIfNeeded();
      await sleep(300);
      await b.screenshot({ path: path.join(OUT, 'achievements-ar.png') });
      if (!tie) {
        await loser.goto(`${BASE}/u/${encodeURIComponent(winnerName)}?e2e=1&fast=1`);
        await loser.getByTestId('achievements-section').waitFor({ timeout: 15_000 });
        if ((await loser.getByTestId('ach-wins-1').getAttribute('data-unlocked')) !== '1') throw new Error("the winner's badges should be public");
        if (await loser.getByTestId('edit-profile').count()) throw new Error("someone else's profile must not be editable");
      }

      // the bell keeps the badge notification
      await winner.getByTestId('bell').click();
      await winner.getByTestId('notifications').locator('[data-kind=achievement]').waitFor({ timeout: 10_000 });

      const errs = [...aw.errors, ...bw.errors].filter((e) => !/GPU stall|THREE\.Clock|WebGL|404/.test(e));
      if (errs.length) throw new Error(`page errors: ${errs.slice(0, 3).join(' | ')}`);
      for (const p of [a, b]) await p.context().close();
      return tie
        ? `the match ended in a tie: pop-ups «${popA}» / «${popB}»; nobody ranked; "Table regular" unlocked, "Winner" 0/1 for both`
        : `${winnerName} won → #1 this week, streak 1, badges ${won.join(', ')}; ${loserName} not ranked, streak 0, "Winner" 0/1; pop-ups «${popA}» / «${popB}»; friends board and public profile checked`;
    });

    await check('settings: notifications & privacy (D41–D43): requests, pop-ups, online status, invitations and rankings switched off and on; saved with the player and followed live on a second device', async () => {
      const digits = String(Date.now()).slice(-6);
      const nameA = `هادئ_${digits}`;
      const nameB = `rami_${digits}`;
      // A changes the switches on an Arabic phone; B (English desktop) meets the effects
      const { page: a, watch: aw } = await newPage(browser, { mobile: true, lang: 'ar' });
      const { page: b, watch: bw } = await newPage(browser, { size: [1100, 760] });
      await signUp(a, `quiet_${digits}@example.com`, nameA);
      await signUp(b, `rami_${digits}@example.com`, nameB);
      await a.getByTestId('bell-count').filter({ hasText: '1' }).waitFor({ timeout: 10_000 }); // the welcome (D37)

      const openTab = async (p: Page, tab: 'notify' | 'privacy') => {
        await p.getByTestId('open-settings').click();
        await p.getByTestId(`settings-tab-${tab}`).click();
        await p.locator(`[data-testid=settings-${tab}][data-loaded=true]`).waitFor({ timeout: 10_000 });
      };
      const isOn = async (p: Page, tab: string, key: string) => (await p.getByTestId(`set-${tab}-${key}`).getAttribute('data-checked')) === 'true';
      /** Flips one switch in Settings, waits for the server to save it, and closes Settings. */
      const setSwitch = async (p: Page, tab: 'notify' | 'privacy', key: string, on: boolean) => {
        await openTab(p, tab);
        if ((await isOn(p, tab, key)) !== on) {
          const saved = p.waitForResponse((r: Page) => r.url().endsWith('/me/settings') && r.request().method() === 'PATCH');
          await p.getByTestId(`set-${tab}-${key}`).locator('input').click();
          const res = await saved;
          if (!res.ok()) throw new Error(`saving ${tab}.${key} failed with ${res.status()}`);
        }
        if ((await isOn(p, tab, key)) !== on) throw new Error(`${tab}.${key} should be ${on ? 'on' : 'off'}`);
        await p.getByTestId('settings').getByLabel('close').click();
      };

      // 1. friend requests off (D42): B's search no longer finds A, and A's profile says so
      await setSwitch(a, 'privacy', 'friendRequests', false);
      await b.getByTestId('find-friends').click();
      await b.getByTestId('friend-search').fill(nameA);
      await b.getByTestId('no-results').waitFor({ timeout: 10_000 });
      await b.goto(`${BASE}/u/${encodeURIComponent(nameA)}?e2e=1&fast=1`);
      await b.locator('[data-testid=friend-state][data-relation=closed]').waitFor({ timeout: 15_000 });
      await setSwitch(a, 'privacy', 'friendRequests', true);

      // 2. pop-ups off (D41): B's request (A is found again) only raises A's bell count
      await setSwitch(a, 'notify', 'popups', false);
      await b.goto(`${BASE}/friends?tab=find&e2e=1&fast=1`);
      await b.getByTestId('friend-search').fill(nameA);
      const rowA = b.getByTestId('search-results').getByTestId(`friend-${nameA}`);
      await rowA.waitFor({ timeout: 10_000 });
      await rowA.getByTestId('add-friend').click();
      await rowA.getByTestId('cancel-request').waitFor({ timeout: 10_000 });
      await a.getByTestId('bell-count').filter({ hasText: '2' }).waitFor({ timeout: 10_000 });
      await sleep(300);
      if (await a.locator('[data-testid=note-popup][data-kind=friendRequest]').count()) throw new Error('pop-ups are off: the request must not pop up');
      await a.getByTestId('bell').click();
      const panel = a.getByTestId('notifications');
      await panel.locator('[data-kind=friendRequest]').waitFor({ timeout: 10_000 });
      await panel.getByTestId('note-accept').click();
      await panel.locator('[data-kind=friendRequest]').waitFor({ state: 'detached', timeout: 10_000 });
      await panel.getByLabel('close').click();

      // 3. online status off (D42): B sees A offline at once, then online again
      await b.getByTestId('tab-friends').click();
      await waitStatus(b, nameA, 'online');
      await setSwitch(a, 'privacy', 'onlineStatus', false);
      await waitStatus(b, nameA, 'offline');
      await setSwitch(a, 'privacy', 'onlineStatus', true);
      await waitStatus(b, nameA, 'online');
      // a clean screenshot: B's own pop-ups closed and the toasts gone
      const closeB = b.locator('[data-testid=note-popup] button[aria-label=close]');
      for (let i = 0; i < 4 && (await closeB.count()); i++) await closeB.first().click().catch(() => {});
      await b.waitForFunction(() => !document.querySelector('[data-testid=toast]'), null, { timeout: 10_000 });
      await openTab(b, 'notify');
      await sleep(300);
      await b.screenshot({ path: path.join(OUT, 'settings-notify.png') });
      await b.getByTestId('settings').getByLabel('close').click();

      // 4. invitations off (D42): B is told so, and nothing reaches A
      await setSwitch(a, 'privacy', 'invitations', false);
      await b.getByTestId('friends-back').click();
      await createRoom(b);
      await b.getByTestId('invite-friends-open').click();
      const inv = b.getByTestId('invite-friends');
      await inv.getByTestId(`friend-${nameA}`).getByTestId('invite-friend').click();
      await b.locator('[data-testid=toast][data-kind=error]').filter({ hasText: 'not taking invitations' }).waitFor({ timeout: 10_000 });
      if (await inv.getByTestId('invite-sent').count()) throw new Error('a refused invitation must not show as sent');
      const notesA = await notesOf(a);
      if (notesA.includes('roomInvite')) throw new Error('A has invitations off and must not get one');
      await inv.getByLabel('close').click();

      // 5. rankings off (D42): A's rank card and the rankings page say A is hidden
      await setSwitch(a, 'privacy', 'rankings', false);
      await a.locator('[data-testid=my-rank][data-hidden="1"]').waitFor({ timeout: 15_000 });
      await a.getByTestId('rankings-link').click();
      await a.getByTestId('rankings-hidden').waitFor({ timeout: 15_000 });
      await a.locator('[data-testid=leaderboard][data-loaded="1"]').waitFor({ timeout: 15_000 });
      await sleep(300);
      await a.screenshot({ path: path.join(OUT, 'rankings-hidden-ar.png') });
      await a.getByTestId('rankings-back').click();
      await a.getByTestId('dashboard').waitFor({ timeout: 15_000 });

      // 6. saved with the player (D43): a second device opens with A's switches and follows a change live
      const a2 = await a.context().newPage();
      await a2.goto(`${BASE}/?e2e=1&fast=1`);
      await a2.getByTestId('dashboard').waitFor({ timeout: 15_000 });
      await openTab(a2, 'privacy');
      const privacy: Record<string, boolean> = {};
      for (const k of ['onlineStatus', 'friendRequests', 'invitations', 'rankings']) privacy[k] = await isOn(a2, 'privacy', k);
      const want = { onlineStatus: true, friendRequests: true, invitations: false, rankings: false };
      if (JSON.stringify(privacy) !== JSON.stringify(want)) throw new Error(`the second device shows ${JSON.stringify(privacy)}`);
      await sleep(300);
      await a2.screenshot({ path: path.join(OUT, 'settings-privacy-ar.png') });
      await setSwitch(a, 'privacy', 'rankings', true);
      await a2.locator('[data-testid=set-privacy-rankings][data-checked=true]').waitFor({ timeout: 10_000 });
      await a2.getByTestId('settings-tab-notify').click();
      if (await isOn(a2, 'notify', 'popups')) throw new Error('pop-ups should still be off on the second device');
      // the Account tab (D43): my sign-in email and method, shown only to me, and a password reset link on request
      await a2.getByTestId('settings-tab-account').click();
      await a2.getByTestId('account-email').filter({ hasText: `quiet_${digits}@example.com` }).waitFor({ timeout: 10_000 });
      if ((await a2.getByTestId('account-method').getAttribute('data-method')) !== 'email') throw new Error('A signed up with an email and password');
      await a2.getByTestId('change-password').click();
      await a2.locator('[data-testid=toast][data-kind=info]').waitFor({ timeout: 10_000 });

      // the refused invitation is the only failed request
      const errs = [...aw.errors, ...bw.errors].filter((e) => !/GPU stall|THREE\.Clock|WebGL|status of 403/.test(e));
      if (errs.length) throw new Error(`page errors: ${errs.slice(0, 3).join(' | ')}`);
      for (const p of [a, b]) await p.context().close();
      return `requests off → no search result + "not taking requests" on the profile; pop-ups off → bell 2, no pop-up; online status off → offline, then online; invitations off → B told, A's notes: ${notesA.join(', ')}; rankings off → hidden note; second device: ${JSON.stringify(privacy)}, then rankings on live; Account tab: email, method, reset link sent`;
    });

    // Phase 6a — the phone app (browser build) and the web app in the same rooms
    await check(APP_CHECKS.match, async () => {
      const { page: app, watch: aw } = await newPage(browser, { mobile: true, lang: 'ar', quality: 'medium' });
      await appLogin(app, 'هاتف');
      const code = await createRoom(app);
      const dir = await app.evaluate(() => [document.documentElement.dir, document.documentElement.lang].join(' '));
      if (dir !== 'rtl ar') throw new Error(`the Arabic app should be right-to-left, got "${dir}"`);
      // the invite link the app copies is the web's /join/CODE (one server, one room)
      await app.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: APP });
      await app.getByTestId('copy-link').click();
      await app.locator('[data-testid=toast]').first().waitFor({ timeout: 10_000 });
      const invite = await app.evaluate(() => navigator.clipboard.readText());
      if (invite !== `${BASE}/join/${code}`) throw new Error(`invite link "${invite}"`);

      const { page: web, watch: ww } = await newPage(browser, { size: [900, 560] });
      await login(web, 'Web', new URL(invite).pathname);
      await web.getByTestId('lobby').waitFor({ timeout: 20_000 });
      await web.getByTestId('ready').click();
      const friendSeat = Number(
        await app
          .waitForFunction(() => String([0, 1, 2, 3].find((s) => document.querySelector(`[data-testid=seat-${s}]`)?.textContent?.includes('Web')) ?? ''), null, { timeout: 15_000 })
          .then((h: Page) => h.jsonValue()),
      );
      await app.getByTestId('fill-bots').click();
      await sleep(400);
      await app.screenshot({ path: path.join(OUT, 'app-lobby-ar.png') });
      await app.getByTestId('start').click();

      let shot = false;
      const end = Date.now() + 38 * 60_000; // ~30 rounds (MATCH_ROUNDS_NOTE)
      while (Date.now() < end) {
        const [ra, rw] = [await step(app), await step(web)];
        if (!shot && (await gameAttr(app))?.playable) {
          await sleep(300);
          await app.screenshot({ path: path.join(OUT, 'app-table-ar.png') });
          shot = true;
        }
        if (ra === 'end' && rw === 'end') break;
        if (ra === 'idle' && rw === 'idle') await sleep(80);
      }
      const outcome = (p: Page) => p.getByTestId('match-end').getAttribute('data-outcome', { timeout: 30_000 });
      const [mine, theirs] = [await outcome(app), await outcome(web)];
      const partners = friendSeat === 2;
      const expected: Record<string, string> = partners ? { win: 'win', loss: 'loss', tie: 'tie' } : { win: 'loss', loss: 'win', tie: 'tie' };
      if (!mine || expected[mine] !== theirs) throw new Error(`app ${mine}, web ${theirs} (web player in seat ${friendSeat})`);
      await sleep(500);
      await app.screenshot({ path: path.join(OUT, 'app-match-end-ar.png') });

      const [appAce, webAce] = [await aceCues(app), await aceCues(web)];
      if (aw.aceEvents < 1) throw new Error('the Ace of Hearts was never played?');
      if (appAce !== aw.aceEvents) throw new Error(`app: ${aw.aceEvents} Ace plays but ${appAce} Ace sounds`);
      if (webAce !== ww.aceEvents) throw new Error(`web: ${ww.aceEvents} Ace plays but ${webAce} Ace sounds`);
      const errs = [...aw.errors, ...ww.errors].filter((e) => !noise(e));
      if (errs.length) throw new Error(`page errors: ${errs.slice(0, 3).join(' | ')}`);
      for (const p of [app, web]) await p.context().close();
      return `room ${code}: Arabic app (rtl) copied ${invite}; web player joined (seat ${friendSeat}); match over — app ${mine}, web ${theirs}; Ace of Hearts ${aw.aceEvents}× → app ${appAce} sounds, web ${webAce}`;
    });

    await check(APP_CHECKS.host, async () => {
      const { page: app, watch: aw } = await newPage(browser, { mobile: true, lang: 'en', quality: 'low' });
      await appLogin(app, 'Host');
      const code = await createRoom(app);
      const { page: web, watch: ww } = await newPage(browser, { size: [800, 500] });
      await login(web, 'Friend', `/join/${code}`);
      await web.getByTestId('lobby').waitFor({ timeout: 20_000 });
      await web.getByTestId('ready').click();
      await app.getByTestId('fill-bots').click();
      await sleep(400);
      await app.getByTestId('start').click();
      await Promise.all([app, web].map((p) => p.getByTestId('sticker-button').waitFor({ timeout: 30_000 })));

      // a web spectator asks to watch; the app (owner) lets them in
      const { page: fan, watch: fw } = await newPage(browser, { size: [640, 400] });
      await login(fan, 'Fan', `/watch/${code}`);
      await fan.getByTestId('waiting-approval').waitFor({ timeout: 20_000 });
      await app.locator('[data-testid^=approve-]').first().click({ timeout: 20_000 });
      await fan.getByTestId('spectating').waitFor({ timeout: 20_000 });
      await fan.waitForFunction(() => (window.__l400Scene?.names('card-').length ?? 0) >= 13, null, { timeout: 30_000 });
      const faces = await fan.evaluate(() => window.__l400Scene?.names('card-').length ?? 0);

      // a sticker from the app: the web player and the spectator (after the delay) see and hear it
      await app.getByTestId('sticker-button').click();
      await app.getByTestId('send-s2').click();
      const sent = Date.now();
      const [, , fanAt] = await Promise.all([stickerSeen(app, 's2'), stickerSeen(web, 's2'), stickerSeen(fan, 's2')]);
      if (fanAt - sent < 2000) throw new Error(`the spectator got the sticker after ${fanAt - sent} ms — expected the 3 s delay`);
      await sleep(800);
      for (const [who, p] of [['app', app], ['web', web], ['spectator', fan]] as const) {
        if (!(await stickerCues(p)).includes('sticker:s2')) throw new Error(`${who} never heard the sticker`);
      }

      // a trick, then the app restarts the match for everyone (D28)
      const end = Date.now() + 4 * 60_000;
      while (Date.now() < end && (await appTricks(app)) < 1) {
        await step(app);
        await step(web);
      }
      if ((await appTricks(app)) < 1) throw new Error('no trick was won before restarting');
      if (await web.getByTestId('restart').count()) throw new Error('only the host may see the restart button');
      await app.getByTestId('restart').click();
      await app.getByTestId('confirm-restart').click();
      for (const p of [app, web]) await p.getByTestId('banner').filter({ hasText: 'Host restarted the match' }).waitFor({ timeout: 10_000 });
      const pill = await app.getByTestId('score-pill').evaluate((el: Element) => ['round', 'a', 'b'].map((k) => el.getAttribute(`data-${k}`)).join(' '));
      if (pill !== '1 0 0') throw new Error(`app: expected round 1, 0:0 — got ${pill}`);
      if ((await appTricks(app)) !== 0) throw new Error('app: tricks should be back to 0');
      const webScore = await web.locator('header').textContent();
      if (!/Round 1\s*0\s*:\s*0/.test(webScore ?? '')) throw new Error(`web: expected "Round 1 0 : 0", got "${webScore}"`);
      const g = await gameAttr(app);
      if (g?.phase !== 'dealing' || g.candeal !== '1') throw new Error(`the app's host should deal first, got ${JSON.stringify(g)}`);
      await sleep(300);
      await app.screenshot({ path: path.join(OUT, 'app-restart.png') });
      const errs = [...aw.errors, ...ww.errors, ...fw.errors].filter((e) => !noise(e));
      if (errs.length) throw new Error(`page errors: ${errs.slice(0, 3).join(' | ')}`);
      for (const p of [app, web, fan]) await p.context().close();
      return `web spectator approved from the app (saw ${faces} face-up cards); app sticker seen and heard by the web player and the spectator (${((fanAt - sent) / 1000).toFixed(1)} s later); restart → both at round 1, 0:0, host deals`;
    });
    await check(APP_CHECKS.accounts, async () => {
      const stamp = Date.now().toString(36);
      const email = `app_${stamp}@example.com`;
      const { page: a, watch: aw } = await newPage(browser, { mobile: true, lang: 'ar' });

      // 1. sign up in the Arabic app and choose an Arabic username (D31, D49)
      await a.goto(`${APP}/?e2e=1&fast=1`);
      await a.getByTestId('account-panel').waitFor({ timeout: 20_000 });
      await a.screenshot({ path: path.join(OUT, 'app-welcome-ar.png') });
      await a.getByTestId('mode-signup').click();
      await a.getByTestId('email-input').fill(email);
      await a.getByTestId('password-input').fill('long-enough-6');
      await a.getByTestId('account-submit').click();
      await a.getByTestId('choose-username').waitFor({ timeout: 15_000 });
      const username = `لاعب_${stamp}`.slice(0, 20);
      await a.getByTestId('username-input').fill(username);
      await a.getByTestId('username-save').click();
      await a.getByTestId('dashboard').waitFor({ timeout: 15_000 });
      if (!plain(await a.getByTestId('dashboard-name').textContent()).includes(username)) throw new Error('home should greet the new username');
      for (const id of ['friends-card', 'ranking-card', 'recent-matches', 'bell']) await a.getByTestId(id).waitFor({ timeout: 10_000 });
      if (await a.getByTestId('create-account-banner').count()) throw new Error('an account should not see the create-account banner');

      // 2. profile: a character, then a photo from the picker — cropped square, 256 px JPEG (D33, D50)
      await a.getByTestId('profile-card').click();
      await a.getByTestId('profile').waitFor();
      await a.getByTestId('edit-profile').click();
      await a.getByTestId('preset-cedar').click();
      await a.waitForFunction(() => document.querySelector('[data-testid=profile] [data-avatar="preset:cedar"]') !== null, null, { timeout: 10_000 });
      const picture = await a.screenshot({ clip: { x: 0, y: 0, width: 90, height: 60 } }); // a wide PNG
      const chooser = a.waitForEvent('filechooser', { timeout: 10_000 });
      await a.getByTestId('upload-photo').click();
      await (await chooser).setFiles({ name: 'me.png', mimeType: 'image/png', buffer: picture });
      await a.waitForFunction(() => document.querySelector('[data-testid=profile] [data-avatar^="photo:"]') !== null, null, { timeout: 15_000 });
      const me = (await sessionOf(a)).user;
      const photo = await fetch(`http://127.0.0.1:${API}/photos/${me.id}?v=${me.avatar?.split(':')[1]}`);
      const bytes = Buffer.from(await photo.arrayBuffer());
      const size = jpegSize(bytes);
      if (photo.headers.get('content-type') !== 'image/jpeg' || size?.join('x') !== '256x256') throw new Error(`photo: ${photo.headers.get('content-type')} ${size?.join('x')}`);

      // 3. rename: the profile follows the new name to its new address, still mine
      const renamed = `ر_${stamp}`.slice(0, 20);
      await a.getByTestId('username-input').fill(renamed);
      await a.getByTestId('username-save').click();
      await a.waitForURL((u: URL) => decodeURIComponent(u.pathname) === `/u/${renamed}`, { timeout: 10_000 });
      await a.waitForFunction((n: string) => document.querySelector('[data-testid=profile-name]')?.textContent === n, renamed, { timeout: 10_000 });
      if (!(await a.getByTestId('edit-profile').count())) throw new Error('after a rename the profile should still be editable');

      // 4. badges (D39): all of them, none unlocked yet; a tap tells what one takes
      const tiles = await a.locator('[data-testid^="ach-"][data-unlocked]').count();
      const count = plain(await a.getByTestId('achievements-count').textContent());
      if (tiles < 20 || !count.startsWith('0 /')) throw new Error(`badges: ${tiles} tiles, "${count}"`);
      await a.locator('[data-testid^="ach-"][data-unlocked]').first().click();
      await a.getByTestId('ach-detail').waitFor({ timeout: 10_000 });
      await a.getByTestId('ach-detail').getByLabel('close').click();
      await sleep(400);
      await a.screenshot({ path: path.join(OUT, 'app-profile-ar.png') });

      // 5. the four settings tabs; notifications and privacy are saved with the player (D41–D43)
      await a.getByTestId('profile-back').click();
      await a.getByTestId('dashboard').waitFor();
      await a.getByTestId('open-settings').click();
      for (const tab of ['general', 'notify', 'privacy', 'account']) {
        await a.getByTestId(`settings-tab-${tab}`).click();
        await a.locator(`[data-testid=settings-tab-${tab}][data-selected=true]`).waitFor({ timeout: 5_000 });
        await a.getByTestId(`settings-panel-${tab}`).waitFor({ timeout: 5_000 });
      }
      await a.getByTestId('settings-tab-notify').click();
      await a.locator('[data-testid=settings-notify][data-loaded=true]').waitFor({ timeout: 10_000 });
      await a.getByTestId('set-notify-popups-switch').click();
      await a.locator('[data-testid=set-notify-popups][data-checked=false]').waitFor({ timeout: 10_000 });
      if ((await serverSettings(a)).notify.popups !== false) throw new Error('pop-ups off was not saved on the server');
      await a.getByTestId('set-notify-popups-switch').click();
      await a.getByTestId('settings-tab-privacy').click();
      await a.locator('[data-testid=settings-privacy][data-loaded=true]').waitFor({ timeout: 10_000 });
      await a.getByTestId('set-privacy-rankings-switch').click();
      await a.locator('[data-testid=set-privacy-rankings][data-checked=false]').waitFor({ timeout: 10_000 });
      if ((await serverSettings(a)).privacy.rankings !== false) throw new Error('hiding from the rankings was not saved on the server');
      await sleep(300);
      // on or off, each switch's knob stays inside its track (react-native-web has to know the page is right-to-left)
      const strayKnobs = await a.evaluate(() =>
        [...document.querySelectorAll('[data-testid$="-switch"]')].flatMap((el) => {
          const track = el.getBoundingClientRect();
          const knob = el.children[1]?.getBoundingClientRect();
          return !knob || knob.left < track.left - 1 || knob.right > track.right + 1 ? [el.getAttribute('data-testid')] : [];
        }),
      );
      if (strayKnobs.length) throw new Error(`switch knobs outside their tracks: ${strayKnobs.join(', ')}`);
      await a.screenshot({ path: path.join(OUT, 'app-settings-privacy-ar.png') });
      await a.getByTestId('set-privacy-rankings-switch').click();
      await a.locator('[data-testid=set-privacy-rankings][data-checked=true]').waitFor({ timeout: 10_000 });
      const saved = await serverSettings(a);
      if (!saved.notify.popups || !saved.privacy.rankings) throw new Error(`switching back on was not saved: ${JSON.stringify(saved)}`);
      await a.getByTestId('settings-tab-account').click();
      await a.getByTestId('account-email').filter({ hasText: email }).waitFor({ timeout: 10_000 });
      await a.locator('[data-testid=account-method][data-method=email]').waitFor();
      await a.getByTestId('change-password').waitFor();

      // 6. sign out, then sign in again with the password
      await a.getByTestId('sign-out').click();
      await a.getByTestId('account-panel').waitFor({ timeout: 15_000 });
      await a.getByTestId('email-input').fill(email);
      await a.getByTestId('password-input').fill('long-enough-6');
      await a.getByTestId('account-submit').click();
      await a.getByTestId('dashboard').waitFor({ timeout: 15_000 });
      if (!plain(await a.getByTestId('dashboard-name').textContent()).includes(renamed)) throw new Error('signed back in as someone else');
      await a.locator('[data-testid=profile-card] [data-avatar^="photo:"]').waitFor({ timeout: 10_000 });

      // 7. Google: its sign-in page (the test stand-in) → back into the app with a one-time code (PKCE) → username
      await a.getByTestId('open-settings').click();
      await a.getByTestId('settings-tab-account').click();
      await a.getByTestId('sign-out').click();
      await a.getByTestId('oauth-google').click();
      await a.waitForURL((u: URL) => u.pathname === '/auth/v1/authorize' && u.searchParams.get('provider') === 'google' && u.searchParams.get('code_challenge_method') === 's256', { timeout: 10_000 });
      const back = new URL(a.url()).searchParams.get('redirect_to');
      if (back !== `${APP}/auth/callback`) throw new Error(`Google should come back to ${APP}/auth/callback, not ${back}`);
      await a.getByTestId('fake-email').fill(`g_${stamp}@example.com`);
      await a.getByTestId('fake-continue').click();
      await a.getByTestId('choose-username').waitFor({ timeout: 20_000 });
      await a.getByTestId('username-input').fill(`g_${stamp}`.slice(0, 20));
      await a.getByTestId('username-save').click();
      await a.getByTestId('dashboard').waitFor({ timeout: 15_000 });
      await a.getByTestId('open-settings').click();
      await a.getByTestId('settings-tab-account').click();
      await a.locator('[data-testid=account-method][data-method=google]').waitFor({ timeout: 10_000 });
      if (await a.getByTestId('change-password').count()) throw new Error('a Google account has no password to change');

      const errs = aw.errors.filter((e) => !noise(e) && !/404/.test(e));
      if (errs.length) throw new Error(`page errors: ${errs.slice(0, 3).join(' | ')}`);
      await a.context().close();
      return `«${username}» → renamed «${renamed}»; preset + photo (${bytes.length} B JPEG, ${size?.join('×')}); ${tiles} badges; settings saved on the server and back; sign out/in; Google → /auth/callback → username → method google`;
    });

    await check(APP_CHECKS.social, async () => {
      const digits = String(Date.now()).slice(-6);
      const appUser = `هاتف_${digits}`;
      const webUser = `web_${digits}`;
      const { page: a, watch: aw } = await newPage(browser, { mobile: true, lang: 'ar' });
      const { page: b, watch: bw } = await newPage(browser, { size: [1100, 760] });
      await appSignUp(a, `phone_${digits}@example.com`, appUser);
      await signUp(b, `web_${digits}@example.com`, webUser);

      // 1. the web player finds the app player and asks; the app gets a live pop-up and the bell (welcome + request)
      await b.getByTestId('find-friends').click();
      await b.getByTestId('friend-search').fill(appUser);
      const row = b.getByTestId('search-results').getByTestId(`friend-${appUser}`);
      await row.waitFor({ timeout: 10_000 });
      await row.getByTestId('add-friend').click();
      const request = a.locator('[data-testid=note-popup][data-kind=friendRequest]');
      await request.waitFor({ timeout: 15_000 });
      await a.getByTestId('bell-count').filter({ hasText: '2' }).waitFor({ timeout: 10_000 });
      await sleep(600);
      await a.screenshot({ path: path.join(OUT, 'app-friend-request-ar.png') });
      await request.getByTestId('note-accept').click();
      await b.locator('[data-testid=note-popup][data-kind=friendAccepted]').waitFor({ timeout: 15_000 });

      // 2. both see each other online (D35); the app's friends page
      await b.getByTestId('tab-friends').click();
      await waitStatus(b, appUser, 'online');
      await a.getByTestId('friends-all').click();
      await a.getByTestId('friends-page').waitFor();
      await waitStatus(a, webUser, 'online');
      await a.screenshot({ path: path.join(OUT, 'app-friends-ar.png') });

      // 3. the app hosts and invites the web friend (D36); the web player joins from the pop-up
      await a.getByTestId('friends-back').click();
      const code = await createRoom(a);
      await waitStatus(b, appUser, 'lobby');
      await a.getByTestId('invite-friends-open').click();
      const inv = a.getByTestId('invite-friends');
      await inv.getByTestId(`friend-${webUser}`).getByTestId('invite-friend').click();
      await inv.getByTestId(`friend-${webUser}`).getByTestId('invite-sent').waitFor({ timeout: 10_000 });
      const invite = b.locator('[data-testid=note-popup][data-kind=roomInvite]');
      await invite.waitFor({ timeout: 15_000 });
      await invite.getByTestId('note-join').click();
      await b.getByTestId('lobby').waitFor({ timeout: 20_000 });
      if (!b.url().includes(`/room/${code}`)) throw new Error(`the web player should be seated in ${code}, got ${b.url()}`);
      await inv.getByLabel('close').click();
      await a.waitForFunction((n: string) => [0, 1, 2, 3].some((s) => document.querySelector(`[data-testid=seat-${s}]`)?.textContent?.includes(n)), webUser, { timeout: 15_000 });

      // 4. the other way: both leave; the web player hosts and invites the app, which joins from its pop-up
      await b.getByTestId('lobby-leave').click();
      await b.getByTestId('confirm-leave-lobby').click();
      await b.getByTestId('dashboard').waitFor({ timeout: 15_000 });
      await a.getByTestId('lobby-leave').click();
      await a.getByTestId('confirm-leave-lobby').click();
      await a.getByTestId('dashboard').waitFor({ timeout: 15_000 });
      const code2 = await createRoom(b);
      await b.getByTestId('invite-friends-open').click();
      await b.getByTestId('invite-friends').getByTestId(`friend-${appUser}`).getByTestId('invite-friend').click();
      const appInvite = a.locator('[data-testid=note-popup][data-kind=roomInvite]');
      await appInvite.waitFor({ timeout: 15_000 });
      await appInvite.getByTestId('note-join').click();
      await a.getByTestId('lobby').waitFor({ timeout: 20_000 });
      if (!a.url().includes(`/room/${code2}`)) throw new Error(`the app should be seated in ${code2}, got ${a.url()}`);
      await sleep(400);
      await a.screenshot({ path: path.join(OUT, 'app-invited-lobby-ar.png') });

      // 5. rankings (D38): periods and the friends board; nobody has a ranked win yet
      await a.getByTestId('lobby-leave').click();
      await a.getByTestId('confirm-leave-lobby').click();
      await a.getByTestId('dashboard').waitFor({ timeout: 15_000 });
      await a.getByTestId('rankings-link').click();
      await a.locator('[data-testid=leaderboard][data-loaded="1"][data-period=week][data-scope=all]').waitFor({ timeout: 10_000 });
      await a.getByTestId('period-month').click();
      await a.locator('[data-testid=leaderboard][data-loaded="1"][data-period=month]').waitFor({ timeout: 10_000 });
      await a.getByTestId('scope-friends').click();
      await a.locator('[data-testid=leaderboard][data-loaded="1"][data-period=month][data-scope=friends]').waitFor({ timeout: 10_000 });
      const meRanked = await a.locator('[data-testid=rank-row][data-me="1"]').count();
      if (meRanked) throw new Error('a player with no ranked wins should not be on the board');
      await a.screenshot({ path: path.join(OUT, 'app-rankings-ar.png') });

      const errs = [...aw.errors, ...bw.errors].filter((e) => !noise(e));
      if (errs.length) throw new Error(`page errors: ${errs.slice(0, 3).join(' | ')}`);
      for (const p of [a, b]) await p.context().close();
      return `web «${webUser}» → request → app pop-up + bell 2 → accepted; both online; app invites → web seated in ${code}; web invites → app seated in ${code2}; app rankings week/month, friends`;
    });

    // Phase 6c — three kinds of screen at one table (real phones: docs/SETUP-MOBILE.md §7)
    await check(APP_CHECKS.three, async () => {
      // the web serves its service worker (D53) and the files that let invitation links open the apps (D52)
      const sw = await fetch(`${BASE}/sw.js`);
      if (!sw.ok || !/javascript/.test(sw.headers.get('content-type') ?? '') || !(await sw.text()).includes('notificationclick')) throw new Error('/sw.js is not served');
      const links = await fetch(`${BASE}/.well-known/assetlinks.json`);
      const android = (await links.json()) as { target: { package_name: string; sha256_cert_fingerprints: string[] } }[];
      if (android[0]?.target.package_name !== 'com.lebanese400.app' || android[0].target.sha256_cert_fingerprints[0] !== LINK_ENV.ANDROID_CERT_SHA256) {
        throw new Error(`assetlinks.json: ${JSON.stringify(android)}`);
      }
      const aasa = await fetch(`${BASE}/.well-known/apple-app-site-association`);
      if (!/json/.test(aasa.headers.get('content-type') ?? '')) throw new Error(`the Apple file is served as ${aasa.headers.get('content-type')}`);
      const apple = (await aasa.json()) as { applinks: { details: { appIDs: string[]; components: { '/': string }[] }[] } };
      const detail = apple.applinks.details[0];
      if (detail?.appIDs[0] !== `${LINK_ENV.APPLE_TEAM_ID}.com.lebanese400.app` || detail.components.map((c) => c['/']).join(' ') !== '/join/* /watch/*') {
        throw new Error(`apple-app-site-association: ${JSON.stringify(apple)}`);
      }

      const { page: web, watch: ww } = await newPage(browser, { size: [1100, 700] });
      const { page: droid, watch: dw } = await newPage(browser, { device: 'Pixel 7', lang: 'ar' });
      const { page: ios, watch: iw } = await newPage(browser, { mobile: true, lang: 'en' });
      await login(web, 'Desk');
      const code = await createRoom(web);
      // Android: signed in, then the invitation link's path (what the app opens when the link is tapped)
      await appLogin(droid, 'أندرويد');
      await droid.getByTestId('code-input').waitFor({ timeout: 20_000 });
      await droid.goto(`${APP}/join/${code}?e2e=1&fast=1`);
      await droid.getByTestId('lobby').waitFor({ timeout: 20_000 });
      // iPhone: types the room code on the home screen
      await appLogin(ios, 'iPhone');
      await ios.getByTestId('code-input').fill(code);
      await ios.getByTestId('join-code').click();
      await ios.getByTestId('lobby').waitFor({ timeout: 20_000 });
      for (const p of [droid, ios]) await p.getByTestId('ready').click();
      const seatOf = async (name: string) =>
        Number(
          await web
            .waitForFunction((n: string) => String([0, 1, 2, 3].find((s) => document.querySelector(`[data-testid=seat-${s}]`)?.textContent?.includes(n)) ?? ''), name, { timeout: 15_000 })
            .then((h: Page) => h.jsonValue()),
        );
      const seats = { web: await seatOf('Desk'), droid: await seatOf('أندرويد'), ios: await seatOf('iPhone') };
      await web.getByTestId('fill-bots').click();
      await sleep(400);
      await web.getByTestId('start').click();

      const shots = new Set<string>();
      const end = Date.now() + 38 * 60_000; // ~30 rounds (MATCH_ROUNDS_NOTE)
      while (Date.now() < end) {
        const r = [await step(web), await step(droid), await step(ios)];
        for (const [p, name] of [[droid, 'app-three-android-ar.png'], [ios, 'app-three-iphone.png'], [web, 'app-three-web.png']] as [Page, string][]) {
          if (!shots.has(name) && (await gameAttr(p))?.playable) {
            await sleep(300);
            await p.screenshot({ path: path.join(OUT, name) });
            shots.add(name);
          }
        }
        if (r.every((x) => x === 'end')) break;
        if (r.every((x) => x === 'idle')) await sleep(80);
      }
      // every screen agrees: the same team wins (seats 0 and 2 against 1 and 3)
      const outcome = (p: Page) => p.getByTestId('match-end').getAttribute('data-outcome', { timeout: 30_000 });
      const got = { web: await outcome(web), droid: await outcome(droid), ios: await outcome(ios) };
      const flip: Record<string, string> = { win: 'loss', loss: 'win', tie: 'tie' };
      const relative = (who: keyof typeof seats) => (seats[who] % 2 === seats.web % 2 ? got[who] : flip[got[who] ?? '']);
      if (!got.web || relative('droid') !== got.web || relative('ios') !== got.web) throw new Error(`outcomes ${JSON.stringify(got)} for seats ${JSON.stringify(seats)}`);
      const aces = { web: [await aceCues(web), ww.aceEvents], droid: [await aceCues(droid), dw.aceEvents], ios: [await aceCues(ios), iw.aceEvents] };
      for (const [who, [cues, plays]] of Object.entries(aces)) if (cues !== plays) throw new Error(`${who}: ${plays} Ace plays but ${cues} Ace sounds`);

      // push (D53): the browser has its own switch in Settings → Notifications; the app's browser build has none (phones only)
      await web.goto(`${BASE}/`);
      await web.getByTestId('open-settings').click();
      await web.getByTestId('settings-tab-notify').click();
      await web.getByTestId('set-push-device').waitFor({ timeout: 10_000 });
      await ios.goto(`${APP}/?e2e=1&fast=1`);
      await ios.getByTestId('open-settings').click();
      await ios.getByTestId('settings-tab-notify').click();
      await ios.getByTestId('settings-panel-notify').waitFor({ timeout: 10_000 });
      if (await ios.getByTestId('set-push-device').count()) throw new Error('the browser build of the app should not offer phone push');

      const errs = [...ww.errors, ...dw.errors, ...iw.errors].filter((e) => !noise(e));
      if (errs.length) throw new Error(`page errors: ${errs.slice(0, 3).join(' | ')}`);
      for (const p of [web, droid, ios]) await p.context().close();
      return `sw.js + assetlinks.json + apple-app-site-association served; room ${code}: web seat ${seats.web}, Android app (Arabic, link) seat ${seats.droid}, iPhone app (code) seat ${seats.ios}; match over — web ${got.web}, Android ${got.droid}, iPhone ${got.ios}; Ace sounds match plays on all three; browser push switch shown, none in the app's browser build`;
    });
  } finally {
    await browser.close();
    shutdown();
  }
  const failed = results.filter((r) => !r.ok);
  if (process.env.E2E_DEBUG) console.log(`\ntest players' choices: ${choices.bot} as the bots would, ${choices.random} default or random (no usable game state)`);
  console.log(`\n${results.length - failed.length}/${results.length} passed. Output: ${OUT}`);
  process.exit(failed.length ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  shutdown();
  process.exit(1);
});
