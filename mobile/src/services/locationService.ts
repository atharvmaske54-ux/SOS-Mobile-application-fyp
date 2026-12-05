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

// "Area, City" from coordinates; falls back to the raw coordinates when offline.
export async function reverseGeocode(coords: LatLng): Promise<string> {
  try {
    const [place] = await Location.reverseGeocodeAsync(coords);
    const parts = [place?.district || place?.name || place?.street, place?.city || place?.subregion].filter(Boolean);
    if (parts.length) return parts.join(', ');
  } catch {}
  return `${coords.latitude.toFixed(4)}, ${coords.longitude.toFixed(4)}`;
}
