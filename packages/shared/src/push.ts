/**
 * Phase 6c — push notifications to phones and browsers while the game is not open
 * on screen (D37, D41, D51, D53).
 *
 * - Phones register an Expo push token (Expo's push service passes it on to Google's
 *   and Apple's); browsers register a standard Web Push subscription.
 * - The device says which language it shows, so the text arrives in that language.
 * - What is pushed is exactly what goes into the bell, with the same switches (D41).
 */
import { z } from 'zod';
import type { AppNotification, NotificationKind } from './social';

export const PUSH_LANGS = ['en', 'ar'] as const;
export type PushLang = (typeof PUSH_LANGS)[number];

/** At most this many devices per player; registering one more forgets the one not used for longest. */
export const PUSH_DEVICES_PER_PLAYER = 10;

/** An Expo push token as phones get it: `ExponentPushToken[xxxxxxxx]`. */
export const ExpoPushTokenSchema = z.string().regex(/^Expo(nent)?PushToken\[[A-Za-z0-9_-]{8,200}\]$/);

/** PUT /me/push — this device wants push notifications for the signed-in player. */
export const PushRegisterSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('expo'), token: ExpoPushTokenSchema, platform: z.enum(['ios', 'android']), lang: z.enum(PUSH_LANGS) }),
  z.strictObject({
    kind: z.literal('web'),
    /** The browser's push service address (the server only sends to known services). */
    endpoint: z.string().url().max(1024),
    keys: z.strictObject({ p256dh: z.string().min(16).max(256), auth: z.string().min(8).max(64) }),
    lang: z.enum(PUSH_LANGS),
  }),
]);
export type PushRegistration = z.infer<typeof PushRegisterSchema>;

/** DELETE /me/push — this device no longer wants them (signed out, or switched off on this device). */
export const PushUnregisterSchema = z.strictObject({ token: z.string().min(1).max(1024) });

/** The token a registration is known by: the Expo token, or the browser's endpoint. */
export function pushTokenOf(r: PushRegistration): string {
  return r.kind === 'expo' ? r.token : r.endpoint;
}

/** GET /push/config — what this server can send. */
export interface PushConfig {
  /** The server's public Web Push key (VAPID), or null when browsers cannot get push. */
  webPushKey: string | null;
}

/** D53 — the welcome note is never pushed: the player is in the app when it is made. */
export function isPushed(kind: NotificationKind): boolean {
  return kind !== 'welcome';
}

/**
 * The page a notification opens when the player taps it (web and app use the same paths):
 * friend request → Friends, accepted → that player's profile, invitations → the room,
 * match result, level and badges → my profile.
 */
export function notificationPath(n: AppNotification): string {
  switch (n.kind) {
    case 'friendRequest':
      return '/friends';
    case 'friendAccepted':
      return n.by.username ? `/u/${encodeURIComponent(n.by.username)}` : '/friends';
    case 'roomInvite':
      return `/join/${n.code}`;
    case 'gameInvite':
      return `/watch/${n.code}`;
    case 'matchResult':
    case 'levelUp':
    case 'achievement':
      return '/me';
    case 'welcome':
      return '/';
  }
}

/** A newer notification about the same thing replaces the older one on the phone (same tag). */
export function notificationTag(n: AppNotification): string {
  switch (n.kind) {
    case 'friendRequest':
      return `friend-${n.from.id}`;
    case 'friendAccepted':
      return `friend-${n.by.id}`;
    case 'roomInvite':
    case 'gameInvite':
      return `room-${n.code}`;
    default:
      return n.id;
  }
}
