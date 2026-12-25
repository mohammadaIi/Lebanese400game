/**
 * D61 — Android release builds signed with the owner's own key when it is given, so a public APK
 * (GitHub Releases, D59) can only be updated by the owner. The key never sits in the repository:
 * Gradle reads it from properties at build time (in CI: ORG_GRADLE_PROJECT_L400_UPLOAD_* variables).
 * Without them, release builds keep Android's debug key, as the local test APK always did (D48).
 */
const { withAppBuildGradle } = require('expo/config-plugins');

const SIGNING = `
        release {
            if (findProperty('L400_UPLOAD_STORE_FILE')) {
                storeFile file(findProperty('L400_UPLOAD_STORE_FILE'))
                storePassword findProperty('L400_UPLOAD_STORE_PASSWORD')
                keyAlias findProperty('L400_UPLOAD_KEY_ALIAS')
                keyPassword findProperty('L400_UPLOAD_KEY_PASSWORD')
            }
        }`;

function addReleaseSigning(gradle) {
  if (gradle.includes('L400_UPLOAD_STORE_FILE')) return gradle;
  const debugBlock = /(signingConfigs\s*\{\s*debug\s*\{[^}]*\})/;
  const releaseUse = /(release\s*\{[^}]*?)signingConfig signingConfigs\.debug/;
  if (!debugBlock.test(gradle) || !releaseUse.test(gradle)) {
    throw new Error('withReleaseSigning: android/app/build.gradle no longer looks as expected; update the plugin');
  }
  return gradle
    .replace(debugBlock, `$1${SIGNING}`)
    .replace(releaseUse, "$1signingConfig findProperty('L400_UPLOAD_STORE_FILE') ? signingConfigs.release : signingConfigs.debug");
}

module.exports = function withReleaseSigning(config) {
  return withAppBuildGradle(config, (c) => {
    if (c.modResults.language !== 'groovy') throw new Error('withReleaseSigning: expected a Groovy build.gradle');
    c.modResults.contents = addReleaseSigning(c.modResults.contents);
    return c;
  });
};
module.exports.addReleaseSigning = addReleaseSigning;
