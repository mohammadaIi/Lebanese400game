/** Links that open the app, in plain TypeScript (tested in Node). */

/**
 * Is this the sign-in return link — `lebanese400://auth/callback?code=…`, Expo Go's
 * `exp://host:8081/--/auth/callback?…`, or the path `/auth/callback?…`?
 */
export function isSignInReturn(link: string): boolean {
  const path = link.replace(/^[a-z][a-z0-9+.-]*:\/\//i, '/');
  return /(^|[/:])auth\/callback([?#/]|$)/.test(path);
}
