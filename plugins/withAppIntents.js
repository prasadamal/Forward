const fs = require('fs');
const path = require('path');
const { IOSConfig, withXcodeProject } = require('expo/config-plugins');

/**
 * Adds Forward's App Intents (Siri, Shortcuts, Apple Intelligence) to the iOS app
 * target: "Search Forward", "Save to Forward" and "Open folder in Forward".
 * The intents only open forward:// links; see plugins/ios/ForwardAppIntents.swift.
 *
 * Turn off with ["./plugins/withAppIntents", { "enabled": false }] in app.json.
 */
const FILE = 'ForwardAppIntents.swift';

module.exports = function withAppIntents(config, { enabled = true } = {}) {
  if (!enabled) return config;
  return withXcodeProject(config, cfg => {
    const project = cfg.modResults;
    const projectName = IOSConfig.XcodeUtils.getProjectName(cfg.modRequest.projectRoot);
    const source = path.join(__dirname, 'ios', FILE);
    const dest = path.join(cfg.modRequest.platformProjectRoot, projectName, FILE);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(source, dest);
    const relative = `${projectName}/${FILE}`;
    if (!project.hasFile(relative)) {
      IOSConfig.XcodeUtils.addBuildSourceFileToGroup({ filepath: relative, groupName: projectName, project });
    }
    return cfg;
  });
};
