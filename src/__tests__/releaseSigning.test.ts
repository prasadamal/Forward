const { addReleaseSigning } = require('../../plugins/withReleaseSigning');

const TEMPLATE = `android {
    signingConfigs {
        debug {
            storeFile file('debug.keystore')
            storePassword 'android'
            keyAlias 'androiddebugkey'
            keyPassword 'android'
        }
    }
    buildTypes {
        debug {
            signingConfig signingConfigs.debug
        }
        release {
            // Caution! In production, you need to generate your own keystore file.
            signingConfig signingConfigs.debug
            minifyEnabled enableMinifyInReleaseBuilds
        }
    }
}`;

describe('release signing plugin', () => {
  it('adds a release key read from the environment and uses it for release builds', () => {
    const out: string = addReleaseSigning(TEMPLATE);
    expect(out).toContain("storeFile file(uploadStore)");
    expect(out).toContain("System.getenv('ADUKKU_UPLOAD_KEY_PASSWORD')");
    expect(out).toContain(
      "signingConfig System.getenv('ADUKKU_UPLOAD_STORE_FILE') ? signingConfigs.release : signingConfigs.debug",
    );
    // Debug builds keep the debug key.
    expect(out).toMatch(/debug \{\s*signingConfig signingConfigs\.debug/);
  });

  it('runs only once', () => {
    const once: string = addReleaseSigning(TEMPLATE);
    expect(addReleaseSigning(once)).toBe(once);
  });

  it('fails loudly if the template changes', () => {
    expect(() => addReleaseSigning('android {}')).toThrow(/signingConfigs/);
  });
});
