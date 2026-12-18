import { ServiceResult } from '../types';
import { readString, StorageKeys } from './storage';

// The backend URL comes from mobile/.env (EXPO_PUBLIC_API_URL). No address is hard-coded.
const BASE_URL = (process.env.EXPO_PUBLIC_API_URL ?? '').replace(/\/+$/, '');

// Generous because the free Render server can take ~30 s to wake up.
const TIMEOUT_MS = 30000;

// AuthContext registers this so an expired login anywhere sends the user back to the login screen.
let onUnauthorized: (() => void) | null = null;
export const setUnauthorizedHandler = (handler: (() => void) | null) => {
  onUnauthorized = handler;
};

type Options = {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  // false for login/register, which happen before there is a token.
  auth?: boolean;
  // Longer wait for slow calls (route planning) so a sleeping free server has time to wake.
  timeoutMs?: number;
};

// The only place in the app that talks to the backend. It always resolves (never throws)
// with { ok, data } or { ok: false, error } where `error` is safe to show to the user.
export async function apiRequest<T>(path: string, { method = 'GET', body, auth = true, timeoutMs = TIMEOUT_MS }: Options = {}): Promise<ServiceResult<T>> {
  if (!BASE_URL) {
    return { ok: false, error: 'The app is not connected to a server. Set EXPO_PUBLIC_API_URL in mobile/.env.' };
  }

  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (auth) {
    const token = await readString(StorageKeys.token);
    if (!token) return { ok: false, error: 'Please log in again.' };
    headers.Authorization = `Bearer ${token}`;
  }

  let response: Response;
  try {
    response = await fetch(`${BASE_URL}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (e) {
    const timedOut = e instanceof Error && (e.name === 'TimeoutError' || e.name === 'AbortError');
    return {
      ok: false,
      error: timedOut
        ? 'The server is taking too long to respond. Please try again.'
        : "Can't reach GuardianX. Check your internet connection and try again.",
    };
  }

  // The backend always answers { success, message, ...data }.
  const json = await response.json().catch(() => null);

  if (response.status === 401 && auth) {
    onUnauthorized?.();
    return { ok: false, error: 'Your session has expired. Please log in again.' };
  }
  if (!response.ok || !json || json.success === false) {
    return { ok: false, error: json?.message || `Something went wrong (error ${response.status}). Please try again.` };
  }
  return { ok: true, data: json as T };
}

// The free Render server sleeps after ~15 min without use and takes ~35 s to wake.
// The Map tab calls this as soon as it opens, so the server is usually awake by the time
// the user has typed a destination. Fire-and-forget: any error is ignored.
export function wakeServer() {
  if (BASE_URL) fetch(`${BASE_URL}/health`, { signal: AbortSignal.timeout(60000) }).catch(() => {});
}

// For the few public calls that need the raw HTTP status (e.g. 410 = live share ended).
export const getApiBaseUrl = () => BASE_URL;

export type ServerHealth = {
  db: 'connected' | 'disconnected';
  storageMode: 'mongodb' | 'json_fallback';
  storageLabel: string;
};

export async function fetchServerHealth(): Promise<ServiceResult<ServerHealth>> {
  return apiRequest<ServerHealth>('/health', { auth: false });
}
