/**
 * Links that open the app: `lebanese400://…`, and invitations on the web address
 * (`https://<web>/join/CODE`, D52). A Google / Apple sign-in sheet takes its own
 * return link, so that one does not also open a screen.
 */
import { isSheetReturn } from '../src/net/auth';
import { webHost } from '../src/net/links.config';
import { appPathFor } from '../src/net/links';

export function redirectSystemPath({ path, initial }: { path: string; initial: boolean }): string | null {
  if (!initial && isSheetReturn(path)) return null; // expo-router skips a link with no path
  return appPathFor(path, webHost);
}
