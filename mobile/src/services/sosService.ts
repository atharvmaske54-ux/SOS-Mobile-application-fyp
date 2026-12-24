import * as Location from 'expo-location';
import { EmergencyContact, LatLng, ServiceResult, SosSession } from '../types';
import { apiRequest } from './api';
import { getFastPosition, reverseGeocode, withTimeout } from './locationService';
import { sendSosNatively } from './floatingSosService';
import { callAfterMessagingApp, startCallNow } from './sosCallService';
import { openSmsComposer } from './smsService';

export type LatestLocationInfo = {
  coords: LatLng | null;
  address: string;
  mapsLink: string;
};

// SOS must never wait long for GPS: at most ~4 s for a fix, then the best position we have.
const SOS_GPS_TIMEOUT_MS = 4000;
// The street name is only a nice-to-have in the alert; the maps link is what contacts use.
const SOS_ADDRESS_TIMEOUT_MS = 1500;

// Obtains the latest available GPS location quickly, without throwing or blocking emergency SOS.
export async function getLatestAvailableLocation(
  fallbackCoords?: LatLng | null
): Promise<LatestLocationInfo> {
  let coords: LatLng | null = null;

  try {
    const perm = await Location.getForegroundPermissionsAsync();
    const granted = perm.granted || (await Location.requestForegroundPermissionsAsync()).status === 'granted';
    if (granted) {
      coords = await getFastPosition({ timeoutMs: SOS_GPS_TIMEOUT_MS });
    }
  } catch {}

  coords = coords ?? fallbackCoords ?? null;

  if (coords) {
    const mapsLink = `https://maps.google.com/?q=${coords.latitude},${coords.longitude}`;
    const rawCoords = `${coords.latitude.toFixed(4)}, ${coords.longitude.toFixed(4)}`;
    const address = await withTimeout(reverseGeocode(coords), SOS_ADDRESS_TIMEOUT_MS, rawCoords);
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
  // Set when the SMS was sent automatically instead of opening the messaging app.
  smsSent?: { sent: number; total: number };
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

  // Start the server call but do NOT wait for it: the SMS to trusted contacts opens straight away,
  // even if the free server is waking up (that can take 30+ seconds) or the phone is offline.
  const backendPromise = apiRequest<{ sosSession: SosSession }>('/sos/trigger', {
    method: 'POST',
    body: {
      mode: options.mode,
      ...(location.coords ? { latitude: location.coords.latitude, longitude: location.coords.longitude } : {}),
      locationAddress: location.address,
      automatedSms: true,
    },
  });

  let smsAttempted = false;
  let smsSent: DispatchSosResult['smsSent'];

  // SOS button: if the user allowed SMS for the Floating SOS bubble, use the same native code.
  if (options.mode === 'instant' && options.contacts.length > 0) {
    const native = await sendSosNatively(location.coords);
    if (native && native.sent > 0) {
      smsAttempted = true;
      smsSent = { sent: native.sent, total: native.total };
    }
  }

  // Otherwise (or if nothing could be sent) open the messaging app, as before.
  if (!smsAttempted && options.contacts.length > 0) {
    try {
      const message =
        options.mode === 'timer_expired'
          ? `EMERGENCY! My Safety Check-In timer expired without confirmation. My latest location: ${location.mapsLink}`
          : options.mode === 'voice'
            ? `EMERGENCY VOICE SOS! I triggered my emergency voice phrase. My current location: ${location.mapsLink}`
            : `EMERGENCY! I need help. My current location: ${location.mapsLink}`;
      // Opens the messaging app (with a fallback). It answers within a few seconds, so SOS
      // never hangs waiting for the user to come back from the messaging app.
      const sms = await openSmsComposer(options.contacts.map(c => c.phone), message);
      smsAttempted = sms.ok;
      // SOS button only: the call that native triggerSos() would have started.
      if (options.mode === 'instant') {
        if (sms.ok) callAfterMessagingApp();
        else startCallNow();
      }
    } catch {
      // Keep going so backend SOS status is still reported cleanly.
    }
  }

  const backendRes = await backendPromise;

  if (!backendRes.ok && (options.mode === 'voice' || !smsAttempted)) {
    return { ok: false, error: backendRes.error };
  }

  return {
    ok: true,
    data: {
      backendOk: backendRes.ok,
      smsAttempted,
      ...(smsSent ? { smsSent } : {}),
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

