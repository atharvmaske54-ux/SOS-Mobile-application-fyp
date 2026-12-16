import { AppState, Linking } from 'react-native';
import * as SMS from 'expo-sms';

export type SmsResult = { ok: true } | { ok: false; error: string };

// How long we wait for the messaging app to come to the front.
const OPEN_WAIT_MS = 3000;

// Keep only "+" and digits, so "+91 98765-43210" becomes "+919876543210".
export const cleanPhone = (phone: string) => phone.replace(/[^\d+]/g, '');

// Resolves true as soon as our app goes to the background (the messaging app opened over it),
// or false if that does not happen within OPEN_WAIT_MS.
function waitForAppToLeave(): Promise<boolean> {
  return new Promise(resolve => {
    if (AppState.currentState !== 'active') return resolve(true);
    const timer = setTimeout(() => {
      sub.remove();
      resolve(false);
    }, OPEN_WAIT_MS);
    const sub = AppState.addEventListener('change', state => {
      if (state !== 'active') {
        clearTimeout(timer);
        sub.remove();
        resolve(true);
      }
    });
  });
}

// Opens the phone's messaging app with the numbers and text filled in. The user taps Send.
// 1. expo-sms (the normal way).
// 2. If the messaging app did not open, the standard "sms:" link, which every SMS app handles.
// It never stays silent: it returns ok, or an error message to show the user.
export async function openSmsComposer(phones: string[], message: string): Promise<SmsResult> {
  const numbers = phones.map(cleanPhone).filter(Boolean);
  if (numbers.length === 0) return { ok: false, error: 'No valid phone numbers to message.' };

  // Step 1: expo-sms. Its promise only settles when the user comes back, so we do not wait for it;
  // we watch whether our app went to the background instead.
  if (await SMS.isAvailableAsync().catch(() => false)) {
    let failed = false;
    SMS.sendSMSAsync(numbers, message).catch(() => {
      failed = true;
    });
    if ((await waitForAppToLeave()) && !failed) return { ok: true };
  }

  // Step 2: the "sms:" link. Android messaging apps accept numbers separated by commas.
  try {
    const opened = waitForAppToLeave();
    await Linking.openURL(`sms:${numbers.join(',')}?body=${encodeURIComponent(message)}`);
    if (await opened) return { ok: true };
  } catch {
    // fall through to the error below
  }
  return { ok: false, error: 'Could not open your messaging app. Check that a default SMS app is set in phone Settings.' };
}
