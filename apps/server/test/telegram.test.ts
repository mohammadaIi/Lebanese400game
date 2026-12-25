/**
 * D58, D61 — the Telegram bot: what it answers, the webhook's secret, and what it tells Telegram on start
 * (against a stand-in for Telegram's API).
 */
import { createServer as createHttpServer, type Server as HttpServer } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createServer, type GameServer } from '../src/app';
import { loadConfig } from '../src/config';
import { MemoryMatchRepository } from '../src/db/repository';
import { botReply, sameSecret, type TelegramUpdate, webhookSecret, WEBHOOK_PATH } from '../src/telegram/TelegramBot';

const TOKEN = '123456789:AAHdqTcvCH1vGWJxfSeofSAs0K5PALDsaw_';
const WEB = 'https://l400.pages.dev';
const links = { web: WEB, apk: null };

const msg = (text: string, o: { type?: string; lang?: string } = {}): TelegramUpdate => ({
  message: { chat: { id: 42, type: o.type ?? 'private' }, text, from: { language_code: o.lang ?? 'en' } },
});

describe('what the bot answers', () => {
  it('/start in a private chat: the welcome, Play inside Telegram, the browser link; Arabic for Arabic phones', () => {
    const en = botReply(msg('/start'), links)!;
    expect(en.chat_id).toBe(42);
    expect(en.text).toContain('Lebanese 400');
    expect(en.reply_markup?.inline_keyboard).toEqual([[{ text: '▶️ Play', web_app: { url: WEB } }], [{ text: '🌐 Open in browser', url: WEB }]]);
    const ar = botReply(msg('/start', { lang: 'ar-LB' }), links)!;
    expect(ar.text).toContain('٤٠٠ اللبنانية');
    expect(ar.reply_markup?.inline_keyboard[0]![0]).toEqual({ text: '▶️ العب', web_app: { url: WEB } });
    // with a download link, the Android button too
    const withApk = botReply(msg('/play'), { web: WEB, apk: 'https://github.com/o/r/releases/latest' })!;
    expect(withApk.reply_markup?.inline_keyboard.at(-1)).toEqual([{ text: '🤖 Android app', url: 'https://github.com/o/r/releases/latest' }]);
  });

  it('room links from the game: join_ and watch_ open that room; a wrong code gets the welcome', () => {
    const join = botReply(msg('/start join_k7qx2m'), links)!;
    expect(join.text).toBe('Room K7QX2M: tap below to join.');
    expect(join.reply_markup?.inline_keyboard).toEqual([[{ text: '▶️ Join room K7QX2M', web_app: { url: `${WEB}/join/K7QX2M` } }]]);
    const watch = botReply(msg('/start watch_K7QX2M', { lang: 'ar' }), links)!;
    expect(watch.reply_markup?.inline_keyboard[0]![0]).toEqual({ text: '👀 تفرّج', web_app: { url: `${WEB}/watch/K7QX2M` } });
    // I and O are not in room codes
    expect(botReply(msg('/start join_IIOO11'), links)!.text).toContain('Lebanese 400');
  });

  it('groups: commands only, and ordinary links (Telegram allows in-app buttons in private chats only)', () => {
    expect(botReply(msg('hello everyone', { type: 'group' }), links)).toBeNull();
    expect(botReply(msg('/unknown', { type: 'supergroup' }), links)).toBeNull();
    const play = botReply(msg('/play@Lebanese400Bot', { type: 'group' }), links)!;
    expect(play.reply_markup?.inline_keyboard).toEqual([[{ text: '▶️ Play', url: WEB }]]);
  });

  it('other messages, /android, /help; a web address without https gets plain links', () => {
    expect(botReply(msg('hi'), links)!.text).toContain('Lebanese 400');
    expect(botReply(msg('/android'), links)!.text).toContain('coming soon');
    expect(botReply(msg('/android'), { web: WEB, apk: 'https://x.test/app.apk' })!.reply_markup?.inline_keyboard).toEqual([[{ text: '🤖 Android app', url: 'https://x.test/app.apk' }]]);
    expect(botReply(msg('/help'), links)!.text).toContain('/android');
    expect(botReply(msg('/play'), { web: 'http://localhost:5173', apk: null })!.reply_markup?.inline_keyboard[0]).toEqual([{ text: '▶️ Play', url: 'http://localhost:5173' }]);
    expect(botReply({}, links)).toBeNull();
    expect(botReply({ message: { chat: { id: 1, type: 'private' } } }, links)).toBeNull(); // a photo, a sticker…
  });

  it('the webhook secret comes from the token and is compared safely', () => {
    const s = webhookSecret(TOKEN);
    expect(s).toMatch(/^[0-9a-f]{64}$/);
    expect(webhookSecret(TOKEN)).toBe(s);
    expect(webhookSecret(`${TOKEN}x`)).not.toBe(s);
    expect(sameSecret(s, s)).toBe(true);
    expect(sameSecret(undefined, s)).toBe(false);
    expect(sameSecret(`${s.slice(0, -1)}0`, s)).toBe(s.endsWith('0'));
  });
});

describe('config', () => {
  const base = { NODE_ENV: 'test', JWT_SECRET: 'j'.repeat(40) } as const;
  it('off without a token; a token that looks wrong is refused; Render gives the server address', () => {
    expect(loadConfig(base).telegram).toBeNull();
    expect(() => loadConfig({ ...base, TELEGRAM_BOT_TOKEN: 'not-a-token' })).toThrow(/BotFather/);
    const onRender = loadConfig({ ...base, TELEGRAM_BOT_TOKEN: TOKEN, RENDER_EXTERNAL_URL: 'https://l400.onrender.com/', PUBLIC_WEB_URL: WEB });
    expect(onRender.telegram).toEqual({ token: TOKEN, apiUrl: 'https://api.telegram.org', serverUrl: 'https://l400.onrender.com', apkUrl: null });
    expect(onRender.warnings.filter((w) => /TELEGRAM|Telegram/.test(w))).toEqual([]);
    const local = loadConfig({ ...base, TELEGRAM_BOT_TOKEN: TOKEN });
    expect(local.telegram?.serverUrl).toBeNull();
    expect(local.warnings.join(' ')).toMatch(/PUBLIC_SERVER_URL/);
  });
});

describe('the webhook and the start-up calls', () => {
  let srv: GameServer;
  let url: string;
  let tg: HttpServer;
  const calls: { path: string; body: Record<string, unknown> }[] = [];

  beforeAll(async () => {
    tg = createHttpServer((req, res) => {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        calls.push({ path: req.url ?? '', body: JSON.parse(body || '{}') as Record<string, unknown> });
        res.writeHead(200, { 'content-type': 'application/json' }).end('{"ok":true,"result":true}');
      });
    });
    await new Promise<void>((r) => tg.listen(0, '127.0.0.1', () => r()));
    const addr = tg.address() as { port: number };
    srv = await createServer({
      config: loadConfig({
        NODE_ENV: 'test',
        PORT: '0',
        HOST: '127.0.0.1',
        LOG_LEVEL: 'silent',
        JWT_SECRET: 'j'.repeat(40),
        PUBLIC_WEB_URL: WEB,
        TELEGRAM_BOT_TOKEN: TOKEN,
        PUBLIC_SERVER_URL: 'https://api.l400.test',
        TELEGRAM_API_URL: `http://127.0.0.1:${addr.port}`,
      }),
      repo: new MemoryMatchRepository(),
    });
    url = `http://127.0.0.1:${await srv.listen()}`;
  });
  afterAll(async () => {
    await srv.close();
    await new Promise<void>((r) => tg.close(() => r()));
  });

  it('on start: the webhook with its secret, commands and descriptions in English and Arabic, the menu button', async () => {
    const until = Date.now() + 5_000;
    while (!calls.some((c) => c.path.endsWith('/setChatMenuButton')) && Date.now() < until) await new Promise((r) => setTimeout(r, 20));
    const methods = calls.map((c) => c.path.replace(`/bot${TOKEN}/`, ''));
    expect(methods).toEqual(['setWebhook', 'setMyCommands', 'setMyDescription', 'setMyShortDescription', 'setMyCommands', 'setMyDescription', 'setMyShortDescription', 'setChatMenuButton']);
    expect(calls[0]!.body).toEqual({ url: `https://api.l400.test${WEBHOOK_PATH}`, secret_token: webhookSecret(TOKEN), allowed_updates: ['message'] });
    expect(calls[1]!.body.language_code).toBeUndefined();
    expect(calls[4]!.body.language_code).toBe('ar');
    expect((calls[4]!.body.commands as { command: string }[]).map((c) => c.command)).toEqual(['play', 'android', 'help']);
    expect(calls[7]!.body).toEqual({ menu_button: { type: 'web_app', text: '▶️ 400', web_app: { url: WEB } } });
  });

  it('only Telegram may post: the secret header; the reply comes back in the response', async () => {
    const post = (body: unknown, secret?: string) =>
      fetch(`${url}${WEBHOOK_PATH}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(secret && { 'x-telegram-bot-api-secret-token': secret }) }, body: JSON.stringify(body) });
    expect((await post({ update_id: 1, ...msg('/start') })).status).toBe(401);
    expect((await post({ update_id: 1, ...msg('/start') }, 'wrong')).status).toBe(401);
    const ok = await post({ update_id: 2, ...msg('/start join_K7QX2M') }, webhookSecret(TOKEN));
    expect(ok.status).toBe(200);
    const answer = (await ok.json()) as { method: string; chat_id: number; reply_markup: unknown };
    expect(answer).toMatchObject({ method: 'sendMessage', chat_id: 42 });
    expect(answer.reply_markup).toEqual({ inline_keyboard: [[{ text: '▶️ Join room K7QX2M', web_app: { url: `${WEB}/join/K7QX2M` } }]] });
    // something the bot does not read is still accepted (or Telegram would keep sending it)
    const other = await post({ update_id: 3, callback_query: { id: 'x' } }, webhookSecret(TOKEN));
    expect(other.status).toBe(200);
    expect(await other.json()).toEqual({});
  });
});
