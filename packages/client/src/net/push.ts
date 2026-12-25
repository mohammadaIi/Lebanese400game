/**
 * Phase 6c — push notifications on this device (D53), shared by the web and the apps.
 *
 * Each platform says how it gets a push registration — phones an Expo push token,
 * browsers a Web Push subscription — and the core keeps the game server told:
 * after signing in, when the language changes, and before signing out (the device
 * stops getting that player's notifications). The switch is per device (D43).
 */
import { call } from './api';
import { updateSettings, useApp } from './store';

/** What is needed before asking: the player may have refused for good in the phone's or browser's settings. */
export type PushPermission = 'granted' | 'denied' | 'prompt';

/** A registration (shared PushRegisterSchema) without the language: the core adds the one the device shows. */
export type DeviceRegistration =
  | { kind: 'expo'; token: string; platform: 'ios' | 'android' }
  | { kind: 'web'; endpoint: string; keys: { p256dh: string; auth: string } };

export interface PushPlatform {
  /** Can this device get push at all (a phone app built with the owner's keys; a browser with the Push API and a server key)? */
  supported(): Promise<boolean>;
  permission(): Promise<PushPermission>;
  /** This device's registration — asking the player first when `ask` and they have not answered yet. Null if refused or unavailable. */
  register(ask: boolean): Promise<DeviceRegistration | null>;
  /** Browsers drop their subscription; phones keep their token (the server forgets it). */
  unregister?(): Promise<void>;
}

let platform: PushPlatform | null = null;
let unsubscribe: (() => void) | null = null;
/** What the server last heard from this device: `user|token|lang`. */
let told: string | null = null;
let lastToken: string | null = null;

function tokenOf(r: DeviceRegistration): string {
  return r.kind === 'expo' ? r.token : r.endpoint;
}

async function tell(r: DeviceRegistration): Promise<void> {
  const { session, settings } = useApp.getState();
  if (!session) return;
  const key = `${session.user.id}|${tokenOf(r)}|${settings.lang}`;
  if (told === key) return;
  await call('/me/push', { method: 'PUT', json: { ...r, lang: settings.lang } });
  told = key;
  lastToken = tokenOf(r);
}

export const push = {
  /** At start-up: how this device gets push (null: it cannot). Keeps the server told from then on. */
  configure(p: PushPlatform | null): void {
    platform = p;
    told = lastToken = null;
    unsubscribe?.();
    unsubscribe = null;
    if (!p) return;
    unsubscribe = useApp.subscribe((s, prev) => {
      if (s.session?.token !== prev.session?.token || s.settings.lang !== prev.settings.lang) void push.sync();
    });
    void push.sync();
  },

  available(): Promise<boolean> {
    return platform ? platform.supported().catch(() => false) : Promise.resolve(false);
  },

  permission(): Promise<PushPermission> {
    return platform ? platform.permission().catch(() => 'denied' as const) : Promise.resolve('denied');
  },

  /** Tell the server about this device again if push is on here (signed in, new language…). Never asks. */
  async sync(): Promise<void> {
    const { session, settings } = useApp.getState();
    if (!platform || !session || settings.push !== 'on') return;
    try {
      const r = await platform.register(false);
      if (r) await tell(r);
    } catch {
      /* tried again at the next change or start */
    }
  },

  /**
   * Switch push on for this device: asks the player if needed. Resolves to false when the
   * phone or browser refused (the switch stays off and Settings says how to allow it).
   */
  async enable(): Promise<boolean> {
    if (!platform || !(await push.available())) return false;
    const r = await platform.register(true).catch(() => null);
    if (!r) {
      updateSettings({ push: 'off' });
      return false;
    }
    updateSettings({ push: 'on' });
    await tell(r).catch(() => {});
    return true;
  },

  /** Switch push off for this device. */
  async disable(): Promise<void> {
    updateSettings({ push: 'off' });
    await push.forget();
    await platform?.unregister?.().catch(() => {});
  },

  /** Before signing out: the server stops sending this player's notifications here (the switch stays as it is). */
  async forget(): Promise<void> {
    told = null;
    if (!platform || !useApp.getState().session) return;
    let token = lastToken;
    lastToken = null;
    if (!token) {
      const r = await platform.register(false).catch(() => null);
      token = r ? tokenOf(r) : null;
    }
    if (token) await call('/me/push', { method: 'DELETE', json: { token } }).catch(() => {});
  },
};
