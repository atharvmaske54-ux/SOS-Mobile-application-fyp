import { useCallback, useEffect, useRef, useState } from 'react';
import { LatLng, SafeSpot } from '../types';
import { getSafeSpots } from '../services/safeSpotsService';
import { haversineMeters } from '../logic/navigation';

const REFRESH_AFTER_M = 1000;

// Safe Spots around the user. Loaded once, then again only after moving about 1 km,
// so normal GPS updates never reload them or redraw the markers.
export function useSafeSpots(user: LatLng | null) {
  const [spots, setSpots] = useState<SafeSpot[]>([]);
  const [error, setError] = useState<string | null>(null);
  const loadedAt = useRef<LatLng | null>(null);

  const load = useCallback((point: LatLng) => {
    loadedAt.current = point;
    getSafeSpots(point).then(result => {
      if (result.ok) {
        setSpots(result.data);
        setError(null);
      } else {
        setError(result.error);
      }
    });
  }, []);

  useEffect(() => {
    if (!user) return;
    if (loadedAt.current && haversineMeters(loadedAt.current, user) < REFRESH_AFTER_M) return;
    load(user);
  }, [user, load]);

  return { spots, error, retry: () => user && load(user) };
}
