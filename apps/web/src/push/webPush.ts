/**
 * D53 — push notifications in the browser: a Web Push subscription made with the
 * game server's public key, shown by the service worker (/sw.js) while the game is
 * not open on screen. Off until the player switches it on in Settings (browsers
 * only ask after a click).
 */
import type { PushPlatform } from '@l400/client/net';
import { serverUrl } from '@l400/client/config';

let keyPromise: Promise<string | null> | null = null;

function serverKey(): Promise<string | null> {
  keyPromise ??= fetch(`${serverUrl()}/push/config`)
    .then((r) => (r.ok ? (r.json() as Promise<{ webPushKey: string | null }>) : { webPushKey: null }))
    .then((c) => c.webPushKey)
    .catch(() => {
      keyPromise = null; // try again later
      return null;
    });
  return keyPromise;
}

function fromBase64Url(s: string): Uint8Array<ArrayBuffer> {
  const b64 = (s + '='.repeat((4 - (s.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(b64);
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

function sameKey(a: ArrayBuffer | null | undefined, b: Uint8Array): boolean {
  if (!a) return false;
  const x = new Uint8Array(a);
  return x.length === b.length && x.every((v, i) => v === b[i]);
}

const hasPush = (): boolean => typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

async function worker(): Promise<ServiceWorkerRegistration> {
  await navigator.serviceWorker.register('/sw.js', { scope: '/' });
  return navigator.serviceWorker.ready;
}

export const webPush: PushPlatform = {
  async supported() {
    return hasPush() && (await serverKey()) !== null;
  },

  async permission() {
    if (!hasPush()) return 'denied';
    return Notification.permission === 'default' ? 'prompt' : Notification.permission;
  },

  async register(ask) {
    if (!hasPush() || Notification.permission === 'denied') return null;
    if (Notification.permission !== 'granted') {
      if (!ask || (await Notification.requestPermission()) !== 'granted') return null;
    }
    const key = await serverKey();
    if (!key) return null;
    const appKey = fromBase64Url(key);
    const reg = await worker();
    let sub = await reg.pushManager.getSubscription();
    // made with another server key (the server's keys changed): subscribe again
    if (sub && !sameKey(sub.options.applicationServerKey, appKey)) {
      await sub.unsubscribe().catch(() => {});
      sub = null;
    }
    sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: appKey });
    const j = sub.toJSON();
    if (!j.endpoint || !j.keys?.p256dh || !j.keys.auth) return null;
    return { kind: 'web', endpoint: j.endpoint, keys: { p256dh: j.keys.p256dh, auth: j.keys.auth } };
  },

  async unregister() {
    if (!hasPush()) return;
    const reg = await navigator.serviceWorker.getRegistration('/');
    await (await reg?.pushManager.getSubscription())?.unsubscribe();
  },
};

/** Clicking a notification while the game is open in a tab: the service worker asks that tab to show the page. */
export function onPushOpen(go: (path: string) => void): () => void {
  if (!hasPush()) return () => {};
  const listener = (e: MessageEvent) => {
    const d = e.data as { type?: string; path?: unknown } | null;
    if (d?.type === 'l400:open' && typeof d.path === 'string' && d.path.startsWith('/') && !d.path.startsWith('//')) go(d.path);
  };
  navigator.serviceWorker.addEventListener('message', listener);
  return () => navigator.serviceWorker.removeEventListener('message', listener);
}
