import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { getCurrentLocation, LocationResult } from '../services/locationService';

// Current address for the Home card, with a 'loading' state while the GPS fix is found.
// Re-checks when the user returns to the app, e.g. after turning location on in Settings.
export function useCurrentAddress() {
  const [result, setResult] = useState<LocationResult | 'loading'>('loading');

  // `ask` = may show the permission pop-up. Only on first load and on a tap, never when the app
  // merely comes back to the front (that caused an endless pop-up loop, see ensureLocationPermission).
  const loading = useRef(false);
  const load = useCallback((ask: boolean) => {
    if (loading.current) return; // one lookup at a time
    loading.current = true;
    getCurrentLocation({ ask })
      .then(setResult)
      .finally(() => {
        loading.current = false;
      });
  }, []);

  // Called from a tap: show the spinner again while retrying.
  const refresh = useCallback(() => {
    setResult('loading');
    load(true);
  }, [load]);

  useEffect(() => {
    load(true);
    const sub = AppState.addEventListener('change', state => {
      if (state === 'active') load(false);
    });
    return () => sub.remove();
  }, [load]);

  return { result, refresh };
}
