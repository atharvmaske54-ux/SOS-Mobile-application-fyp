// Backend URL from mobile-app/.env. Kept for the AI chat until it moves to services/ in Phase 6.
export const API_BASE_URL = (process.env.EXPO_PUBLIC_API_URL ?? '').replace(/\/+$/, '');
