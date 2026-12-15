/**
 * Links that open the app (lebanese400://…). A Google / Apple sign-in sheet
 * takes its own return link, so that one does not also open a screen.
 */
import { isSheetReturn } from '../src/net/auth';

export function redirectSystemPath({ path, initial }: { path: string; initial: boolean }): string | null {
  if (!initial && isSheetReturn(path)) return null; // expo-router skips a link with no path
  return path;
}
