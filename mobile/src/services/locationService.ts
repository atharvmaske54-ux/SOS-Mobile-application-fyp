import * as Location from 'expo-location';
import { LatLng } from '../types';

export type LocationResult =
  | { ok: true; coords: LatLng; address: string }
  // 'denied' = permission refused, 'off' = phone location turned off, 'error' = no GPS fix.
  | { ok: false; reason: 'denied' | 'off' | 'error'; error: string };

// Location permission, without the endless pop-up loop.
// On some phones (seen on ColorOS / Android 15) *asking* for a permission that is already
// granted still flashes Android's permission screen. That sends the app to the background for
// a moment; screens that reload "when the app comes back" then asked again — 263 times in
// 46 s on a real phone, which made the screen blink, lagged the app and grew memory until
// Android killed it. So: always CHECK first (no pop-up); only ASK when it is missing, Android
// still allows asking, and `ask` is true (a user action), never on an automatic reload.
// Every step has a time limit: on the faulty phones a permission call could hang forever,
// which left Home stuck on "Detecting location…".
export async function ensureLocationPermission(ask: boolean): Promise<boolean> {
  const current = await withTimeout(Location.getForegroundPermissionsAsync(), 5000, null);
  if (!current) return false;
  if (current.granted) return true;
  if (!ask || !current.canAskAgain) return false;
  // 60 s: enough time for the user to read the pop-up and tap Allow.
  const asked = await withTimeout(Location.requestForegroundPermissionsAsync(), 60000, null);
  return asked?.granted === true;
}

// Gets permission if needed (only asks when `ask` is true), then returns the current position
// and a readable address.
export async function getCurrentLocation({ ask = true }: { ask?: boolean } = {}): Promise<LocationResult> {
  try {
    if (!(await ensureLocationPermission(ask))) {
      return { ok: false, reason: 'denied', error: 'Location permission is off.' };
    }
    if (!(await withTimeout(Location.hasServicesEnabledAsync(), 5000, true))) {
      return { ok: false, reason: 'off', error: 'Turn on location on your phone.' };
    }

    // A fresh GPS fix can take forever indoors, which left Home and Settings stuck on
    // "Detecting location…". Use the recent last-known position, else a fresh fix capped at 10 s.
    const coords = await getFastPosition({ maxAgeMs: 2 * 60 * 1000, timeoutMs: 10000 });
    if (!coords) return { ok: false, reason: 'error', error: "Couldn't get your location. Try again outdoors." };
    return { ok: true, coords, address: await reverseGeocode(coords) };
  } catch {
    return { ok: false, reason: 'error', error: "Couldn't get your location. Try again outdoors." };
  }
}

// Resolves with `fallback` if `promise` takes longer than `ms`. Never rejects.
export function withTimeout<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
  return new Promise(resolve => {
    const timer = setTimeout(() => resolve(fallback), ms);
    promise.then(
      value => {
        clearTimeout(timer);
        resolve(value);
      },
      () => {
        clearTimeout(timer);
        resolve(fallback);
      }
    );
  });
}

// Fast position for emergencies and first screen paint. Permission must already be granted.
// 1. The phone's last known position, if it is recent (instant, no GPS wait).
// 2. Otherwise a fresh fix, but never waiting longer than `timeoutMs`.
// 3. Otherwise any last known position, however old. Returns null only if there is nothing at all.
export async function getFastPosition({ maxAgeMs = 2 * 60 * 1000, timeoutMs = 4000 } = {}): Promise<LatLng | null> {
  const toLatLng = (pos: Location.LocationObject | null): LatLng | null =>
    pos ? { latitude: pos.coords.latitude, longitude: pos.coords.longitude } : null;

  const last = await withTimeout(Location.getLastKnownPositionAsync(), 3000, null);
  if (last && Date.now() - last.timestamp <= maxAgeMs) return toLatLng(last);

  const fresh = await withTimeout(
    Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }).catch(() => null),
    timeoutMs,
    null
  );
  return toLatLng(fresh) ?? toLatLng(last);
}

// "Area, City" from coordinates; falls back to the raw coordinates when offline.
export async function reverseGeocode(coords: LatLng): Promise<string> {
  try {
    // The phone's address lookup can hang with a weak connection: give it at most 5 s.
    const [place] = await withTimeout(Location.reverseGeocodeAsync(coords), 5000, [] as Location.LocationGeocodedAddress[]);
    const parts = [place?.district || place?.name || place?.street, place?.city || place?.subregion].filter(Boolean);
    if (parts.length) return parts.join(', ');
  } catch {}
  return `${coords.latitude.toFixed(4)}, ${coords.longitude.toFixed(4)}`;
}
