import * as Location from 'expo-location';
import { LatLng, LiveShareSession, ServiceResult } from '../types';
import { LiveShareDuration, isValidLiveShareDuration } from '../logic/trackingTimers';
import { apiRequest } from './api';
import { ensureLocationPermission } from './locationService';

export type GpsAcquireResult =
  | { ok: true; coords: LatLng; accuracy?: number }
  | { ok: false; reason: 'denied' | 'off' | 'error'; canAskAgain?: boolean; error: string };

// Requests foreground location permission and obtains actual GPS coordinates.
export async function acquireCurrentGps(): Promise<GpsAcquireResult> {
  try {
    // Check first, ask only if missing (asking when already granted flashes a pop-up on some phones).
    const granted = await ensureLocationPermission(true);
    const { canAskAgain } = await Location.getForegroundPermissionsAsync();
    if (!granted) {
      return {
        ok: false,
        reason: 'denied',
        canAskAgain,
        error: 'Location permission is required to share your live location.',
      };
    }

    const servicesEnabled = await Location.hasServicesEnabledAsync();
    if (!servicesEnabled) {
      return {
        ok: false,
        reason: 'off',
        error: 'Location services are turned off on your device. Please enable GPS to continue.',
      };
    }

    let pos: Location.LocationObject;
    try {
      pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
    } catch {
      pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
    }

    return {
      ok: true,
      coords: {
        latitude: pos.coords.latitude,
        longitude: pos.coords.longitude,
      },
      accuracy: pos.coords.accuracy ?? undefined,
    };
  } catch {
    return {
      ok: false,
      reason: 'error',
      error: 'Unable to obtain your GPS coordinates. Please move to an open area and try again.',
    };
  }
}

// Starts a live-location tracking session associated with the authenticated user.
export async function startLiveShareSession(
  durationMinutes: LiveShareDuration,
  coords: LatLng,
  accuracy?: number
): Promise<ServiceResult<LiveShareSession>> {
  if (!isValidLiveShareDuration(durationMinutes)) {
    return { ok: false, error: 'Please select 15, 30, or 60 minutes.' };
  }

  const res = await apiRequest<{ session: LiveShareSession }>('/live-share/start', {
    method: 'POST',
    body: {
      durationMinutes,
      latitude: coords.latitude,
      longitude: coords.longitude,
      accuracy,
    },
  });

  if (!res.ok) return res;
  return { ok: true, data: res.data.session };
}

export async function sendLiveShareUpdate(
  sessionId: string,
  coords: LatLng,
  accuracy?: number
): Promise<ServiceResult<LiveShareSession> & { expired?: boolean }> {
  const res = await apiRequest<{ session: LiveShareSession; expired?: boolean }>('/live-share/update', {
    method: 'POST',
    body: {
      sessionId,
      latitude: coords.latitude,
      longitude: coords.longitude,
      accuracy,
    },
  });

  if (!res.ok) {
    const expired = res.error.toLowerCase().includes('expired') || res.error.toLowerCase().includes('no longer active') || res.error.toLowerCase().includes('not found');
    return { ...res, expired };
  }
  return { ok: true, data: res.data.session };
}

export async function stopLiveShareSession(
  sessionId?: string,
  reason: 'stopped' | 'expired' = 'stopped'
): Promise<ServiceResult<void>> {
  const res = await apiRequest('/live-share/stop', {
    method: 'POST',
    body: { sessionId, reason },
  });
  if (!res.ok) return res;
  return { ok: true, data: undefined };
}

export async function fetchActiveLiveShare(): Promise<ServiceResult<LiveShareSession | null>> {
  const res = await apiRequest<{ hasActiveSession: boolean; session: LiveShareSession | null }>('/live-share/active');
  if (!res.ok) return res;
  return { ok: true, data: res.data.hasActiveSession ? res.data.session : null };
}

export async function watchLiveGps(
  onUpdate: (coords: LatLng, accuracy?: number) => void
): Promise<Location.LocationSubscription> {
  return Location.watchPositionAsync(
    {
      accuracy: Location.Accuracy.High,
      distanceInterval: 10,
      timeInterval: 10000,
    },
    pos => {
      onUpdate(
        { latitude: pos.coords.latitude, longitude: pos.coords.longitude },
        pos.coords.accuracy ?? undefined
      );
    }
  );
}

