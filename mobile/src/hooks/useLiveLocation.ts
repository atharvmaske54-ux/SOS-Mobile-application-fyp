import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import * as Location from 'expo-location';
import { LatLng } from '../types';

export type LiveLocation =
  | { status: 'loading' }
  | { status: 'denied' | 'off' | 'error'; message: string }
  | { status: 'ready'; coords: LatLng };

// Follows the user's position while the screen is open (updates every ~10 m).
// Checks again when the user comes back from phone Settings after allowing location.
export function useLiveLocation() {
  const [location, setLocation] = useState<LiveLocation>({ status: 'loading' });
  const subscription = useRef<Location.LocationSubscription | null>(null);

  const start = useCallback(async () => {
    subscription.current?.remove();
    subscription.current = null;
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') return setLocation({ status: 'denied', message: 'Location permission is off. Tap to allow it in Settings.' });
      if (!(await Location.hasServicesEnabledAsync())) return setLocation({ status: 'off', message: 'Location is turned off. Tap to turn it on.' });
      // Show the phone's last known position at once (no GPS wait); the watch below refines it.
      const last = await Location.getLastKnownPositionAsync().catch(() => null);
      if (last) setLocation({ status: 'ready', coords: { latitude: last.coords.latitude, longitude: last.coords.longitude } });
      // Backup: indoors a high-accuracy satellite fix may never arrive, which left the Map and
      // Nearby screens stuck. A Wi-Fi/mobile-network position usually arrives within seconds.
      // It is used only until the precise watch below delivers its first fix.
      let gotPreciseFix = false;
      Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced })
        .then(pos => {
          if (!gotPreciseFix) setLocation({ status: 'ready', coords: { latitude: pos.coords.latitude, longitude: pos.coords.longitude } });
        })
        .catch(() => {});
      subscription.current = await Location.watchPositionAsync(
        { accuracy: Location.Accuracy.High, distanceInterval: 10, timeInterval: 5000 },
        pos => {
          gotPreciseFix = true;
          setLocation({ status: 'ready', coords: { latitude: pos.coords.latitude, longitude: pos.coords.longitude } });
        }
      );
    } catch {
      setLocation({ status: 'error', message: "Couldn't get your location. Tap to try again." });
    }
  }, []);

  useEffect(() => {
    // start() only sets state after awaiting the permission check, so this cannot loop.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    start();
    const sub = AppState.addEventListener('change', s => {
      if (s === 'active') start();
    });
    return () => {
      sub.remove();
      subscription.current?.remove();
    };
  }, [start]);

  return { location, retry: start };
}
