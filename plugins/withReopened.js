const { withMainActivity } = require('expo/config-plugins');

/**
 * Android closes apps in the background to free memory. Opening one again, it hands over whatever the app was first
 * opened with once more: the same share, link or reminder. Adukku saved that share a second time, or opened a page
 * nobody had asked for. Android does say that the app is being reopened, but Expo's start class passes that on to nobody
 * (`super.onCreate(null)`).
 *
 * So here, before anything else looks at it: a reopened Adukku forgets the old share, link or reminder, and gets back the
 * shares that weren't saved yet (the vault was locked). See ExpoShareIntentSingleton in patches/expo-share-intent.
 */
const MARK = '// adukku-reopened';

const IMPORTS = [
  [/^import android\.os\.Build\n/m, 'import android.content.Intent\n'],
  [/^import expo\.modules\.ReactActivityDelegateWrapper\n/m, 'import expo.modules.shareintent.ExpoShareIntentSingleton\n'],
];

const KEEP = `
  ${MARK}: see plugins/withReopened.js
  override fun onSaveInstanceState(outState: Bundle) {
    super.onSaveInstanceState(outState)
    ExpoShareIntentSingleton.keep(outState)
  }
`;

const REOPENED = `if (savedInstanceState != null) {
      intent = Intent(Intent.ACTION_MAIN)
      ExpoShareIntentSingleton.restore(savedInstanceState)
    }
    `;

function addReopened(kotlin) {
  if (kotlin.includes(MARK)) return kotlin;
  const steps = [
    ...IMPORTS.map(([where, line]) => ['the imports', where, m => (kotlin.includes(line) ? m : m + line)]),
    ['the class', /class MainActivity : ReactActivity\(\) \{\n/, m => m + KEEP.slice(1) + '\n'],
    ['onCreate', /super\.onCreate\((?:null|savedInstanceState)\)/, m => REOPENED + m],
  ];
  return steps.reduce((text, [what, where, change]) => {
    if (!where.test(text)) throw new Error(`withReopened: ${what} not found in MainActivity.kt`);
    return text.replace(where, change);
  }, kotlin);
}

module.exports = function withReopened(config) {
  return withMainActivity(config, cfg => {
    if (cfg.modResults.language !== 'kt') throw new Error('withReopened: MainActivity is not a Kotlin file');
    cfg.modResults.contents = addReopened(cfg.modResults.contents);
    return cfg;
  });
};

module.exports.addReopened = addReopened;
