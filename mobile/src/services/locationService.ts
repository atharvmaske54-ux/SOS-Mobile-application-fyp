import * as Location from 'expo-location';
import { LatLng } from '../types';

export type LocationResult =
  | { ok: true; coords: LatLng; address: string }
  // 'denied' = permission refused, 'off' = phone location turned off, 'error' = no GPS fix.
  | { ok: false; reason: 'denied' | 'off' | 'error'; error: string };

// Asks for permission if needed, then returns the current position and a readable address.
export async function getCurrentLocation(): Promise<LocationResult> {
  try {
    const { status } = await Location.requestForegroundPermissionsAsync();
    if (status !== 'granted') {
      return { ok: false, reason: 'denied', error: 'Location permission is off.' };
    }
    if (!(await Location.hasServicesEnabledAsync())) {
      return { ok: false, reason: 'off', error: 'Turn on location on your phone.' };
    }

    const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
    const coords = { latitude: pos.coords.latitude, longitude: pos.coords.longitude };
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

  const last = await Location.getLastKnownPositionAsync().catch(() => null);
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
    const [place] = await Location.reverseGeocodeAsync(coords);
    const parts = [place?.district || place?.name || place?.street, place?.city || place?.subregion].filter(Boolean);
    if (parts.length) return parts.join(', ');
  } catch {}
  return `${coords.latitude.toFixed(4)}, ${coords.longitude.toFixed(4)}`;
}
