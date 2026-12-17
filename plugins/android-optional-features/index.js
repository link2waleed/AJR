/**
 * Mark hardware features implied by the app's settings as optional, so Google
 * Play doesn't hide AJR from devices that don't report them.
 *
 * "orientation": "portrait" (app.json) locks the activity to portrait, and
 * Android then treats android.hardware.screen.portrait as *required*. Play
 * flags this ("Required hardware feature declarations are restricting your
 * app's availability") for some tablets, Chromebooks and Android XR devices.
 * The app still runs in portrait; it just no longer excludes those devices.
 */
const { withAndroidManifest } = require('@expo/config-plugins');

const OPTIONAL_FEATURES = ['android.hardware.screen.portrait'];

const withAndroidOptionalFeatures = (config) =>
  withAndroidManifest(config, (config) => {
    const manifest = config.modResults.manifest;
    manifest['uses-feature'] = manifest['uses-feature'] || [];
    for (const name of OPTIONAL_FEATURES) {
      const existing = manifest['uses-feature'].find((f) => f.$?.['android:name'] === name);
      if (existing) {
        existing.$['android:required'] = 'false';
      } else {
        manifest['uses-feature'].push({ $: { 'android:name': name, 'android:required': 'false' } });
      }
    }
    return config;
  });

module.exports = withAndroidOptionalFeatures;
