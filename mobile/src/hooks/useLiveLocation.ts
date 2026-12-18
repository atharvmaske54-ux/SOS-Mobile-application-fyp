import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import * as Location from 'expo-location';
import { LatLng } from '../types';
import { ensureLocationPermission, withTimeout } from '../services/locationService';

export type LiveLocation =
  | { status: 'loading' }
  | { status: 'denied' | 'off' | 'error'; message: string }
  | { status: 'ready'; coords: LatLng };

// Follows the user's position while the screen is open (updates every ~10 m).
// Checks again when the user comes back from phone Settings after allowing location.
export function useLiveLocation() {
  const [location, setLocation] = useState<LiveLocation>({ status: 'loading' });
  const subscription = useRef<Location.LocationSubscription | null>(null);
  const starting = useRef(false); // only one start at a time
  const mounted = useRef(true);

  // `ask` = may show the permission pop-up (first open, or the user tapped). When the app just
  // comes back to the front we only CHECK, otherwise the pop-up could loop (see ensureLocationPermission).
  const start = useCallback(async (ask: boolean = true) => {
    if (starting.current) return;
    starting.current = true;
    subscription.current?.remove();
    subscription.current = null;
    try {
      if (!(await ensureLocationPermission(ask))) return setLocation({ status: 'denied', message: 'GuardianX is not allowed to use location. Tap to allow it in Settings.' });
      if (!(await withTimeout(Location.hasServicesEnabledAsync(), 5000, true))) return setLocation({ status: 'off', message: 'Location is turned off. Tap to turn it on.' });
      // Show the phone's last known position at once (no GPS wait); the watch below refines it.
      const last = await withTimeout(Location.getLastKnownPositionAsync(), 3000, null);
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
      const watcher = await Location.watchPositionAsync(
        { accuracy: Location.Accuracy.High, distanceInterval: 10, timeInterval: 5000 },
        pos => {
          gotPreciseFix = true;
          setLocation({ status: 'ready', coords: { latitude: pos.coords.latitude, longitude: pos.coords.longitude } });
        }
      );
      // The screen may have closed while we were waiting: then stop the watcher straight away.
      if (mounted.current) subscription.current = watcher;
      else watcher.remove();
    } catch {
      setLocation({ status: 'error', message: "Couldn't get your location. Tap to try again." });
    } finally {
      starting.current = false;
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    // start() only sets state after awaiting the permission check, so this cannot loop.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    start();
    // expo-location pauses and resumes the watcher itself when the app goes to the background.
    // Restarting it on every return crashed the app (ConcurrentModificationException), so we only
    // start again when no watcher is running, e.g. after the user turned location on in Settings.
    const sub = AppState.addEventListener('change', s => {
      if (s === 'active' && !subscription.current) start(false);
    });
    return () => {
      mounted.current = false;
      sub.remove();
      subscription.current?.remove();
      subscription.current = null;
    };
  }, [start]);

  // Turning Location on from the quick-settings panel (swiping down) does not count as leaving
  // the app, so the AppState check above never runs and the Map kept saying "location is off".
  // While location is off or not allowed, quietly check again every 3 s and start once it is fixed.
  const blocked = location.status === 'off' || location.status === 'denied';
  useEffect(() => {
    if (!blocked) return;
    const id = setInterval(async () => {
      const perm = await Location.getForegroundPermissionsAsync().catch(() => null);
      const on = await Location.hasServicesEnabledAsync().catch(() => false);
      if (perm?.granted && on) start(false);
    }, 3000);
    return () => clearInterval(id);
  }, [blocked, start]);

  return { location, retry: () => start(true) };
}
