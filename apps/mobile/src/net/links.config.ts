/** The web address the app's invitation links use (D52), from EXPO_PUBLIC_WEB_URL at build time. */

// written out in full: Expo fills in EXPO_PUBLIC_* values when it builds the app
const webUrl = process.env.EXPO_PUBLIC_WEB_URL?.trim();

export const webHost: string | null = (() => {
  try {
    return webUrl ? new URL(webUrl).host : null;
  } catch {
    return null;
  }
})();
