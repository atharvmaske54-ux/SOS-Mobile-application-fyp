import * as Location from 'expo-location';
import * as SMS from 'expo-sms';
import { EmergencyContact, LatLng, ServiceResult, SosSession } from '../types';
import { apiRequest } from './api';
import { reverseGeocode } from './locationService';

export type LatestLocationInfo = {
  coords: LatLng | null;
  address: string;
  mapsLink: string;
};

// Obtains the latest available GPS location without throwing or blocking emergency SOS.
export async function getLatestAvailableLocation(
  fallbackCoords?: LatLng | null
): Promise<LatestLocationInfo> {
  let coords: LatLng | null = fallbackCoords ?? null;

  try {
    const perm = await Location.getForegroundPermissionsAsync();
    const granted = perm.granted || (await Location.requestForegroundPermissionsAsync()).status === 'granted';

    if (granted) {
      const enabled = await Location.hasServicesEnabledAsync().catch(() => false);
      if (enabled) {
        try {
          const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
          coords = { latitude: pos.coords.latitude, longitude: pos.coords.longitude };
        } catch {
          try {
            const last = await Location.getLastKnownPositionAsync();
            if (last) {
              coords = { latitude: last.coords.latitude, longitude: last.coords.longitude };
            }
          } catch {}
        }
      } else {
        try {
          const last = await Location.getLastKnownPositionAsync();
          if (last) {
            coords = { latitude: last.coords.latitude, longitude: last.coords.longitude };
          }
        } catch {}
      }
    }
  } catch {}

  if (coords) {
    const address = await reverseGeocode(coords);
    const mapsLink = `https://maps.google.com/?q=${coords.latitude},${coords.longitude}`;
    return { coords, address, mapsLink };
  }

  return {
    coords: null,
    address: 'Location unavailable',
    mapsLink: 'Location unavailable',
  };
}

export type DispatchSosResult = {
  backendOk: boolean;
  smsAttempted: boolean;
  location: LatestLocationInfo;
  sosSession?: SosSession | null;
  error?: string;
};

// Sends an SOS alert through the existing backend SOS endpoint and SMS composer when available.
export async function dispatchEmergencySOS(options: {
  mode: 'instant' | 'timer_expired' | 'voice';
  contacts: EmergencyContact[];
  fallbackCoords?: LatLng | null;
}): Promise<ServiceResult<DispatchSosResult>> {
  const location = await getLatestAvailableLocation(options.fallbackCoords);

  const backendRes = await apiRequest<{ sosSession: SosSession }>('/sos/trigger', {
    method: 'POST',
    body: {
      mode: options.mode,
      ...(location.coords ? { latitude: location.coords.latitude, longitude: location.coords.longitude } : {}),
      locationAddress: location.address,
      automatedSms: true,
    },
  });

  let smsAttempted = false;
  if (options.contacts.length > 0) {
    try {
      const isAvailable = await SMS.isAvailableAsync();
      if (isAvailable) {
        const message =
          options.mode === 'timer_expired'
            ? `EMERGENCY! My Safety Check-In timer expired without confirmation. My latest location: ${location.mapsLink}`
            : options.mode === 'voice'
              ? `EMERGENCY VOICE SOS! I triggered my emergency voice phrase. My current location: ${location.mapsLink}`
              : `EMERGENCY! I need help. My current location: ${location.mapsLink}`;
        await SMS.sendSMSAsync(
          options.contacts.map(c => c.phone),
          message
        );
        smsAttempted = true;
      }
    } catch {
      // Keep going so backend SOS status is still reported cleanly.
    }
  }

  if (!backendRes.ok && (options.mode === 'voice' || !smsAttempted)) {
    return { ok: false, error: backendRes.error };
  }

  return {
    ok: true,
    data: {
      backendOk: backendRes.ok,
      smsAttempted,
      location,
      sosSession: backendRes.ok ? backendRes.data.sosSession : null,
      ...(backendRes.ok ? {} : { error: backendRes.error }),
    },
  };
}

export async function getActiveSOS(): Promise<ServiceResult<SosSession | null>> {
  const res = await apiRequest<{ hasActiveSOS: boolean; sosSession: SosSession | null }>('/sos/active');
  if (!res.ok) return res;
  return { ok: true, data: res.data.hasActiveSOS ? res.data.sosSession : null };
}

export async function cancelActiveSOS(sosId?: string, reason?: string): Promise<ServiceResult<SosSession>> {
  const res = await apiRequest<{ sosSession: SosSession }>('/sos/cancel', {
    method: 'POST',
    body: {
      ...(sosId ? { sosId } : {}),
      ...(reason ? { reason } : {}),
    },
  });
  if (!res.ok) return res;
  return { ok: true, data: res.data.sosSession };
}

