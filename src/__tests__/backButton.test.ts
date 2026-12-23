import { execFileSync } from 'child_process';
import { readFileSync } from 'fs';

const { addBackButton } = require('../../plugins/withBackButton');

/** The start class exactly as Expo generates it, so an Expo update that changes it is noticed here first. */
const fromExpo = execFileSync('tar', [
  '-xzOf',
  require.resolve('expo/template.tgz'),
  'package/android/app/src/main/java/com/helloworld/MainActivity.kt',
]).toString();

describe('Back button plugin (Android 16)', () => {
  it('switches our Back handling off when the app is left, and on again when it comes back', () => {
    const out: string = addBackButton(fromExpo);
    expect(out).toContain('import androidx.activity.OnBackPressedCallback');
    expect(out).toMatch(/super\.onCreate\(null\)\s+if \(Build\.VERSION\.SDK_INT >= 36\) onBackPressedDispatcher\.addCallback\(this, backButton\)/);
    expect(out).toMatch(/fun invokeDefaultOnBackPressed\(\) \{\s+backButton\.isEnabled = false\s+if \(Build/);
    expect(out).toMatch(/fun onResume\(\) \{\s+super\.onResume\(\)\s+backButton\.isEnabled = true/);
  });

  it('runs only once', () => {
    const once: string = addBackButton(fromExpo);
    expect(addBackButton(once)).toBe(once);
  });

  it('fails loudly if the start class changes', () => {
    expect(() => addBackButton('class MainActivity {}')).toThrow(/withBackButton/);
  });

  it('is still needed: React Native has no repair of its own yet', () => {
    const activity = readFileSync(
      require.resolve('react-native/ReactAndroid/src/main/java/com/facebook/react/ReactActivity.java'),
      'utf8',
    );
    // Fails after an update that brings the repair: then delete plugins/withBackButton.js and this file.
    expect(activity).not.toContain('Re-enable callback');
  });
});
