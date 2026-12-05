import Constants, { ExecutionEnvironment } from 'expo-constants';
import { Platform } from 'react-native';
import { ServiceResult } from '../types';

// Google Sign-In uses native Android code that is not inside the Expo Go app,
// so it only works in a development build (npx expo run:android).
export const isExpoGo = Constants.executionEnvironment === ExecutionEnvironment.StoreClient;

const WEB_CLIENT_ID = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID ?? '';

// Loaded lazily: importing the library at the top would crash Expo Go on start-up.
function loadGoogleSignin() {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require('@react-native-google-signin/google-signin') as typeof import('@react-native-google-signin/google-signin');
}

export type GoogleTokenResult = ServiceResult<string> | { ok: false; cancelled: true; error: '' };

// Opens Google's account picker and returns the ID token the backend will verify.
export async function getGoogleIdToken(): Promise<GoogleTokenResult> {
  if (Platform.OS === 'web') {
    return {
      ok: false,
      error: 'Google sign-in is supported in the Android development build. On Web, please log in with email and password.',
    };
  }
  if (isExpoGo) {
    return { ok: false, error: 'Google sign-in needs the GuardianX development build. In Expo Go, please log in with email.' };
  }
  if (!WEB_CLIENT_ID) {
    return { ok: false, error: 'Google sign-in is not set up yet. Add EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID to mobile/.env.' };
  }

  const { GoogleSignin, isErrorWithCode, isSuccessResponse, statusCodes } = loadGoogleSignin();
  try {
    // webClientId makes Google return an ID token that our backend can check.
    GoogleSignin.configure({ webClientId: WEB_CLIENT_ID });
    await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
    const response = await GoogleSignin.signIn();
    if (!isSuccessResponse(response)) return { ok: false, cancelled: true, error: '' };
    const idToken = response.data.idToken;
    return idToken ? { ok: true, data: idToken } : { ok: false, error: 'Google did not return a sign-in token. Please try again.' };
  } catch (e) {
    if (isErrorWithCode(e)) {
      if (e.code === statusCodes.SIGN_IN_CANCELLED) return { ok: false, cancelled: true, error: '' };
      if (e.code === statusCodes.IN_PROGRESS) return { ok: false, error: 'Google sign-in is already open.' };
      if (e.code === statusCodes.PLAY_SERVICES_NOT_AVAILABLE) {
        return { ok: false, error: 'Google Play Services is missing or out of date on this phone.' };
      }
    }
    return { ok: false, error: 'Google sign-in failed. Please try again or use email.' };
  }
}

export async function signOutOfGoogle(): Promise<void> {
  if (Platform.OS === 'web' || isExpoGo || !WEB_CLIENT_ID) return;
  try {
    await loadGoogleSignin().GoogleSignin.signOut();
  } catch {
    // Not signed in with Google: nothing to do.
  }
}
