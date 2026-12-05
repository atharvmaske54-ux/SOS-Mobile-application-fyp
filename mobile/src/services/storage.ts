import AsyncStorage from '@react-native-async-storage/async-storage';

// Every key the app saves on the phone, in one place.
export const StorageKeys = {
  token: 'authToken',
  user: 'userData',
  contacts: 'contactsCache',
  theme: 'appTheme',
  riskAlerts: 'riskAlertHistory',
  riskZones: 'riskZonesCache',
  liveShareSession: 'liveShareSession',
  checkInTimer: 'checkInTimer',
  activeJourney: 'activeJourney',
  scheduledFakeCall: 'scheduledFakeCall',
  voiceSosSettings: 'voiceSosSettings',
  groupMembers: 'groupMembers',
} as const;

type Key = (typeof StorageKeys)[keyof typeof StorageKeys];

// JSON helpers that never throw: a corrupt or missing value just reads as null,
// so a storage problem can never crash the app (important for SOS).
export async function readJson<T>(key: Key): Promise<T | null> {
  try {
    const raw = await AsyncStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export async function writeJson(key: Key, value: unknown): Promise<void> {
  try {
    await AsyncStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage full or unavailable: the app keeps working with in-memory data.
  }
}

export async function readString(key: Key): Promise<string | null> {
  try {
    return await AsyncStorage.getItem(key);
  } catch {
    return null;
  }
}

export async function writeString(key: Key, value: string): Promise<void> {
  try {
    await AsyncStorage.setItem(key, value);
  } catch {}
}

export async function removeKeys(...keys: Key[]): Promise<void> {
  try {
    await AsyncStorage.multiRemove(keys);
  } catch {}
}
