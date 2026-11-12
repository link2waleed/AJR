/**
 * Keeps `pod install` working with Xcode 16-style projects.
 *
 * The widget target (@bacons/apple-targets) needs the Xcode 16 project format
 * with synchronized folders. The project ends up with `objectVersion = 70`
 * (the format written by Xcode 16 betas). CocoaPods' Xcodeproj gem (1.27.x)
 * only knows the final Xcode 16 value, 77, and fails with:
 *
 *   [Xcodeproj] Unable to find compatibility version string for object version `70`.
 *   (https://github.com/CocoaPods/CocoaPods/issues/12840)
 *
 * This plugin adds a few lines to the top of the generated Podfile that rewrite
 * 70 → 77 just before CocoaPods opens the project. Xcode 16+ reads 77 natively.
 * It runs on every `pod install` (local and EAS), whatever order other
 * plugins write project.pbxproj in. Remove it once CocoaPods supports 70.
 */
const { withDangerousMod } = require('@expo/config-plugins');
const fs = require('fs');
const path = require('path');

const MARKER = '# [ios-xcodeproj-compat]';

const SNIPPET = `${MARKER} Xcodeproj 1.27 can't read objectVersion 70 (Xcode 16 beta format); use 77 (Xcode 16).
Dir.glob(File.join(__dir__, '*.xcodeproj', 'project.pbxproj')).each do |pbxproj|
  contents = File.read(pbxproj)
  if contents.include?('objectVersion = 70;')
    File.write(pbxproj, contents.sub('objectVersion = 70;', 'objectVersion = 77;'))
    Pod::UI.puts '[ios-xcodeproj-compat] Updated project objectVersion 70 -> 77' if defined?(Pod::UI)
  end
end
${MARKER} end
`;

const withIosXcodeprojCompat = (config) =>
    withDangerousMod(config, [
        'ios',
        async (cfg) => {
            const podfilePath = path.join(cfg.modRequest.platformProjectRoot, 'Podfile');
            if (!fs.existsSync(podfilePath)) return cfg;
            const podfile = fs.readFileSync(podfilePath, 'utf8');
            if (podfile.includes(MARKER)) return cfg;
            // Insert after the `source` line(s) so it runs before anything opens the project.
            const lines = podfile.split('\n');
            let insertAt = 0;
            while (insertAt < lines.length && /^source\s/.test(lines[insertAt])) insertAt++;
            lines.splice(insertAt, 0, SNIPPET);
            fs.writeFileSync(podfilePath, lines.join('\n'));
            return cfg;
        },
    ]);

module.exports = withIosXcodeprojCompat;
