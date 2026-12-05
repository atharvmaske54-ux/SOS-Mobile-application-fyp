import Constants, { ExecutionEnvironment } from 'expo-constants';
import { requireOptionalNativeModule } from 'expo-modules-core';
import { Platform } from 'react-native';

export type SpeechAvailability = {
  available: boolean;
  requiresDevBuild: boolean;
  reason?: string;
};

type SpeechModuleType = typeof import('expo-speech-recognition').ExpoSpeechRecognitionModule;

const isExpoGo = Constants.executionEnvironment === ExecutionEnvironment.StoreClient;

function getSpeechModule(): SpeechModuleType | null {
  if (Platform.OS === 'web') {
    const hasWebSpeech =
      typeof window !== 'undefined' &&
      ('SpeechRecognition' in window || 'webkitSpeechRecognition' in window);
    if (!hasWebSpeech) return null;
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const mod = require('expo-speech-recognition') as typeof import('expo-speech-recognition');
      return mod.ExpoSpeechRecognitionModule;
    } catch {
      return null;
    }
  }

  // In Expo Go, ExpoSpeechRecognition is not part of the prebuilt client binary.
  if (isExpoGo) return null;

  const nativeMod = requireOptionalNativeModule('ExpoSpeechRecognition');
  if (!nativeMod) return null;

  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require('expo-speech-recognition') as typeof import('expo-speech-recognition');
    return mod.ExpoSpeechRecognitionModule;
  } catch {
    return null;
  }
}

export function getSpeechRecognitionAvailability(): SpeechAvailability {
  if (Platform.OS === 'web') {
    const mod = getSpeechModule();
    if (!mod) {
      return {
        available: false,
        requiresDevBuild: false,
        reason: 'This browser does not support the Web Speech API.',
      };
    }
    return { available: true, requiresDevBuild: false };
  }

  if (isExpoGo) {
    return {
      available: false,
      requiresDevBuild: true,
      reason:
        'Live microphone speech recognition uses native Android/iOS SpeechRecognizer APIs that are not bundled in Expo Go. Run a Development Build (npx expo run:android) to use live voice recognition.',
    };
  }

  const mod = getSpeechModule();
  if (!mod) {
    return {
      available: false,
      requiresDevBuild: true,
      reason: 'Speech recognition native module is not available in this build.',
    };
  }

  try {
    if (!mod.isRecognitionAvailable()) {
      return {
        available: false,
        requiresDevBuild: false,
        reason: 'Speech recognition service is disabled or missing on this device (check Google Speech Services).',
      };
    }
  } catch {
    return {
      available: false,
      requiresDevBuild: false,
      reason: 'Could not verify speech recognition availability on this device.',
    };
  }

  return { available: true, requiresDevBuild: false };
}

export async function getVoicePermissionsStatus(): Promise<{ granted: boolean; canAskAgain: boolean }> {
  const mod = getSpeechModule();
  if (!mod) return { granted: false, canAskAgain: false };
  try {
    const res = await mod.getPermissionsAsync();
    return { granted: res.granted, canAskAgain: res.canAskAgain };
  } catch {
    return { granted: false, canAskAgain: false };
  }
}

export async function requestVoicePermissions(): Promise<{ granted: boolean; canAskAgain: boolean }> {
  const mod = getSpeechModule();
  if (!mod) return { granted: false, canAskAgain: false };
  try {
    const res = await mod.requestPermissionsAsync();
    return { granted: res.granted, canAskAgain: res.canAskAgain };
  } catch {
    return { granted: false, canAskAgain: false };
  }
}

export type VoiceListenerCallbacks = {
  onResult: (transcripts: string[], isFinal: boolean) => void;
  onError: (code: string, message: string) => void;
  onStart?: () => void;
  onEnd?: () => void;
};

export function startForegroundSpeechRecognition(
  callbacks: VoiceListenerCallbacks,
  contextualPhrase?: string
): { started: boolean; stop: () => void; error?: string } {
  const availability = getSpeechRecognitionAvailability();
  if (!availability.available) {
    return { started: false, stop: () => {}, error: availability.reason };
  }

  const mod = getSpeechModule();
  if (!mod) {
    return { started: false, stop: () => {}, error: 'Speech recognition module unavailable.' };
  }

  const subs: { remove?: () => void }[] = [];
  let stopped = false;

  try {
    subs.push(
      mod.addListener('start', () => {
        if (!stopped) callbacks.onStart?.();
      })
    );
    subs.push(
      mod.addListener('result', event => {
        if (stopped) return;
        const transcripts = (event.results || [])
          .map(r => r.transcript)
          .filter(Boolean);
        if (transcripts.length > 0) {
          callbacks.onResult(transcripts, Boolean(event.isFinal));
        }
      })
    );
    subs.push(
      mod.addListener('error', event => {
        if (!stopped) callbacks.onError(event.error || 'unknown', event.message || 'Speech recognition error');
      })
    );
    subs.push(
      mod.addListener('end', () => {
        if (!stopped) callbacks.onEnd?.();
      })
    );

    mod.start({
      lang: 'en-US',
      interimResults: true,
      maxAlternatives: 3,
      continuous: true,
      ...(contextualPhrase ? { contextualStrings: [contextualPhrase] } : {}),
    });

    return {
      started: true,
      stop: () => {
        if (stopped) return;
        stopped = true;
        subs.forEach(s => {
          try {
            s.remove?.();
          } catch {}
        });
        try {
          mod.stop();
        } catch {}
      },
    };
  } catch (e) {
    subs.forEach(s => {
      try {
        s.remove?.();
      } catch {}
    });
    return {
      started: false,
      stop: () => {},
      error: e instanceof Error ? e.message : 'Failed to start speech recognition.',
    };
  }
}
