import type { ConfigContext, ExpoConfig } from 'expo/config';

/**
 * The phone apps (D44). Name, links and IDs are placeholders the owner can
 * change until the first store upload (D48, Phase 8).
 */

// Test builds (D48) type the address of a computer on the home Wi-Fi, which
// serves plain http; store builds only talk to the https server.
const testBuild = process.env.EXPO_PUBLIC_SERVER_PICKER === '1';

// D52 — invitation links on the web address (https://play.example.com/join/K7QX2M) open the app.
// Set at build time once the owner has the domain; the web serves the matching /.well-known files.
const webUrl = process.env.EXPO_PUBLIC_WEB_URL?.trim();
const linkHost = webUrl && /^https:\/\//.test(webUrl) ? new URL(webUrl).host : null;
const appId = process.env.APP_ID?.trim() || 'com.lebanese400.app';

// D53 — push: the owner's Expo project (EAS) and, for Android, Firebase's google-services.json:
// EAS builds get its path from a file variable; locally GOOGLE_SERVICES_JSON=./google-services.json (never committed).
const easProjectId = process.env.EAS_PROJECT_ID?.trim() || undefined;
const googleServicesFile = process.env.GOOGLE_SERVICES_JSON?.trim() || undefined;

export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: 'Lebanese 400',
  slug: 'lebanese-400',
  scheme: 'lebanese400',
  // D61: the APK workflow sets these from its tag and run number (Android installs only newer numbers over older)
  version: process.env.APP_VERSION?.trim() || '0.1.0',
  // phones are held upright at run time; tablets turn freely (D47)
  orientation: 'default',
  userInterfaceStyle: 'dark',
  backgroundColor: '#1a1230',
  // D55: from the card back (D20) — `pnpm icons` makes these
  icon: './assets/icon.png',
  ...(easProjectId && { extra: { eas: { projectId: easProjectId } } }),
  ios: {
    bundleIdentifier: appId,
    supportsTablet: true,
    ...(linkHost && { associatedDomains: [`applinks:${linkHost}`] }),
    // D54: Apple's own "Sign in with Apple" button and sheet
    usesAppleSignIn: true,
    infoPlist: {
      CFBundleAllowMixedLocalizations: true,
      ITSAppUsesNonExemptEncryption: false,
      ...(testBuild && {
        NSAppTransportSecurity: { NSAllowsLocalNetworking: true },
        NSLocalNetworkUsageDescription: 'Test builds connect to the game server on your Wi-Fi.',
      }),
    },
  },
  android: {
    package: appId,
    ...(Number(process.env.ANDROID_VERSION_CODE) > 0 && { versionCode: Number(process.env.ANDROID_VERSION_CODE) }),
    adaptiveIcon: { foregroundImage: './assets/adaptive-icon.png', monochromeImage: './assets/adaptive-mono.png', backgroundColor: '#0d0d0d' },
    ...(googleServicesFile && { googleServicesFile }),
    // D52: Android checks /.well-known/assetlinks.json on the web address, then opens these links in the app
    ...(linkHost && {
      intentFilters: [
        {
          action: 'VIEW',
          autoVerify: true,
          data: [
            { scheme: 'https', host: linkHost, pathPrefix: '/join/' },
            { scheme: 'https', host: linkHost, pathPrefix: '/watch/' },
          ],
          category: ['BROWSABLE', 'DEFAULT'],
        },
      ],
    }),
    // Expo's starting template asks for these; the game needs only the internet, audio and keeping the screen on
    blockedPermissions: [
      'android.permission.SYSTEM_ALERT_WINDOW',
      'android.permission.READ_EXTERNAL_STORAGE',
      'android.permission.WRITE_EXTERNAL_STORAGE',
      'android.permission.VIBRATE',
      // expo-notifications asks for this to bring back scheduled notifications after a restart; the game schedules none
      'android.permission.RECEIVE_BOOT_COMPLETED',
    ],
  },
  // the name under the icon («٤٠٠ اللبنانية» on Arabic phones) and the photo picker's note
  locales: { ar: './locales/ar.json', en: './locales/en.json' },
  web: { bundler: 'metro', output: 'single', backgroundColor: '#1a1230', name: 'Lebanese 400' },
  // app updates over the air come later (EAS Update, Phase 6c / 8); reloading for a language change works without them
  updates: { enabled: false },
  plugins: [
    'expo-router',
    // D55: the opening screen — the mark on the game's night colour
    ['expo-splash-screen', { image: './assets/splash-icon.png', imageWidth: 180, backgroundColor: '#1a1230' }],
    // D53: push — the status-bar icon and colour on Android, one channel for the game
    ['expo-notifications', { icon: './assets/notification-icon.png', color: '#e0262f', defaultChannel: 'game' }],
    'expo-apple-authentication',
    // D61: release APKs signed with the owner's key when the build is given one
    './plugins/withReleaseSigning.js',
    'expo-sqlite',
    // game sounds only: no microphone, no playing in the background
    ['expo-audio', { recordAudioAndroid: false, enableBackgroundPlayback: false }],
    ['expo-video', { supportsBackgroundPlayback: false, supportsPictureInPicture: false }],
    'expo-screen-orientation',
    'expo-localization',
    // D50: the profile photo comes from the phone's own photo picker — no camera, microphone or storage access
    [
      'expo-image-picker',
      { photosPermission: 'Choose a photo for your player profile.', cameraPermission: false, microphonePermission: false },
    ],
    [
      'expo-build-properties',
      { android: { buildArchs: ['arm64-v8a', 'armeabi-v7a'], ...(testBuild && { usesCleartextTraffic: true }) } },
    ],
  ],
});
