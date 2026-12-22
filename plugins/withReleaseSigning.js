const { withAppBuildGradle } = require('expo/config-plugins');

/**
 * Lets the GitHub release workflow sign Android builds with the owner's own
 * upload key, without the key or its passwords ever being in the repository.
 *
 * Gradle reads four environment variables at build time:
 *   ADUKKU_UPLOAD_STORE_FILE      absolute path to the upload keystore (.jks)
 *   ADUKKU_UPLOAD_STORE_PASSWORD  keystore password
 *   ADUKKU_UPLOAD_KEY_ALIAS       key alias
 *   ADUKKU_UPLOAD_KEY_PASSWORD    key password
 *
 * When ADUKKU_UPLOAD_STORE_FILE is not set (local builds, the test-APK
 * workflow), release builds keep the standard debug key, as before.
 */
const MARK = '// adukku-release-signing';

const RELEASE_SIGNING = `
        ${MARK}
        release {
            def uploadStore = System.getenv('ADUKKU_UPLOAD_STORE_FILE')
            if (uploadStore) {
                storeFile file(uploadStore)
                storePassword System.getenv('ADUKKU_UPLOAD_STORE_PASSWORD')
                keyAlias System.getenv('ADUKKU_UPLOAD_KEY_ALIAS')
                keyPassword System.getenv('ADUKKU_UPLOAD_KEY_PASSWORD')
            }
        }`;

function addReleaseSigning(gradle) {
  if (gradle.includes(MARK)) return gradle;

  const withConfig = gradle.replace(/(signingConfigs\s*\{)/, `$1${RELEASE_SIGNING}`);
  if (withConfig === gradle) {
    throw new Error('withReleaseSigning: no signingConfigs block found in android/app/build.gradle');
  }

  const releaseType = /(buildTypes\s*\{[\s\S]*?release\s*\{[\s\S]*?)signingConfig\s+signingConfigs\.debug/;
  if (!releaseType.test(withConfig)) {
    throw new Error('withReleaseSigning: release build type with the debug key not found in android/app/build.gradle');
  }
  return withConfig.replace(
    releaseType,
    "$1signingConfig System.getenv('ADUKKU_UPLOAD_STORE_FILE') ? signingConfigs.release : signingConfigs.debug",
  );
}

module.exports = function withReleaseSigning(config) {
  return withAppBuildGradle(config, (cfg) => {
    if (cfg.modResults.language !== 'groovy') {
      throw new Error('withReleaseSigning: expected a Groovy android/app/build.gradle');
    }
    cfg.modResults.contents = addReleaseSigning(cfg.modResults.contents);
    return cfg;
  });
};

module.exports.addReleaseSigning = addReleaseSigning;
