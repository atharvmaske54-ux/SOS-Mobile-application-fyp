import { useCallback, useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { getCurrentLocation, LocationResult } from '../services/locationService';

// Current address for the Home card, with a 'loading' state while the GPS fix is found.
// Re-checks when the user returns to the app, e.g. after turning location on in Settings.
export function useCurrentAddress() {
  const [result, setResult] = useState<LocationResult | 'loading'>('loading');

  const load = useCallback(() => {
    getCurrentLocation().then(setResult);
  }, []);

  // Called from a tap: show the spinner again while retrying.
  const refresh = useCallback(() => {
    setResult('loading');
    load();
  }, [load]);

  useEffect(() => {
    load();
    const sub = AppState.addEventListener('change', state => {
      if (state === 'active') load();
    });
    return () => sub.remove();
  }, [load]);

  return { result, refresh };
}
