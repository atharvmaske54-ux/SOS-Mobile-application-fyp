import type { VoiceListeningState } from '../types';

export const DEFAULT_VOICE_SOS_PHRASE = 'help me guardian';
export const VOICE_SOS_COOLDOWN_MS = 15_000;
export const VOICE_SOS_CONFIRMATION_SECONDS = 5;

export function normalizeSpeechText(text: string): string {
  return String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function validateVoicePhrase(phrase: string): string | null {
  const normalized = normalizeSpeechText(phrase);
  if (!normalized) {
    return 'Please enter an activation phrase.';
  }
  if (normalized.length < 5) {
    return 'Activation phrase must be at least 5 characters to avoid accidental triggers.';
  }
  if (normalized.length > 60) {
    return 'Activation phrase must be 60 characters or fewer.';
  }
  const words = normalized.split(' ').filter(Boolean);
  if (words.length < 2 && normalized.length < 7) {
    return 'Use at least two words (e.g. "help me guardian") to prevent false activations.';
  }
  return null;
}

export function matchesActivationPhrase(transcript: string, configuredPhrase: string): boolean {
  const normTranscript = normalizeSpeechText(transcript);
  const normPhrase = normalizeSpeechText(configuredPhrase);
  if (!normTranscript || !normPhrase) return false;

  if (normTranscript === normPhrase) return true;

  // Match whole-word sequence inside a longer spoken sentence.
  return ` ${normTranscript} `.includes(` ${normPhrase} `);
}

export function shouldAcceptVoiceTrigger(params: {
  now?: number;
  lastTriggeredAt: number;
  inFlight: boolean;
  confirming: boolean;
  sosActive: boolean;
}): boolean {
  const now = params.now ?? Date.now();
  if (params.inFlight || params.confirming || params.sosActive) return false;
  if (params.lastTriggeredAt > 0 && now - params.lastTriggeredAt < VOICE_SOS_COOLDOWN_MS) {
    return false;
  }
  return true;
}

export function getListeningStatusMeta(state: VoiceListeningState): {
  label: string;
  tone: 'safe' | 'primary' | 'medium' | 'danger' | 'muted';
  detail: string;
} {
  switch (state) {
    case 'listening_foreground':
      return {
        label: 'Foreground Listening Active',
        tone: 'safe',
        detail: 'Listening while GuardianX is open in the foreground. Recognition pauses automatically when you leave or close the app.',
      };
    case 'paused_background':
      return {
        label: 'Paused (App Backgrounded)',
        tone: 'medium',
        detail: 'OS power rules suspend continuous speech recognition in the background. Listening resumes when you return to GuardianX.',
      };
    case 'confirming':
      return {
        label: 'Phrase Detected — Confirming',
        tone: 'danger',
        detail: 'Emergency SOS will dispatch automatically when the countdown finishes unless you cancel.',
      };
    case 'sos_active':
      return {
        label: 'Emergency SOS Active',
        tone: 'danger',
        detail: 'An emergency SOS session is currently active. Voice triggers are paused to prevent duplicate sessions.',
      };
    case 'permission_denied':
      return {
        label: 'Microphone Permission Denied',
        tone: 'danger',
        detail: 'Microphone and speech recognition permissions are required to listen for your activation phrase.',
      };
    case 'unavailable':
      return {
        label: 'Speech Service Unavailable',
        tone: 'medium',
        detail: 'Native speech recognition is not available in this runtime (Expo Go or unsupported device). A Development Build is required on Android/iOS.',
      };
    case 'error':
      return {
        label: 'Recognition Interrupted',
        tone: 'danger',
        detail: 'Speech recognition encountered an error or interruption. Tap Restart Listening or Test Recognition.',
      };
    case 'idle':
      return {
        label: 'Ready (Idle)',
        tone: 'primary',
        detail: 'Voice SOS is enabled and ready to start foreground listening.',
      };
    case 'disabled':
    default:
      return {
        label: 'Voice SOS Disabled',
        tone: 'muted',
        detail: 'Turn on Voice-Activated SOS to listen for your custom phrase while the app is open.',
      };
  }
}
