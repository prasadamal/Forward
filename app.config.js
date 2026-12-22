// The web version is served from ariyoo.app/adukku. The base path is added only
// when building for the web (scripts/build-web.mjs sets ADUKKU_WEB_BASE_URL), so
// phone builds and their settings in app.json are unchanged.
//
// ADUKKU_VERSION_CODE (set by .github/workflows/android-release.yml) overrides the
// Android versionCode, so every Play upload gets a higher number than the last.
module.exports = ({ config }) => {
  let next = config;

  const versionCode = process.env.ADUKKU_VERSION_CODE;
  if (versionCode) {
    const code = Number(versionCode);
    if (!Number.isInteger(code) || code < 1) {
      throw new Error(`ADUKKU_VERSION_CODE must be a whole number of 1 or more, got "${versionCode}"`);
    }
    next = { ...next, android: { ...(next.android || {}), versionCode: code } };
  }

  const baseUrl = process.env.ADUKKU_WEB_BASE_URL;
  if (baseUrl) {
    next = { ...next, experiments: { ...(next.experiments || {}), baseUrl } };
  }
  return next;
};
