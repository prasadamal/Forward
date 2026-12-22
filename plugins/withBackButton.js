const { withMainActivity } = require('expo/config-plugins');

/**
 * Keeps the phone's Back button working on Android 16 after Adukku was left with it.
 *
 * React Native 0.83 switches its own Back handling off when the app is left (Back on the first page, or "Done" after
 * sharing something in) and never on again. The app usually stays in memory, so from then on Back closed Adukku from
 * every page instead of going back one page. React Native 0.86 switches it on again when the app comes back; this does
 * the same for 0.83. Remove it when Adukku moves to a version that has the repair (look for "Re-enable callback" in
 * node_modules/react-native/ReactAndroid/src/main/java/com/facebook/react/ReactActivity.java).
 */
const MARK = '// adukku-back-button';

const IMPORT = 'import androidx.activity.OnBackPressedCallback\n';

const HANDLER = `
  ${MARK}: see plugins/withBackButton.js
  private val backButton = object : OnBackPressedCallback(true) {
    override fun handleOnBackPressed() {
      isEnabled = false
      this@MainActivity.onBackPressed()
      isEnabled = true
    }
  }

  override fun onResume() {
    super.onResume()
    backButton.isEnabled = true
  }
`;

const REGISTER = `
    if (Build.VERSION.SDK_INT >= 36) onBackPressedDispatcher.addCallback(this, backButton)`;

const LEAVING = `
      backButton.isEnabled = false`;

function addBackButton(kotlin) {
  if (kotlin.includes(MARK)) return kotlin;
  const steps = [
    ['the imports', /^import android\.os\.Bundle\n/m, m => m + IMPORT],
    ['the class', /class MainActivity : ReactActivity\(\) \{\n/, m => m + HANDLER.slice(1) + '\n'],
    ['onCreate', /super\.onCreate\((?:null|savedInstanceState)\)/, m => m + REGISTER],
    ['invokeDefaultOnBackPressed', /override fun invokeDefaultOnBackPressed\(\) \{/, m => m + LEAVING],
  ];
  return steps.reduce((text, [what, where, change]) => {
    if (!where.test(text)) throw new Error(`withBackButton: ${what} not found in MainActivity.kt`);
    return text.replace(where, change);
  }, kotlin);
}

module.exports = function withBackButton(config) {
  return withMainActivity(config, cfg => {
    if (cfg.modResults.language !== 'kt') throw new Error('withBackButton: MainActivity is not a Kotlin file');
    cfg.modResults.contents = addBackButton(cfg.modResults.contents);
    return cfg;
  });
};

module.exports.addBackButton = addBackButton;
