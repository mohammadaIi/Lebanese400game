/**
 * D58, D61 — the Telegram bot: it gives the game's link and opens the game inside Telegram (a Mini App).
 * - Telegram sends each message to the server (a webhook), which also wakes a sleeping free server (D59).
 * - The answer goes back in the webhook's own response, so a reply needs no extra call.
 * - On start the server tells Telegram where to send messages, the commands, the descriptions and
 *   the menu button that opens the game.
 * The token is the owner's secret: it is never logged.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';
import { RoomCodeSchema } from '@l400/shared';
import { z } from 'zod';

export interface BotLinks {
  /** The web game (https: Telegram opens only https pages inside the app). */
  web: string;
  /** The Android app's download page or file (D59), if there is one yet. */
  apk: string | null;
}

type Lang = 'ar' | 'en';

const TEXTS = {
  en: {
    welcome:
      '🃏 Lebanese 400 — the classic Lebanese card game, online with friends.\n\nTap «Play» to start right here in Telegram, or open it in your browser. No download needed.',
    play: '▶️ Play',
    browser: '🌐 Open in browser',
    android: '🤖 Android app',
    room: (code: string) => `Room ${code}: tap below to join.`,
    watch: (code: string) => `The match in room ${code}: tap below to watch.`,
    joinButton: (code: string) => `▶️ Join room ${code}`,
    watchButton: '👀 Watch',
    apk: 'The Android app (APK). The first time, Android asks you to allow installing apps from this source.',
    apkSoon: 'The Android app is coming soon. Meanwhile, play here in Telegram or in your browser.',
    help: 'Commands:\n/play — open the game\n/android — the Android app\n/help — this message\n\nIn the game, create a room and send its invitation link to your friends.',
    commands: { play: 'Open the game', android: 'The Android app', help: 'Help' },
    description: 'Play Lebanese 400, the classic Lebanese card game, online with friends — right here in Telegram or in your browser.',
    short: 'The classic Lebanese card game, online with friends.',
  },
  ar: {
    welcome: '🃏 ٤٠٠ اللبنانية — لعبة الورق اللبنانية الأصيلة، أونلاين مع أصحابك.\n\nاضغط «العب» لتبدأ هنا في تيليغرام، أو افتحها في المتصفح. بدون تحميل.',
    play: '▶️ العب',
    browser: '🌐 افتح في المتصفح',
    android: '🤖 تطبيق أندرويد',
    room: (code: string) => `الغرفة ${code}: اضغط تحت لتنضم.`,
    watch: (code: string) => `المباراة في الغرفة ${code}: اضغط تحت لتتفرج.`,
    joinButton: (code: string) => `▶️ انضم إلى الغرفة ${code}`,
    watchButton: '👀 تفرّج',
    apk: 'تطبيق أندرويد (APK). في أول مرة يطلب منك أندرويد السماح بتثبيت التطبيقات من هذا المصدر.',
    apkSoon: 'تطبيق أندرويد قريبًا. حاليًا، العب هنا في تيليغرام أو في المتصفح.',
    help: 'الأوامر:\n/play — افتح اللعبة\n/android — تطبيق أندرويد\n/help — هذه الرسالة\n\nفي اللعبة، أنشئ غرفة وابعث رابط الدعوة لأصحابك.',
    commands: { play: 'افتح اللعبة', android: 'تطبيق أندرويد', help: 'مساعدة' },
    description: 'العب ٤٠٠ اللبنانية، لعبة الورق اللبنانية الأصيلة، أونلاين مع أصحابك — هنا في تيليغرام أو في المتصفح.',
    short: 'لعبة الورق اللبنانية الأصيلة، أونلاين مع أصحابك.',
  },
} as const;

/** The part of a Telegram update the bot reads; everything else is ignored. */
export const TelegramUpdateSchema = z.object({
  message: z
    .object({
      chat: z.object({ id: z.number(), type: z.string() }),
      text: z.string().max(4096).optional(),
      from: z.object({ language_code: z.string().max(35).optional() }).optional(),
    })
    .optional(),
});
export type TelegramUpdate = z.infer<typeof TelegramUpdateSchema>;

interface Button {
  text: string;
  url?: string;
  web_app?: { url: string };
}

/** A reply, sent back as the webhook's response (Telegram runs the method). */
export interface BotReply {
  method: 'sendMessage';
  chat_id: number;
  text: string;
  link_preview_options: { is_disabled: true };
  reply_markup?: { inline_keyboard: Button[][] };
}

function langOf(code: string | undefined): Lang {
  return code?.toLowerCase().startsWith('ar') ? 'ar' : 'en';
}

/** `/play@SomeBot extra` → ['/play', 'extra']. */
function parseCommand(text: string): [string, string] | null {
  const m = /^\/([a-z_]+)(?:@\w+)?(?:\s+(\S+))?/i.exec(text.trim());
  return m ? [m[1]!.toLowerCase(), m[2] ?? ''] : null;
}

/**
 * What the bot answers, or null for nothing. In private chats the buttons open the game inside
 * Telegram; groups only allow ordinary links, and there the bot answers commands only.
 */
export function botReply(update: TelegramUpdate, links: BotLinks): BotReply | null {
  const msg = update.message;
  if (!msg?.text) return null;
  const isPrivate = msg.chat.type === 'private';
  const cmd = parseCommand(msg.text);
  if (!cmd && !isPrivate) return null;
  const t = TEXTS[langOf(msg.from?.language_code)];
  // inside Telegram when possible; a plain link where Telegram does not allow that (groups, non-https)
  const open = (text: string, url: string): Button => (isPrivate && url.startsWith('https://') ? { text, web_app: { url } } : { text, url });
  const reply = (text: string, rows: Button[][] = []): BotReply => ({
    method: 'sendMessage',
    chat_id: msg.chat.id,
    text,
    link_preview_options: { is_disabled: true },
    ...(rows.length && { reply_markup: { inline_keyboard: rows } }),
  });
  const home = (): BotReply =>
    reply(t.welcome, [[open(t.play, links.web)], ...(isPrivate ? [[{ text: t.browser, url: links.web }]] : []), ...(links.apk ? [[{ text: t.android, url: links.apk }]] : [])]);

  const [name, arg] = cmd ?? ['', ''];
  switch (name) {
    case 'start': {
      // deep links from the game: t.me/<bot>?start=join_K7QX2M or watch_K7QX2M
      const m = /^(join|watch)_(\w+)$/i.exec(arg);
      const code = m ? RoomCodeSchema.safeParse(m[2]!.toUpperCase()) : null;
      if (m && code?.success) {
        const watch = m[1]!.toLowerCase() === 'watch';
        const url = `${links.web}/${watch ? 'watch' : 'join'}/${code.data}`;
        return reply(watch ? t.watch(code.data) : t.room(code.data), [[open(watch ? t.watchButton : t.joinButton(code.data), url)]]);
      }
      return home();
    }
    case 'play':
      return home();
    case 'android':
      return links.apk ? reply(t.apk, [[{ text: t.android, url: links.apk }]]) : reply(t.apkSoon, [[open(t.play, links.web)]]);
    case 'help':
      return reply(t.help, [[open(t.play, links.web)]]);
    default:
      // anything else in a private chat: the welcome again; unknown commands in groups: nothing
      return isPrivate ? home() : null;
  }
}

/** The secret Telegram sends back with each message, so nobody else can post to the webhook. Made from the token. */
export function webhookSecret(token: string): string {
  return createHmac('sha256', token).update('l400-telegram-webhook').digest('hex');
}

export function sameSecret(given: string | undefined, expected: string): boolean {
  if (!given || given.length !== expected.length) return false;
  return timingSafeEqual(Buffer.from(given), Buffer.from(expected));
}

export interface TelegramBotOptions {
  token: string;
  links: BotLinks;
  /** This server's public https address: where Telegram sends messages. */
  serverUrl: string;
  /** Telegram's API, a stand-in in tests. */
  apiUrl?: string;
  log?: { info: (msg: string) => void; warn: (msg: string) => void };
}

export const WEBHOOK_PATH = '/telegram/webhook';

export class TelegramBot {
  readonly secret: string;
  private readonly apiUrl: string;

  constructor(private readonly opts: TelegramBotOptions) {
    this.secret = webhookSecret(opts.token);
    this.apiUrl = opts.apiUrl ?? 'https://api.telegram.org';
  }

  reply(update: TelegramUpdate): BotReply | null {
    return botReply(update, this.opts.links);
  }

  /** Tell Telegram where to send messages, and set the commands, descriptions and menu button. */
  async setup(): Promise<void> {
    const { links, serverUrl } = this.opts;
    await this.call('setWebhook', { url: `${serverUrl}${WEBHOOK_PATH}`, secret_token: this.secret, allowed_updates: ['message'] });
    for (const lang of ['en', 'ar'] as const) {
      const t = TEXTS[lang];
      const language_code = lang === 'ar' ? 'ar' : undefined; // English is the default for every other language
      await this.call('setMyCommands', { commands: Object.entries(t.commands).map(([command, description]) => ({ command, description })), language_code });
      await this.call('setMyDescription', { description: t.description, language_code });
      await this.call('setMyShortDescription', { short_description: t.short, language_code });
    }
    if (links.web.startsWith('https://')) {
      await this.call('setChatMenuButton', { menu_button: { type: 'web_app', text: '▶️ 400', web_app: { url: links.web } } });
    }
    this.opts.log?.info('Telegram bot ready');
  }

  private async call(method: string, body: Record<string, unknown>): Promise<void> {
    // the token is part of Telegram's address: never put the address in an error or a log
    const res = await fetch(`${this.apiUrl}/bot${this.opts.token}/${method}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    }).catch(() => null);
    const json = res ? ((await res.json().catch(() => null)) as { ok?: boolean; description?: string } | null) : null;
    if (!json?.ok) throw new Error(`Telegram ${method} failed: ${json?.description ?? (res ? `HTTP ${res.status}` : 'no answer')}`);
  }
}
