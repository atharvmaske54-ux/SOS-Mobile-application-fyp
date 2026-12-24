// Config plugin: adds everything the Floating SOS bubble needs to AndroidManifest.xml.
// Runs during `expo prebuild` / EAS Build, so the manifest is never edited by hand.
const { withAndroidManifest, AndroidConfig } = require('expo/config-plugins');

const PERMISSIONS = [
  'SYSTEM_ALERT_WINDOW', // draw the bubble over other apps
  'FOREGROUND_SERVICE',
  'FOREGROUND_SERVICE_LOCATION', // Android 14+
  'POST_NOTIFICATIONS',
  'SEND_SMS',
  'CALL_PHONE', // automatic call after an SOS
  'ACCESS_COARSE_LOCATION',
  'ACCESS_FINE_LOCATION',
  'ACCESS_BACKGROUND_LOCATION', // only needed to restart the bubble after a reboot
  'RECEIVE_BOOT_COMPLETED',
  'REQUEST_IGNORE_BATTERY_OPTIMIZATIONS',
  'WAKE_LOCK', // keep the processor awake for the few seconds an SOS takes
].map(name => `android.permission.${name}`);

const PACKAGE = 'expo.modules.floatingsos';

// Replaces an entry with the same android:name, so running prebuild twice never duplicates it.
function upsert(list = [], item) {
  return [...list.filter(x => x.$['android:name'] !== item.$['android:name']), item];
}

module.exports = config =>
  withAndroidManifest(AndroidConfig.Permissions.withPermissions(config, PERMISSIONS), mod => {
    const app = AndroidConfig.Manifest.getMainApplicationOrThrow(mod.modResults);

    app.service = upsert(app.service, {
      $: {
        'android:name': `${PACKAGE}.FloatingSosService`,
        'android:exported': 'false',
        'android:foregroundServiceType': 'location',
        'android:stopWithTask': 'false', // keep running when the app is swiped away
      },
    });

    app.receiver = upsert(app.receiver, {
      $: { 'android:name': `${PACKAGE}.BootReceiver`, 'android:exported': 'false' },
      'intent-filter': [{ action: [{ $: { 'android:name': 'android.intent.action.BOOT_COMPLETED' } }] }],
    });

    app.receiver = upsert(app.receiver, {
      $: { 'android:name': `${PACKAGE}.CancelCallReceiver`, 'android:exported': 'false' },
    });

    // SEND_SMS and CALL_PHONE would otherwise mark the app as "phones only".
    mod.modResults.manifest['uses-feature'] = upsert(mod.modResults.manifest['uses-feature'], {
      $: { 'android:name': 'android.hardware.telephony', 'android:required': 'false' },
    });
    return mod;
  });
