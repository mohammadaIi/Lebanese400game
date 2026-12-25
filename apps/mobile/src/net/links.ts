/** Links that open the app, in plain TypeScript (tested in Node). */
import { invitePathOf } from '@l400/shared';

/**
 * Is this the sign-in return link — `lebanese400://auth/callback?code=…`, Expo Go's
 * `exp://host:8081/--/auth/callback?…`, or the path `/auth/callback?…`?
 */
export function isSignInReturn(link: string): boolean {
  const path = link.replace(/^[a-z][a-z0-9+.-]*:\/\//i, '/');
  return /(^|[/:])auth\/callback([?#/]|$)/.test(path);
}

/**
 * D52 — where a link from outside opens the app. An invitation on our web address
 * (`https://play.example.com/join/K7QX2M`) opens that room; any other web address
 * opens home (the phone only hands the app /join/… and /watch/… links). App links
 * (`lebanese400://…`) and paths keep their own screen.
 */
export function appPathFor(link: string, webHost: string | null): string {
  if (!/^https?:\/\//i.test(link)) return link;
  return invitePathOf(link, webHost) ?? '/';
}
