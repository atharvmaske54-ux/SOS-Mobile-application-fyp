// USE_MOCK = true runs the risk and routing logic on the phone with SAMPLE zone data instead of
// calling the backend (useful for demos without the server). Set EXPO_PUBLIC_USE_MOCK=true in
// mobile-app/.env. Login and contacts always use the backend.
export const USE_MOCK = process.env.EXPO_PUBLIC_USE_MOCK === 'true';
