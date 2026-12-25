/**
 * D61 — the web game opened inside Telegram (the bot's Play button: a Telegram Mini App).
 * Telegram puts `#tgWebAppData=…` on the address it opens. Then the game:
 * - says it is ready and takes the whole height (Mini Apps open half-height on phones);
 * - stops vertical swipes from closing the window (cards are played by swiping up);
 * - removes Telegram's data from the address, so a copied link stays clean.
 * It talks to Telegram with its event messages, without loading Telegram's script.
 */
const KEY = 'l400.telegram';

declare global {
  interface Window {
    TelegramWebviewProxy?: { postEvent: (type: string, data: string) => void };
  }
}

function postEvent(type: string, data: Record<string, unknown> = {}): void {
  try {
    if (window.TelegramWebviewProxy) window.TelegramWebviewProxy.postEvent(type, JSON.stringify(data)); // phones, desktop
    else if (window.parent !== window) window.parent.postMessage(JSON.stringify({ eventType: type, eventData: data }), '*'); // Telegram on the web
  } catch {
    /* not inside Telegram after all */
  }
}

let inside = false;

/** True when the game runs inside Telegram (remembered while the tab lives). */
export function inTelegram(): boolean {
  return inside;
}

/** At start-up, before the router reads the address. */
export function setupTelegram(): void {
  const hash = location.hash;
  const launched = /[#&]tgWebApp(Data|Platform|Version)=/.test(hash);
  try {
    if (launched) sessionStorage.setItem(KEY, '1');
    inside = launched || sessionStorage.getItem(KEY) === '1';
  } catch {
    inside = launched;
  }
  if (!inside) return;
  if (launched) history.replaceState(history.state, '', location.pathname + location.search);
  postEvent('web_app_ready');
  postEvent('web_app_expand');
  postEvent('web_app_setup_swipe_behavior', { allow_vertical_swipe: false });
  document.documentElement.dataset.telegram = '1';
}

/** Open this page in the phone's browser (Google refuses to sign in inside apps' windows). */
export function openInBrowser(url = location.href): void {
  postEvent('web_app_open_link', { url });
}
