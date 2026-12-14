// The web version is served from ariyoo.app/adukku. The base path is added only
// when building for the web (scripts/build-web.mjs sets ADUKKU_WEB_BASE_URL), so
// phone builds and their settings in app.json are unchanged.
module.exports = ({ config }) => {
  const baseUrl = process.env.ADUKKU_WEB_BASE_URL;
  if (!baseUrl) return config;
  return { ...config, experiments: { ...(config.experiments || {}), baseUrl } };
};
