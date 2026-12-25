/**
 * Phase 6c — push notifications (D53): a notification the player cannot see on
 * screen right now also goes to their phones and browsers.
 *
 * - Phones: through Expo's push service (it passes the message on to Google's FCM and
 *   Apple's APNs with the owner's keys, kept in the owner's Expo account).
 * - Browsers: standard Web Push, signed with the server's VAPID key.
 * - The text is the bell's own (packages/client texts), in the device's language.
 * - Devices the push service reports as gone are forgotten.
 * - Never throws: a failing push service never stops a notification or a match.
 */
import { describeNote, ar as arTexts, en as enTexts } from '@l400/client/texts';
import { type AppNotification, isPushed, notificationPath, notificationTag, type PushLang } from '@l400/shared';
import i18next, { type TFunction } from 'i18next';
import webpush from 'web-push';
import type { PushDevice, Store } from '../db/repository';
import type { Logger } from '../rooms/Room';

/** One message for one device. */
export interface PushMessage {
  device: PushDevice;
  /** Browsers show a title; phones show the app's name above the text already. */
  title: string;
  body: string;
  /** The page it opens (D53). */
  path: string;
  /** A newer message with the same tag replaces the older one (browsers). */
  tag: string;
  /** Unread notifications: the number on the app icon (iPhone). */
  badge: number;
}

export interface PushTransport {
  /** Sends the messages; resolves to the tokens the service says are no longer valid. */
  send(messages: PushMessage[]): Promise<string[]>;
  /** Later checks (Expo's receipts). */
  sweep?(): Promise<string[]>;
}

// ---------------------------------------------------------------------------
// Phones: Expo's push service
// ---------------------------------------------------------------------------

interface ExpoTicket {
  status: 'ok' | 'error';
  id?: string;
  message?: string;
  details?: { error?: string };
}

export interface ExpoPushOptions {
  /** https://exp.host (tests point it at a stand-in). */
  baseUrl: string;
  /** Optional "enhanced security" access token from the owner's Expo account. */
  accessToken: string | null;
  log?: Logger;
  now?: () => number;
  fetch?: typeof fetch;
}

const RECEIPT_DELAY_MS = 15 * 60_000;
const RECEIPTS_KEPT = 10_000;

export class ExpoPush implements PushTransport {
  /** Ticket id → token, for the receipt check about 15 minutes later. */
  private readonly pending = new Map<string, { token: string; at: number }>();
  private readonly now: () => number;
  private readonly fetch: typeof fetch;

  constructor(private readonly opts: ExpoPushOptions) {
    this.now = opts.now ?? Date.now;
    this.fetch = opts.fetch ?? fetch;
  }

  private async post<T>(path: string, body: unknown): Promise<T> {
    const res = await this.fetch(`${this.opts.baseUrl.replace(/\/$/, '')}${path}`, {
      method: 'POST',
      headers: {
        accept: 'application/json',
        'content-type': 'application/json',
        ...(this.opts.accessToken ? { authorization: `Bearer ${this.opts.accessToken}` } : {}),
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw new Error(`Expo push ${path}: HTTP ${res.status}`);
    return (await res.json()) as T;
  }

  async send(messages: PushMessage[]): Promise<string[]> {
    const gone: string[] = [];
    // Expo takes at most 100 messages a request
    for (let i = 0; i < messages.length; i += 100) {
      const chunk = messages.slice(i, i + 100);
      const body = chunk.map((m) => ({
        to: m.device.token,
        body: m.body,
        data: { path: m.path },
        sound: 'default',
        priority: 'high',
        channelId: 'game',
        ...(m.device.platform === 'ios' ? { badge: m.badge } : {}),
      }));
      try {
        const { data } = await this.post<{ data?: ExpoTicket[] }>('/--/api/v2/push/send', body);
        (data ?? []).forEach((ticket, k) => {
          const token = chunk[k]?.device.token;
          if (!token) return;
          if (ticket.status === 'ok' && ticket.id) this.remember(ticket.id, token);
          else if (ticket.details?.error === 'DeviceNotRegistered') gone.push(token);
          else if (ticket.status === 'error') this.opts.log?.warn({ error: ticket.details?.error, message: ticket.message }, 'push not sent');
        });
      } catch (err) {
        this.opts.log?.warn({ err }, 'Expo push failed');
      }
    }
    return gone;
  }

  private remember(id: string, token: string): void {
    if (this.pending.size >= RECEIPTS_KEPT) this.pending.delete(this.pending.keys().next().value!);
    this.pending.set(id, { token, at: this.now() });
  }

  /** Receipts say whether the phone really got it; a phone that removed the app is forgotten. */
  async sweep(): Promise<string[]> {
    const due = [...this.pending].filter(([, p]) => this.now() - p.at >= RECEIPT_DELAY_MS);
    const gone: string[] = [];
    for (let i = 0; i < due.length; i += 300) {
      const chunk = due.slice(i, i + 300);
      try {
        const { data } = await this.post<{ data?: Record<string, ExpoTicket> }>('/--/api/v2/push/getReceipts', { ids: chunk.map(([id]) => id) });
        for (const [id, p] of chunk) {
          this.pending.delete(id);
          if (data?.[id]?.details?.error === 'DeviceNotRegistered') gone.push(p.token);
        }
      } catch (err) {
        this.opts.log?.warn({ err }, 'Expo push receipts failed'); // tried again next time
      }
    }
    return gone;
  }
}

// ---------------------------------------------------------------------------
// Browsers: Web Push
// ---------------------------------------------------------------------------

export interface WebPushKeys {
  publicKey: string;
  privateKey: string;
  /** `mailto:…` or an https address where the push services can reach the owner. */
  contact: string;
}

/** The push services of Chrome / Edge / Opera / Samsung (FCM), Firefox, Safari and Windows. */
const WEB_PUSH_HOSTS = ['fcm.googleapis.com', 'android.googleapis.com', 'updates.push.services.mozilla.com', 'web.push.apple.com'];
const WEB_PUSH_SUFFIXES = ['.notify.windows.com', '.push.apple.com'];

/**
 * The server only ever sends to a known browser push service, so a made-up address can
 * never make it call somewhere else. Tests and the dev server may allow this computer.
 */
export function isWebPushEndpoint(endpoint: string, allowLocal = false): boolean {
  let u: URL;
  try {
    u = new URL(endpoint);
  } catch {
    return false;
  }
  if (allowLocal && u.protocol === 'http:' && (u.hostname === '127.0.0.1' || u.hostname === 'localhost')) return true;
  if (u.protocol !== 'https:' || u.port !== '') return false;
  const host = u.hostname.toLowerCase();
  return WEB_PUSH_HOSTS.includes(host) || WEB_PUSH_SUFFIXES.some((s) => host.endsWith(s));
}

export class WebPush implements PushTransport {
  constructor(
    private readonly keys: WebPushKeys,
    private readonly allowLocal: boolean,
    private readonly log?: Logger,
  ) {}

  get publicKey(): string {
    return this.keys.publicKey;
  }

  async send(messages: PushMessage[]): Promise<string[]> {
    const gone: string[] = [];
    await Promise.all(
      messages.map(async (m) => {
        const d = m.device;
        if (!d.keys || !isWebPushEndpoint(d.token, this.allowLocal)) return;
        const payload = JSON.stringify({ title: m.title, body: m.body, path: m.path, tag: m.tag, lang: d.lang });
        try {
          // web-push signs and encrypts; the request itself goes out with fetch
          const req = webpush.generateRequestDetails({ endpoint: d.token, keys: d.keys }, payload, {
            vapidDetails: { subject: this.keys.contact, publicKey: this.keys.publicKey, privateKey: this.keys.privateKey },
            TTL: 24 * 60 * 60,
            urgency: 'high',
          });
          const headers = Object.fromEntries(Object.entries(req.headers).filter(([k]) => k.toLowerCase() !== 'content-length').map(([k, v]) => [k, String(v)]));
          const res = await fetch(req.endpoint, { method: req.method, headers, body: req.body as Uint8Array | null, signal: AbortSignal.timeout(10_000) });
          if (res.status === 404 || res.status === 410) gone.push(d.token); // the browser unsubscribed
          else if (!res.ok) this.log?.warn({ status: res.status }, 'web push refused');
        } catch (err) {
          this.log?.warn({ err }, 'web push failed');
        }
      }),
    );
    return gone;
  }
}

/** New VAPID keys (the owner keeps them in the server's settings; development makes new ones). */
export function newWebPushKeys(): { publicKey: string; privateKey: string } {
  return webpush.generateVAPIDKeys();
}

// ---------------------------------------------------------------------------

export interface PushServiceDeps {
  repo: Pick<Store, 'pushDevices' | 'forgetPushTokens' | 'notifications'>;
  expo: PushTransport | null;
  web: (PushTransport & { publicKey: string }) | null;
  log?: Logger;
}

export class PushService {
  private readonly t: Record<PushLang, TFunction>;

  constructor(private readonly deps: PushServiceDeps) {
    const i18n = i18next.createInstance();
    void i18n.init({
      resources: { en: { translation: enTexts }, ar: { translation: arTexts } },
      lng: 'en',
      fallbackLng: 'en',
      interpolation: { escapeValue: false },
      initAsync: false,
    });
    this.t = { en: i18n.getFixedT('en'), ar: i18n.getFixedT('ar') };
  }

  /** The browsers' public key, or null when the server cannot push to browsers. */
  get webPushKey(): string | null {
    return this.deps.web?.publicKey ?? null;
  }

  /** What one device shows, in its language. */
  message(n: AppNotification, device: PushDevice, badge: number): PushMessage {
    const t = this.t[device.lang] ?? this.t.en;
    return { device, title: t('app.name'), body: describeNote(n, t).text, path: notificationPath(n), tag: notificationTag(n), badge };
  }

  /** Push a new notification to every device of the player. */
  async send(userId: string, n: AppNotification): Promise<void> {
    if (!isPushed(n.kind)) return;
    try {
      const devices = await this.deps.repo.pushDevices(userId);
      if (devices.length === 0) return;
      const unread = (await this.deps.repo.notifications(userId, 100)).filter((x) => x.readAt === null).length;
      const expo: PushMessage[] = [];
      const web: PushMessage[] = [];
      for (const d of devices) (d.kind === 'web' ? web : expo).push(this.message(n, d, unread));
      const gone = (
        await Promise.all([expo.length && this.deps.expo ? this.deps.expo.send(expo) : [], web.length && this.deps.web ? this.deps.web.send(web) : []])
      ).flat();
      if (gone.length) await this.deps.repo.forgetPushTokens(gone);
    } catch (err) {
      this.deps.log?.error({ err, userId, kind: n.kind }, 'push failed');
    }
  }

  /** Every minute or so: Expo's receipts. */
  async sweep(): Promise<void> {
    try {
      const gone = (await this.deps.expo?.sweep?.()) ?? [];
      if (gone.length) await this.deps.repo.forgetPushTokens(gone);
    } catch (err) {
      this.deps.log?.error({ err }, 'push receipts failed');
    }
  }
}
