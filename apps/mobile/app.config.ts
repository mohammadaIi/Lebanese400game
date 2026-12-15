import type { ConfigContext, ExpoConfig } from 'expo/config';

/**
 * The phone apps (D44). Name, links and IDs are placeholders the owner can
 * change until the first store upload (D48, Phase 8).
 */

// Test builds (D48) type the address of a computer on the home Wi-Fi, which
// serves plain http; store builds only talk to the https server.
const testBuild = process.env.EXPO_PUBLIC_SERVER_PICKER === '1';

export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: 'Lebanese 400',
  slug: 'lebanese-400',
  scheme: 'lebanese400',
  version: '0.1.0',
  // phones are held upright at run time; tablets turn freely (D47)
  orientation: 'default',
  userInterfaceStyle: 'dark',
  backgroundColor: '#1a1230',
  ios: {
    bundleIdentifier: 'com.lebanese400.app',
    supportsTablet: true,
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
    package: 'com.lebanese400.app',
    // Expo's starting template asks for these; the game needs only the internet, audio and keeping the screen on
    blockedPermissions: [
      'android.permission.SYSTEM_ALERT_WINDOW',
      'android.permission.READ_EXTERNAL_STORAGE',
      'android.permission.WRITE_EXTERNAL_STORAGE',
      'android.permission.VIBRATE',
    ],
  },
  // the name under the icon («٤٠٠ اللبنانية» on Arabic phones) and the photo picker's note
  locales: { ar: './locales/ar.json', en: './locales/en.json' },
  web: { bundler: 'metro', output: 'single', backgroundColor: '#1a1230', name: 'Lebanese 400' },
  // app updates over the air come later (EAS Update, Phase 6c / 8); reloading for a language change works without them
  updates: { enabled: false },
  plugins: [
    'expo-router',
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
