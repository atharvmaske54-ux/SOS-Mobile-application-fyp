// Expo reads app.json first and passes it in as `config`; this file only adds values
// that must come from environment variables instead of being committed.
module.exports = ({ config }) => ({
  ...config,
  extra: {
    ...config.extra,
    // Boolean presence flag only (never expose the raw key in JS bundle).
    hasGoogleMapsApiKey: Boolean(process.env.GOOGLE_MAPS_API_KEY && process.env.GOOGLE_MAPS_API_KEY.trim()),
  },
  android: {
    ...config.android,
    config: {
      ...config.android?.config,
      // Needed by react-native-maps (PROVIDER_GOOGLE) in development and release builds.
      // Restrict this key to the app's package name in Google Cloud Console.
      googleMaps: { apiKey: process.env.GOOGLE_MAPS_API_KEY },
    },
  },
});
