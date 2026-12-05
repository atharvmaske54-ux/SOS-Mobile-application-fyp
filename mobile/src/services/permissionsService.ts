import { Linking } from 'react-native';
import * as Location from 'expo-location';
import * as SMS from 'expo-sms';
import { getRecordingPermissionsAsync, requestRecordingPermissionsAsync } from 'expo-audio';

export type PermissionKind = 'location' | 'microphone';
export type PermissionState = { granted: boolean; canAskAgain: boolean };

const getters = {
  location: Location.getForegroundPermissionsAsync,
  microphone: getRecordingPermissionsAsync,
};
const requesters = {
  location: Location.requestForegroundPermissionsAsync,
  microphone: requestRecordingPermissionsAsync,
};

export async function getPermission(kind: PermissionKind): Promise<PermissionState> {
  try {
    const { granted, canAskAgain } = await getters[kind]();
    return { granted, canAskAgain };
  } catch {
    return { granted: false, canAskAgain: false };
  }
}

// Android only shows the system dialog while canAskAgain is true. After "Don't ask again"
// the only way to grant (or to revoke) a permission is the phone's Settings app.
export async function requestOrOpenSettings(kind: PermissionKind): Promise<PermissionState> {
  const current = await getPermission(kind);
  if (current.granted || !current.canAskAgain) {
    await Linking.openSettings();
    return current;
  }
  const { granted, canAskAgain } = await requesters[kind]();
  return { granted, canAskAgain };
}

// SMS needs no permission: expo-sms opens the phone's messaging app. It is only missing
// on devices without SMS (e.g. some tablets and emulators).
export const isSmsAvailable = () => SMS.isAvailableAsync().catch(() => false);
