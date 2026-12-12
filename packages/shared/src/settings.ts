/**
 * Phase 5d — notification and privacy settings (D41–D43), shared by the server
 * (which stores and enforces them) and the apps (which show them).
 *
 * Settings live on the server with the player (account or guest), so they follow
 * the player to every device. Language, sound, music, graphics and animation are
 * kept on each device and are not part of this.
 */
import { z } from 'zod';
import type { NotificationKind } from './social';

/** D41 — notifications a player can switch off, plus pop-ups. The welcome note is always sent; invitations are switched in Privacy (D42). */
export const NOTIFY_SWITCHES = ['friendRequest', 'friendAccepted', 'matchResult', 'levelUp', 'achievement', 'popups'] as const;
export type NotifySwitch = (typeof NOTIFY_SWITCHES)[number];

/** D41 — the switches that apply to guests (they have no friends). */
export const GUEST_NOTIFY_SWITCHES = ['matchResult', 'levelUp', 'achievement', 'popups'] as const satisfies readonly NotifySwitch[];

/** D42 — accounts only. */
export const PRIVACY_SWITCHES = ['onlineStatus', 'friendRequests', 'invitations', 'rankings'] as const;
export type PrivacySwitch = (typeof PRIVACY_SWITCHES)[number];

export interface AccountSettings {
  notify: Record<NotifySwitch, boolean>;
  privacy: Record<PrivacySwitch, boolean>;
}

/** Reads one group of switches: anything missing or not a boolean is on (the default); unknown keys are dropped. */
function group<K extends string>(raw: unknown, keys: readonly K[]): Record<K, boolean> {
  const src = raw !== null && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const out = {} as Record<K, boolean>;
  for (const k of keys) {
    const v = src[k];
    out[k] = typeof v === 'boolean' ? v : true;
  }
  return out;
}

/** Every switch on (D41, D42). A fresh object each time. */
export function defaultAccountSettings(): AccountSettings {
  return readSettings(null);
}

/** Stored settings of any age (older or newer than this code) as a complete, valid set. */
export function readSettings(raw: unknown): AccountSettings {
  const src = raw !== null && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  return { notify: group(src.notify, NOTIFY_SWITCHES), privacy: group(src.privacy, PRIVACY_SWITCHES) };
}

function switches<K extends string>(keys: readonly K[]) {
  const shape = {} as { [P in K]: z.ZodOptional<z.ZodBoolean> };
  for (const k of keys) shape[k] = z.boolean().optional();
  return z.strictObject(shape);
}

/** Only the given switches that are really set. */
function setOnly<K extends string>(g: Partial<Record<K, boolean | undefined>> | undefined): Partial<Record<K, boolean>> {
  const out: Partial<Record<K, boolean>> = {};
  for (const [k, v] of Object.entries(g ?? {}) as [K, boolean | undefined][]) if (typeof v === 'boolean') out[k] = v;
  return out;
}

/** PATCH /me/settings — some switches, nothing else; at least one. */
export const SettingsPatchSchema = z
  .strictObject({ notify: switches(NOTIFY_SWITCHES).optional(), privacy: switches(PRIVACY_SWITCHES).optional() })
  .refine((p) => Object.keys(setOnly(p.notify)).length + Object.keys(setOnly(p.privacy)).length > 0, { message: 'Nothing to change' });
export type SettingsPatch = z.infer<typeof SettingsPatchSchema>;

export function applySettingsPatch(s: AccountSettings, patch: SettingsPatch): AccountSettings {
  return { notify: { ...s.notify, ...setOnly(patch.notify) }, privacy: { ...s.privacy, ...setOnly(patch.privacy) } };
}

/** D41 — guests may change only the notification switches that apply to them. */
export function guestMayChange(patch: SettingsPatch): boolean {
  const guestKeys: readonly string[] = GUEST_NOTIFY_SWITCHES;
  return Object.keys(setOnly(patch.privacy)).length === 0 && Object.keys(setOnly(patch.notify)).every((k) => guestKeys.includes(k));
}

/** D41 — does the player want this kind of notification? The welcome note always; invitations are decided before they are sent (D42). */
export function notificationAllowed(s: AccountSettings, kind: NotificationKind): boolean {
  switch (kind) {
    case 'friendRequest':
    case 'friendAccepted':
    case 'matchResult':
    case 'levelUp':
    case 'achievement':
      return s.notify[kind];
    case 'welcome':
    case 'roomInvite':
    case 'gameInvite':
      return true;
  }
}
