/**
 * Phase 6c — invitation links that open the phone app (spec §13.3, D52).
 *
 * An invitation is a normal web address, `<web>/join/K7QX2M` (to play) or
 * `<web>/watch/K7QX2M` (to watch). A phone with the app opens the app at that room;
 * any other device opens the web app. For the phone to trust the web address, the
 * web serves two small files that name the app:
 *   - `/.well-known/assetlinks.json` (Android App Links): the app's package and the
 *     SHA-256 fingerprints of the keys it is signed with;
 *   - `/.well-known/apple-app-site-association` (iOS Universal Links): the Apple
 *     Team ID and bundle ID.
 * Both come from the owner's accounts, so each file is made only once its values are set.
 */

/** The paths that open the app. Everything else on the web address stays on the web. */
export const APP_LINK_PATHS = ['/join/', '/watch/'] as const;

/** D48 placeholder until the first store upload. */
export const DEFAULT_APP_ID = 'com.lebanese400.app';

export interface AppLinkSettings {
  /** Android package and iOS bundle ID. */
  appId: string;
  /** Apple Developer Team ID (10 letters/digits), or null. */
  appleTeamId: string | null;
  /** SHA-256 fingerprints of the Android signing keys (upload key and Google Play's app signing key). */
  androidSha256: string[];
}

/** `ab:cd…`, `ABCD…` or with spaces → `AB:CD:…` (32 bytes). Null if it is not a SHA-256 fingerprint. */
export function normalizeFingerprint(input: string): string | null {
  const hex = input.replace(/[\s:]/g, '').toUpperCase();
  if (!/^[0-9A-F]{64}$/.test(hex)) return null;
  return hex.match(/../g)!.join(':');
}

export function isAppleTeamId(input: string): boolean {
  return /^[A-Z0-9]{10}$/.test(input);
}

/**
 * Reads the settings from build variables: APP_ID, APPLE_TEAM_ID and ANDROID_CERT_SHA256
 * (comma-separated). Values that are not well formed are reported, not used.
 */
export function readAppLinkSettings(env: Record<string, string | undefined>): { settings: AppLinkSettings; problems: string[] } {
  const problems: string[] = [];
  const appId = env.APP_ID?.trim() || DEFAULT_APP_ID;
  if (!/^[a-zA-Z][\w]*(\.[a-zA-Z][\w]*)+$/.test(appId)) problems.push(`APP_ID "${appId}" is not a package name like com.example.app`);
  const team = env.APPLE_TEAM_ID?.trim().toUpperCase() || null;
  if (team && !isAppleTeamId(team)) problems.push(`APPLE_TEAM_ID "${team}" is not a 10-character Team ID`);
  const androidSha256: string[] = [];
  for (const raw of (env.ANDROID_CERT_SHA256 ?? '').split(',').map((s) => s.trim()).filter(Boolean)) {
    const fp = normalizeFingerprint(raw);
    if (fp) {
      if (!androidSha256.includes(fp)) androidSha256.push(fp);
    } else problems.push(`ANDROID_CERT_SHA256 "${raw}" is not a SHA-256 fingerprint`);
  }
  return { settings: { appId, appleTeamId: team && isAppleTeamId(team) ? team : null, androidSha256 }, problems };
}

/** `/.well-known/assetlinks.json`, or null without a fingerprint. */
export function androidAssetLinks(s: AppLinkSettings): unknown[] | null {
  if (s.androidSha256.length === 0) return null;
  return [
    {
      relation: ['delegate_permission/common.handle_all_urls'],
      target: { namespace: 'android_app', package_name: s.appId, sha256_cert_fingerprints: s.androidSha256 },
    },
  ];
}

/** `/.well-known/apple-app-site-association`, or null without a Team ID. */
export function appleAppSiteAssociation(s: AppLinkSettings): Record<string, unknown> | null {
  if (!s.appleTeamId) return null;
  return {
    applinks: {
      details: [
        {
          appIDs: [`${s.appleTeamId}.${s.appId}`],
          components: APP_LINK_PATHS.map((p) => ({ '/': `${p}*`, comment: p === '/join/' ? 'room invitation: play' : 'game invitation: watch' })),
        },
      ],
    },
  };
}

/** The two files, by their path on the web address (only those that can be made). */
export function appLinkFiles(s: AppLinkSettings): Record<string, string> {
  const out: Record<string, string> = {};
  const android = androidAssetLinks(s);
  const apple = appleAppSiteAssociation(s);
  if (android) out['.well-known/assetlinks.json'] = `${JSON.stringify(android, null, 2)}\n`;
  if (apple) out['.well-known/apple-app-site-association'] = `${JSON.stringify(apple, null, 2)}\n`;
  return out;
}

/**
 * Does this link open a room in the app? Returns the app's own path (`/join/K7QX2M`,
 * `/watch/K7QX2M`) for an invitation on our web address, or null.
 */
export function invitePathOf(link: string, webHost: string | null): string | null {
  let url: URL;
  try {
    url = new URL(link);
  } catch {
    return null;
  }
  if (!/^https?:$/.test(url.protocol) || !webHost || url.host.toLowerCase() !== webHost.toLowerCase()) return null;
  const m = /^\/(join|watch)\/([A-Za-z0-9]{4,12})\/?$/.exec(url.pathname);
  return m ? `/${m[1]}/${m[2]!.toUpperCase()}` : null;
}
