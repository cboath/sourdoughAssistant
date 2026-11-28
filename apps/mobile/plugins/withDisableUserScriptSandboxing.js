// Turns off Xcode's User Script Sandboxing for every build configuration.
//
// With ENABLE_USER_SCRIPT_SANDBOXING = YES, CocoaPods' "[CP] Copy Pods Resources" phase fails with
// "Sandbox: bash deny file-write-create .../Pods/resources-to-copy-*.txt" when building from Xcode.
// This only affects build-time shell scripts on the developer's Mac; it does not change the app.
/* eslint-disable @typescript-eslint/no-require-imports -- config plugins are CommonJS */
const { withXcodeProject } = require('expo/config-plugins');

module.exports = function withDisableUserScriptSandboxing(config) {
  return withXcodeProject(config, (cfg) => {
    const configurations = cfg.modResults.pbxXCBuildConfigurationSection();
    for (const key of Object.keys(configurations)) {
      const entry = configurations[key];
      if (entry && typeof entry === 'object' && entry.buildSettings) {
        entry.buildSettings.ENABLE_USER_SCRIPT_SANDBOXING = 'NO';
      }
    }
    return cfg;
  });
};
