import { PermissionsAndroid, Platform } from 'react-native';
import { NativeModule, requireOptionalNativeModule } from 'expo';
import * as Location from 'expo-location';
import { EmergencyContact, LatLng, SosSession } from '../types';
import { apiRequest } from './api';

// JavaScript side of the Floating SOS bubble. The bubble itself, the location lookup and the SMS
// are native Kotlin (modules/floating-sos), so they work even when this code is not running.

export type FloatingSosState = {
  enabled: boolean; // the switch in Settings
  running: boolean; // the bubble is on screen right now
  autoStartNavigation: boolean;
  canDrawOverlays: boolean;
  ignoresBatteryOptimizations: boolean;
  contacts: number;
};

export type NativeSosResult = { id: string; sent: number; total: number; error: string | null };

type PendingSos = {
  id: string;
  userId: string;
  timestamp: number;
  latitude?: number;
  longitude?: number;
};

type CallEvent = { active: boolean; onOverlay: boolean; title: string | null; text: string; secondsLeft: number; testMode: boolean };

declare class FloatingSosNative extends NativeModule<{ onSos: () => void; onStateChange: () => void; onCall: (event: CallEvent) => void }> {
  getState(): FloatingSosState;
  start(keepOn: boolean, color: string): string | null;
  stop(): void;
  setAutoStartNavigation(on: boolean): void;
  syncContacts(phones: string[], primaryName: string, userId: string | null): void;
  clearUser(): void;
  triggerSos(source: string, latitude: number | null, longitude: number | null): Promise<NativeSosResult>;
  getPending(): string[];
  removePending(id: string): void;
  openOverlaySettings(): void;
  requestIgnoreBattery(): void;
  // Call after SOS (used by sosCallService.ts)
  getCallSettings(): { target: string; testMode: boolean; testNumber: string };
  setCallTarget(target: string): void;
  setTestMode(on: boolean): void;
  setTestNumber(number: string): string | null;
  syncStations(json: string): void;
  previewCall(target: string): Promise<{ label: string; text: string; error: string | null }>;
  openDialer(target: string): Promise<string | null>;
  startCallAfterSos(): Promise<void>;
  cancelCall(): void;
  getCallLog(): string[];
  markCallUploaded(id: string): void;
}

// null in Expo Go, on iOS, on web, and in APKs built before this feature.
export const native = Platform.OS === 'android' ? requireOptionalNativeModule<FloatingSosNative>('FloatingSos') : null;

export const isSupported = native !== null;

export const getState = () => native?.getState() ?? null;

// ---------- Permissions ----------

export type FloatingPermission = 'location' | 'sms' | 'overlay' | 'call' | 'notifications' | 'battery' | 'backgroundLocation';
export type FloatingPermissions = Record<FloatingPermission, boolean>;

// Only checks; never shows a system dialog, so it is safe to call every time the app opens.
export async function getPermissions(): Promise<FloatingPermissions> {
  const state = getState();
  const has = (name: Parameters<typeof PermissionsAndroid.check>[0]) => PermissionsAndroid.check(name).catch(() => false);
  const P = PermissionsAndroid.PERMISSIONS;
  const version = Number(Platform.Version);
  const [location, sms, call, notifications, backgroundLocation] = await Promise.all([
    has(P.ACCESS_FINE_LOCATION),
    has(P.SEND_SMS),
    has(P.CALL_PHONE),
    version >= 33 ? has(P.POST_NOTIFICATIONS) : true, // automatic before Android 13
    version >= 29 ? has(P.ACCESS_BACKGROUND_LOCATION) : true, // automatic before Android 10
  ]);
  return {
    location,
    sms,
    call,
    notifications,
    backgroundLocation,
    overlay: state?.canDrawOverlays ?? false,
    battery: state?.ignoresBatteryOptimizations ?? false,
  };
}

// The bubble cannot do its job without these three; the others are recommended.
export const hasRequired = (p: FloatingPermissions) => p.location && p.sms && p.overlay;

// Shows the system dialog (or settings page) for one permission. Called only from a button tap.
// Returns false when Android will not show the dialog any more, so the user must use App settings.
export async function requestPermission(kind: FloatingPermission): Promise<boolean> {
  const P = PermissionsAndroid.PERMISSIONS;
  const ask = async (name: Parameters<typeof PermissionsAndroid.request>[0]) =>
    (await PermissionsAndroid.request(name)) !== PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN;
  switch (kind) {
    case 'overlay':
      native?.openOverlaySettings();
      return true;
    case 'battery':
      native?.requestIgnoreBattery();
      return true;
    case 'sms':
      return ask(P.SEND_SMS);
    case 'call':
      return ask(P.CALL_PHONE);
    case 'notifications':
      return ask(P.POST_NOTIFICATIONS);
    case 'location': {
      const result = await Location.requestForegroundPermissionsAsync();
      return result.granted || result.canAskAgain;
    }
    case 'backgroundLocation': {
      const result = await Location.requestBackgroundPermissionsAsync();
      return result.granted || result.canAskAgain;
    }
  }
}

// ---------- Bubble on / off ----------

// Both return null when the bubble started, otherwise the reason to show the user.
export const turnOn = (color: string) => native?.start(true, color) ?? null;
export const turnOff = () => native?.stop();
export const setAutoStartNavigation = (on: boolean) => native?.setAutoStartNavigation(on);

// Navigation can show the bubble for the trip only, without touching the Settings switch.
export function startForNavigation(color: string) {
  const state = getState();
  if (state?.autoStartNavigation && !state.running) native?.start(false, color);
}
export function stopAfterNavigation() {
  const state = getState();
  if (state?.running && !state.enabled) native?.stop();
}

export function onStateChange(listener: () => void) {
  const sub = native?.addListener('onStateChange', listener);
  return () => sub?.remove();
}

// ---------- Contacts copy for native code ----------

// Called wherever the contact list is saved. userId is left out when only the contacts changed.
export function syncContacts(contacts: EmergencyContact[], userId?: string) {
  try {
    native?.syncContacts(contacts.map(c => c.phone), contacts[0]?.name ?? '', userId ?? null);
  } catch {
    // The app must keep working even if the native copy fails.
  }
}

// Logout: removes the native contacts and switches the bubble off.
export function clearUser() {
  try {
    native?.clearUser();
  } catch {}
}

// ---------- SOS ----------

// The app's own SOS button uses the same native triggerSos() as the bubble, but only when the user
// has allowed SMS. Returns null when it cannot be used, and the app opens the SMS composer instead.
export async function sendSosNatively(coords: LatLng | null): Promise<NativeSosResult | null> {
  if (!native) return null;
  try {
    if (!(await PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.SEND_SMS))) return null;
    return await native.triggerSos('app', coords?.latitude ?? null, coords?.longitude ?? null);
  } catch {
    return null;
  }
}

let uploading = false;
let uploadAgain = false; // another SOS arrived while uploading

// Sends SOS records made by the bubble or notification to the server. A record is deleted from the
// phone only after the server has it, so nothing is lost offline. Returns true if any was uploaded.
export async function uploadPendingSos(userId: string): Promise<boolean> {
  if (!native) return false;
  if (uploading) {
    uploadAgain = true;
    return false;
  }
  uploading = true;
  let uploaded = false;
  try {
    for (const text of native.getPending()) {
      const sos = JSON.parse(text) as PendingSos;
      if (sos.userId !== userId) continue; // made by another account on this phone

      const hasCoords = typeof sos.latitude === 'number' && typeof sos.longitude === 'number';
      const position = hasCoords ? { latitude: sos.latitude, longitude: sos.longitude } : {};

      // The server allows one active SOS per user: if there is one already, just move it.
      const active = await apiRequest<{ sosSession: SosSession | null }>('/sos/active');
      if (!active.ok) break; // offline: try again next time
      if (!active.data.sosSession) {
        const saved = await apiRequest('/sos/trigger', {
          method: 'POST',
          body: { mode: 'instant', ...position, triggeredAt: new Date(sos.timestamp).toISOString(), automatedSms: true },
        });
        if (!saved.ok) break;
      } else if (hasCoords) {
        const moved = await apiRequest('/sos/location-update', { method: 'POST', body: position });
        if (!moved.ok) break;
      }
      native.removePending(sos.id);
      uploaded = true;
    }
  } catch {
    // Kept on the phone for the next attempt.
  } finally {
    uploading = false;
  }
  if (uploadAgain) {
    uploadAgain = false;
    uploaded = (await uploadPendingSos(userId)) || uploaded;
  }
  return uploaded;
}

export function onSos(listener: () => void) {
  const sub = native?.addListener('onSos', listener);
  return () => sub?.remove();
}
