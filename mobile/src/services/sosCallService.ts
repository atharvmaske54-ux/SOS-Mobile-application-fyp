import { AppState, Linking } from 'react-native';
import { apiRequest } from './api';
import { native } from './floatingSosService';

// JavaScript side of "After SOS, call ...". The number is chosen, counted down and called in native
// Kotlin (SosCallManager.kt), which also enforces TEST MODE. This file only passes settings on.

export type CallTarget = 'contact' | 'police' | '103' | '1091' | '112' | 'none';

export const CALL_TARGETS: { value: CallTarget; label: string; note: string }[] = [
  { value: 'contact', label: 'Primary trusted contact', note: 'Called automatically' },
  { value: 'police', label: 'Nearest police station', note: 'Called automatically (Mumbai only)' },
  { value: '103', label: 'Women helpline 103 (Mumbai Police)', note: 'Called automatically' },
  { value: '1091', label: 'Women helpline 1091', note: 'Called automatically' },
  { value: '112', label: 'Emergency 112', note: 'Opens the dialer. Android lets only you press Call' },
  { value: 'none', label: "Don't call", note: 'Only the SMS is sent' },
];

export type CallSettings = { target: CallTarget; testMode: boolean; testNumber: string };
export type CallLogEntry = {
  id: string;
  sosId: string | null;
  userId: string;
  target: string;
  label: string;
  testMode: boolean;
  time: number;
  result: string;
  uploaded: boolean;
};

export const isSupported = native !== null;

export const getCallSettings = () => (native?.getCallSettings() as CallSettings | undefined) ?? null;
export const setCallTarget = (target: CallTarget) => native?.setCallTarget(target);
export const setTestMode = (on: boolean) => native?.setTestMode(on);
// Returns the reason when the number is refused (a helpline or a real police station), else null.
export const setTestNumber = (number: string) => native?.setTestNumber(number) ?? null;

// Shows which number would be used, without calling anyone.
export const previewCall = async (target: CallTarget) => (await native?.previewCall(target)) ?? null;

// ---------- Dialer ----------

// Every "Call" button in the app uses this. It opens the dialer with the number filled in; the user
// presses Call. In TEST MODE the native code replaces the number. Returns the reason if it failed.
// target: "police" (nearest station), a helpline, or a contact's phone number.
export async function openDialer(target: string): Promise<string | null> {
  if (native) {
    try {
      return await native.openDialer(target);
    } catch {
      return 'The phone app could not be opened';
    }
  }
  if (target === 'police') return 'Available in the Android app build';
  return Linking.openURL(`tel:${target}`).then(() => null, () => 'Phone dialer is not available on this device.');
}

// ---------- Countdown ----------

export type CallEvent = {
  active: boolean; // false = finished; title and text say what happened
  onOverlay: boolean; // the bubble already shows it on top of everything
  title: string | null;
  text: string;
  secondsLeft: number;
  testMode: boolean;
};

let countdownRunning = false;
native?.addListener('onCall', event => {
  countdownRunning = event.active;
});

export function onCall(listener: (event: CallEvent) => void) {
  const sub = native?.addListener('onCall', listener);
  return () => sub?.remove();
}

export const cancelCall = () => native?.cancelCall();

// Resolves when no countdown is running, so a message box never covers the Cancel button.
export async function waitForCountdown() {
  await new Promise(resolve => setTimeout(resolve, 300)); // let the first event arrive
  for (let i = 0; i < 20 && countdownRunning; i++) await new Promise(resolve => setTimeout(resolve, 500));
}

export const startCallNow = () => void native?.startCallAfterSos().catch(() => {});

// The SMS went through the messaging app (automatic SMS not allowed). Start the call countdown when
// the user comes back from it, so it does not interrupt them while they press Send.
export function callAfterMessagingApp() {
  if (!native) return;
  const leftAt = Date.now();
  const start = () => {
    sub.remove();
    // Much later the user is probably back for another reason.
    if (Date.now() - leftAt < 5 * 60 * 1000) startCallNow();
  };
  const sub = AppState.addEventListener('change', state => {
    if (state === 'active') start();
  });
}

// ---------- Police stations and call log ----------

let stationsSynced = false;

// Refreshes the phone's copy once per app start. If it fails, the copy inside the app is used.
export async function syncPoliceStations() {
  if (!native || stationsSynced) return;
  const result = await apiRequest<{ stations: unknown[] }>('/map/police-stations', { timeoutMs: 60000 });
  if (!result.ok || !result.data.stations?.length) return;
  native.syncStations(JSON.stringify(result.data.stations));
  stationsSynced = true;
}

export const getCallLog = (): CallLogEntry[] => (native?.getCallLog() ?? []).map(text => JSON.parse(text) as CallLogEntry).reverse();

// Adds automatic calls to the SOS record on the server. An entry stays "not uploaded" until the
// server confirms it, e.g. when the SOS itself is not there yet. Older than a day = kept on the phone only.
export async function uploadCallLog(userId: string) {
  for (const entry of getCallLog().reverse()) {
    if (entry.uploaded || entry.userId !== userId || Date.now() - entry.time > 24 * 60 * 60 * 1000) continue;
    const { id, target, label, time, result, testMode } = entry;
    const res = await apiRequest<{ saved: boolean }>('/sos/call-log', { method: 'POST', body: { id, target, label, time, result, testMode } });
    if (!res.ok) return;
    if (res.data.saved) native?.markCallUploaded(id);
  }
}
