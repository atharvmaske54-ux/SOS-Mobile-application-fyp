import React, { createContext, useState, useContext, useEffect, useRef, useCallback, useMemo } from 'react';
import * as Location from 'expo-location';
import { Alert, AppState, Linking, Platform } from 'react-native';
import { router } from 'expo-router';
import { setGlobalTheme } from '../constants/Colors';
import { ThemeName } from '../constants/theme';
import {
  CheckInTimerState,
  CompanionJourney,
  EmergencyContact,
  FakeCallCaller,
  LatLng,
  LiveShareSession,
  ScheduledFakeCall,
  ServiceResult,
  SosSession,
  VoiceListeningState,
  VoiceSosSettings,
} from '../types';
import { useAuth } from './AuthContext';
import * as contactsService from '../services/contactsService';
import * as liveLocationService from '../services/liveLocationService';
import * as sosService from '../services/sosService';
import * as floatingSosService from '../services/floatingSosService';
import * as sosCallService from '../services/sosCallService';
import * as journeyService from '../services/journeyService';
import * as fakeCallService from '../services/fakeCallService';
import * as voiceRecognitionService from '../services/voiceRecognitionService';
import { recordProximityRiskAlerts } from '../services/alertHistoryService';
import { proximityAlertText } from '../logic/riskText';
import { getRiskZones } from '../services/riskZonesService';
import { evaluateFakeCallSchedule } from '../logic/fakeCall';
import {
  DEFAULT_VOICE_SOS_PHRASE,
  matchesActivationPhrase,
  normalizeSpeechText,
  shouldAcceptVoiceTrigger,
  validateVoicePhrase,
  VOICE_SOS_CONFIRMATION_SECONDS,
} from '../logic/voiceSos';
import { evaluateCheckInTick, getRemainingMs, isCheckInWarningDue, LiveShareDuration } from '../logic/trackingTimers';
import { readJson, readString, removeKeys, StorageKeys, writeJson, writeString } from '../services/storage';

type ContactsStatus = 'idle' | 'loading' | 'ready' | 'error';

type AppContextType = {
  theme: ThemeName;
  toggleTheme: () => void;

  // Trusted contacts: loaded from the server, cached on the phone for offline SOS.
  contacts: EmergencyContact[];
  contactsStatus: ContactsStatus;
  contactsError: string | null;
  reloadContacts: () => Promise<void>;
  addContact: (input: contactsService.ContactInput) => Promise<ServiceResult<EmergencyContact[]>>;
  editContact: (id: string, input: contactsService.ContactInput) => Promise<ServiceResult<EmergencyContact[]>>;
  removeContact: (id: string) => Promise<ServiceResult<EmergencyContact[]>>;
  makePrimaryContact: (id: string) => Promise<ServiceResult<EmergencyContact[]>>;

  // SOS, check-in and live sharing
  triggerSOS: () => Promise<ServiceResult<void>>;
  manualSosLoading: boolean;
  checkInEndTime: number | null;
  checkInWarningActive: boolean;
  startCheckIn: (durationMinutes: number) => void;
  confirmCheckIn: () => void;
  cancelCheckIn: () => void;
  liveSharingEndTime: number | null;
  liveSharingLink: string | null;
  liveSharingSession: LiveShareSession | null;
  liveSharingCoords: (LatLng & { updatedAt: string; accuracy?: number }) | null;
  liveSharingLoading: boolean;
  startLiveSharing: (durationMinutes: LiveShareDuration) => Promise<ServiceResult<LiveShareSession>>;
  stopLiveSharing: () => Promise<void>;
  activeJourney: CompanionJourney | null;
  journeyRemainingMs: number;
  journeyLoading: boolean;
  startJourney: (input: journeyService.StartJourneyInput) => Promise<ServiceResult<CompanionJourney>>;
  extendJourney: (extendMinutes?: number) => Promise<ServiceResult<CompanionJourney>>;
  endJourney: () => Promise<ServiceResult<void>>;
  syncJourneyStatus: () => Promise<void>;

  // Fake Call scheduling
  scheduledFakeCall: ScheduledFakeCall | null;
  fakeCallRemainingMs: number;
  triggerFakeCallNow: (caller: FakeCallCaller) => void;
  scheduleFakeCall: (input: {
    caller: FakeCallCaller;
    delaySeconds: number;
    sessionId?: string;
  }) => Promise<{ backgroundSupported: boolean }>;
  cancelScheduledFakeCall: () => Promise<void>;

  // Voice-Activated SOS
  voiceSosEnabled: boolean;
  voiceSosPhrase: string;
  voiceListeningState: VoiceListeningState;
  voiceLastTranscript: string;
  voiceError: string | null;
  voiceConfirmSecondsLeft: number | null;
  activeSosSession: SosSession | null;
  voiceSosLoading: boolean;
  setVoiceSosEnabled: (enabled: boolean) => Promise<void>;
  updateVoiceSosPhrase: (phrase: string) => Promise<ServiceResult<string>>;
  restartVoiceListening: () => Promise<void>;
  simulateVoicePhraseTest: (transcript: string) => { matched: boolean; normalizedTranscript: string };
  confirmVoiceSosNow: () => Promise<void>;
  cancelVoiceSosCountdown: () => void;
  resolveActiveSosSession: (reason?: string) => Promise<ServiceResult<void>>;
  syncActiveSosSession: () => Promise<void>;
};

const AppContext = createContext<AppContextType | undefined>(undefined);

// The light/dark theme lives in its own small context. Almost every component reads the
// colours, so keeping them apart from the timers below (journey, fake call, check-in tick
// every second) means those ticks no longer redraw the whole app.
type ThemeContextType = { theme: ThemeName; toggleTheme: () => void };
const ThemeContext = createContext<ThemeContextType>({ theme: 'light', toggleTheme: () => {} });
export const useThemeContext = () => useContext(ThemeContext);

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { status: authStatus, user } = useAuth();
  const userId = user?.id;
  const [theme, setTheme] = useState<ThemeName>('light');
  const [contacts, setContacts] = useState<EmergencyContact[]>([]);
  // 'loading' until the first server answer; the cached list is shown meanwhile.
  const [contactsStatus, setContactsStatus] = useState<ContactsStatus>('loading');
  const [contactsError, setContactsError] = useState<string | null>(null);
  const [checkInEndTime, setCheckInEndTime] = useState<number | null>(null);
  const [checkInWarningActive, setCheckInWarningActive] = useState(false);
  const [liveSharingSession, setLiveSharingSession] = useState<LiveShareSession | null>(null);
  const [liveSharingLoading, setLiveSharingLoading] = useState(false);
  const [activeJourney, setActiveJourney] = useState<CompanionJourney | null>(null);
  const [journeyNow, setJourneyNow] = useState<number>(() => Date.now());
  const [journeyLoading, setJourneyLoading] = useState(false);

  // Fake Call state
  const [scheduledFakeCall, setScheduledFakeCall] = useState<ScheduledFakeCall | null>(null);
  const [fakeCallNow, setFakeCallNow] = useState<number>(() => Date.now());
  const scheduledFakeCallRef = useRef<ScheduledFakeCall | null>(null);
  const triggeredFakeCallIdsRef = useRef<Set<string>>(new Set());
  const fakeCallIntervalRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Voice-Activated SOS state
  const [voiceSosEnabled, setVoiceSosEnabledState] = useState(false);
  const [voiceSosPhrase, setVoiceSosPhrase] = useState(DEFAULT_VOICE_SOS_PHRASE);
  const [voiceListeningState, setVoiceListeningState] = useState<VoiceListeningState>('disabled');
  const [voiceLastTranscript, setVoiceLastTranscript] = useState('');
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [voiceConfirmSecondsLeft, setVoiceConfirmSecondsLeft] = useState<number | null>(null);
  const [activeSosSession, setActiveSosSession] = useState<SosSession | null>(null);
  const [voiceSosLoading, setVoiceSosLoading] = useState(false);

  const voiceSosEnabledRef = useRef(false);
  const voiceSosPhraseRef = useRef(DEFAULT_VOICE_SOS_PHRASE);
  const voiceStopListenerRef = useRef<(() => void) | null>(null);
  const voiceLastTriggeredAtRef = useRef(0);
  const voiceSosInFlightRef = useRef(false);
  const voiceConfirmIntervalRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const voiceConfirmSecondsRef = useRef<number | null>(null);
  const activeSosSessionRef = useRef<SosSession | null>(null);
  const voiceRestartTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const startVoiceListeningRef = useRef<() => Promise<void>>(async () => {});

  const fakeCallRemainingMs = scheduledFakeCall ? getRemainingMs(scheduledFakeCall.triggerAt, fakeCallNow) : 0;

  const journeyRemainingMs =
    activeJourney && activeJourney.status === 'active'
      ? getRemainingMs(new Date(activeJourney.expectedEndTime).getTime(), journeyNow)
      : 0;

  const timerIntervalRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const journeyIntervalRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const checkInSessionRef = useRef<CheckInTimerState | null>(null);
  const checkInWarningFiredRef = useRef(false);
  const triggeredCheckInIdsRef = useRef<Set<string>>(new Set());
  const checkInSosInFlightRef = useRef(false);
  const contactsRef = useRef<EmergencyContact[]>([]);
  const liveShareSubRef = useRef<Location.LocationSubscription | null>(null);
  const liveShareSessionRef = useRef<LiveShareSession | null>(null);
  const liveShareStoppingRef = useRef(false);
  const manualSosInFlightRef = useRef(false);
  const [manualSosLoading, setManualSosLoading] = useState(false);
  const proximityWatcherRef = useRef<Location.LocationSubscription | null>(null);
  const proximityStartingRef = useRef(false);

  const liveSharingEndTime = liveSharingSession ? new Date(liveSharingSession.expiresAt).getTime() : null;
  const liveSharingLink = liveSharingSession?.trackingUrl ?? null;
  const liveSharingCoords = liveSharingSession?.lastLocation ?? null;

  // Light is the default (as in the design); the user's choice is remembered.
  useEffect(() => {
    readString(StorageKeys.theme).then(saved => {
      const next: ThemeName = saved === 'dark' ? 'dark' : 'light';
      setGlobalTheme(next);
      setTheme(next);
    });
  }, []);

  const toggleTheme = useCallback(() => {
    const next: ThemeName = theme === 'light' ? 'dark' : 'light';
    setGlobalTheme(next);
    setTheme(next);
    writeString(StorageKeys.theme, next);
  }, [theme]);
  const themeValue = useMemo(() => ({ theme, toggleTheme }), [theme, toggleTheme]);

  // Show the saved list at once, then refresh from the server. If the server is
  // unreachable the saved list stays, so SOS can still message everyone.
  const reloadContacts = useCallback(async () => {
    const cached = await contactsService.getCachedContacts();
    if (cached.length) setContacts(cached);

    const result = await contactsService.fetchContacts();
    if (result.ok) {
      setContacts(result.data);
      setContactsError(null);
      setContactsStatus('ready');
    } else {
      setContactsError(result.error);
      setContactsStatus(cached.length ? 'ready' : 'error');
    }
  }, []);

  useEffect(() => {
    // reloadContacts only sets state after awaiting storage/network, so this cannot loop.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (authStatus === 'signedIn') reloadContacts();
  }, [authStatus, reloadContacts]);

  // After logout nobody's contacts are shown, even before the next user's list loads.
  const signedIn = authStatus === 'signedIn';
  const visibleContacts = useMemo(() => (signedIn ? contacts : []), [signedIn, contacts]);

  useEffect(() => {
    contactsRef.current = visibleContacts;
  }, [visibleContacts]);

  // Every contact change goes to the server first; the screen shows the error if it fails.
  const applyContactChange = async (result: ServiceResult<EmergencyContact[]>) => {
    if (result.ok) {
      setContacts(result.data);
      setContactsError(null);
      setContactsStatus('ready');
    }
    return result;
  };



  const clearCheckInState = useCallback(() => {
    checkInSessionRef.current = null;
    checkInWarningFiredRef.current = false;
    setCheckInEndTime(null);
    setCheckInWarningActive(false);
    void removeKeys(StorageKeys.checkInTimer);
  }, []);

  const confirmCheckIn = useCallback(() => {
    clearCheckInState();
    Alert.alert('Check-In Confirmed', 'Glad you are safe! Your safety check-in timer has been stopped.');
  }, [clearCheckInState]);

  const cancelCheckIn = useCallback(() => {
    clearCheckInState();
    Alert.alert('Check-In Cancelled', 'Your safety timer has been stopped.');
  }, [clearCheckInState]);

  const handleCheckInExpiry = useCallback(
    async (expiredSession: CheckInTimerState) => {
      if (
        expiredSession.sosTriggered ||
        triggeredCheckInIdsRef.current.has(expiredSession.id) ||
        checkInSosInFlightRef.current
      ) {
        return;
      }

      // Synchronously lock and clear before awaiting GPS/network/SMS so SOS cannot fire twice.
      expiredSession.sosTriggered = true;
      triggeredCheckInIdsRef.current.add(expiredSession.id);
      checkInSosInFlightRef.current = true;
      clearCheckInState();

      try {
        const res = await sosService.dispatchEmergencySOS({
          mode: 'timer_expired',
          contacts: contactsRef.current,
          fallbackCoords: liveShareSessionRef.current?.lastLocation ?? null,
        });

        if (res.ok) {
          Alert.alert(
            'SOS Alert Sent',
            `Your safety check-in timer expired without confirmation. Emergency SOS was dispatched (${res.data.location.address}).`
          );
        } else {
          Alert.alert('SOS Dispatch Failed', res.error);
        }
      } finally {
        checkInSosInFlightRef.current = false;
      }
    },
    [clearCheckInState]
  );

  const evaluateCurrentCheckIn = useCallback(
    (now = Date.now()) => {
      const session = checkInSessionRef.current;
      if (!session) return;

      const decision = evaluateCheckInTick(session, triggeredCheckInIdsRef.current, checkInWarningFiredRef.current, now);
      if (decision.action === 'warn') {
        checkInWarningFiredRef.current = true;
        setCheckInWarningActive(true);
        Alert.alert(
          '⚠️ 30 Seconds Remaining',
          'Your Safety Check-In timer is about to expire. Confirm you are safe now or SOS will be triggered automatically.',
          [
            { text: "I'm Safe (Check In)", onPress: () => confirmCheckIn() },
            { text: 'Dismiss', style: 'cancel' },
          ]
        );
      } else if (decision.action === 'trigger_sos') {
        void handleCheckInExpiry(session);
      }
    },
    [confirmCheckIn, handleCheckInExpiry]
  );

  const startCheckIn = useCallback(
    (durationMinutes: number) => {
      const now = Date.now();
      const session: CheckInTimerState = {
        id: `CHK-${now}-${Math.random().toString(36).slice(2, 6)}`,
        durationMinutes,
        startedAt: now,
        endTime: now + durationMinutes * 60 * 1000,
        sosTriggered: false,
      };
      checkInSessionRef.current = session;
      checkInWarningFiredRef.current = false;
      setCheckInEndTime(session.endTime);
      setCheckInWarningActive(isCheckInWarningDue(session.endTime, now));
      void writeJson(StorageKeys.checkInTimer, session);
      Alert.alert(
        'Check-In Started',
        `Timer set for ${durationMinutes} minutes. You will be warned at 30 seconds remaining; if not confirmed, SOS will trigger automatically.`
      );
    },
    []
  );

  const clearLiveShareWatcher = useCallback(() => {
    liveShareSubRef.current?.remove();
    liveShareSubRef.current = null;
  }, []);

  const stopLiveSharingWithReason = useCallback(
    async (reason: 'stopped' | 'expired' = 'stopped') => {
      if (liveShareStoppingRef.current) return;
      liveShareStoppingRef.current = true;
      const current = liveShareSessionRef.current;

      clearLiveShareWatcher();
      liveShareSessionRef.current = null;
      setLiveSharingSession(null);
      await removeKeys(StorageKeys.liveShareSession);

      try {
        if (current?.id) {
          await liveLocationService.stopLiveShareSession(current.id, reason);
        }
      } finally {
        liveShareStoppingRef.current = false;
      }
    },
    [clearLiveShareWatcher]
  );

  const stopLiveSharing = useCallback(async () => {
    await stopLiveSharingWithReason('stopped');
  }, [stopLiveSharingWithReason]);

  const attachLiveShareWatcher = useCallback(
    async (session: LiveShareSession) => {
      clearLiveShareWatcher();
      const expiresAtMs = new Date(session.expiresAt).getTime();
      if (Date.now() >= expiresAtMs) {
        await stopLiveSharingWithReason('expired');
        return;
      }

      try {
        liveShareSubRef.current = await liveLocationService.watchLiveGps(async (coords, accuracy) => {
          const active = liveShareSessionRef.current;
          if (!active || active.id !== session.id) return;

          if (Date.now() >= new Date(active.expiresAt).getTime()) {
            await stopLiveSharingWithReason('expired');
            return;
          }

          const res = await liveLocationService.sendLiveShareUpdate(active.id, coords, accuracy);
          if (res.ok) {
            liveShareSessionRef.current = res.data;
            setLiveSharingSession(res.data);
            void writeJson(StorageKeys.liveShareSession, res.data);
          } else if (res.expired) {
            await stopLiveSharingWithReason('expired');
          }
        });
      } catch {
        // Keep the session active; next foreground resume or manual retry can reattach if GPS recovers.
      }
    },
    [clearLiveShareWatcher, stopLiveSharingWithReason]
  );

  const startLiveSharing = useCallback(
    async (durationMinutes: LiveShareDuration): Promise<ServiceResult<LiveShareSession>> => {
      setLiveSharingLoading(true);
      try {
        const gps = await liveLocationService.acquireCurrentGps();
        if (!gps.ok) {
          if (gps.reason === 'denied') {
            Alert.alert('Location Permission Required', gps.error, [
              { text: 'Cancel', style: 'cancel' },
              { text: 'Open Settings', onPress: () => void Linking.openSettings() },
            ]);
          } else {
            Alert.alert('Location Unavailable', gps.error);
          }
          return { ok: false, error: gps.error };
        }

        const result = await liveLocationService.startLiveShareSession(durationMinutes, gps.coords, gps.accuracy);
        if (!result.ok) {
          Alert.alert('Could Not Start Sharing', result.error);
          return result;
        }

        liveShareSessionRef.current = result.data;
        setLiveSharingSession(result.data);
        await writeJson(StorageKeys.liveShareSession, result.data);
        await attachLiveShareWatcher(result.data);
        return result;
      } finally {
        setLiveSharingLoading(false);
      }
    },
    [attachLiveShareWatcher]
  );

  // Restore and synchronize active live sharing session on sign-in & app foreground.
  const syncLiveSharing = useCallback(async () => {
    if (authStatus !== 'signedIn') return;
    const cached = await readJson<LiveShareSession>(StorageKeys.liveShareSession);
    if (cached && cached.status === 'active' && Date.now() < new Date(cached.expiresAt).getTime()) {
      liveShareSessionRef.current = cached;
      setLiveSharingSession(cached);
    }

    const res = await liveLocationService.fetchActiveLiveShare();
    if (res.ok) {
      if (res.data && Date.now() < new Date(res.data.expiresAt).getTime()) {
        liveShareSessionRef.current = res.data;
        setLiveSharingSession(res.data);
        await writeJson(StorageKeys.liveShareSession, res.data);
        if (!liveShareSubRef.current) {
          await attachLiveShareWatcher(res.data);
        }
      } else {
        clearLiveShareWatcher();
        liveShareSessionRef.current = null;
        setLiveSharingSession(null);
        await removeKeys(StorageKeys.liveShareSession);
      }
    }
  }, [authStatus, attachLiveShareWatcher, clearLiveShareWatcher]);

  const clearJourneyTimer = useCallback(() => {
    if (journeyIntervalRef.current) {
      clearInterval(journeyIntervalRef.current);
      journeyIntervalRef.current = null;
    }
  }, []);

  const syncJourneyStatus = useCallback(async () => {
    if (authStatus !== 'signedIn') return;
    const cached = await readJson<CompanionJourney>(StorageKeys.activeJourney);
    if (cached && cached.status === 'active') {
      setActiveJourney(cached);
      setJourneyNow(Date.now());
    }

    const res = await journeyService.getJourneyStatus();
    if (res.ok) {
      if (res.data && res.data.status === 'active') {
        setActiveJourney(res.data);
        setJourneyNow(Date.now());
        await writeJson(StorageKeys.activeJourney, res.data);
      } else {
        clearJourneyTimer();
        setActiveJourney(null);
        await removeKeys(StorageKeys.activeJourney);
      }
    }
  }, [authStatus, clearJourneyTimer]);

  const startJourney = useCallback(async (input: journeyService.StartJourneyInput): Promise<ServiceResult<CompanionJourney>> => {
    setJourneyLoading(true);
    try {
      const res = await journeyService.startJourney(input);
      if (!res.ok) return res;
      setActiveJourney(res.data);
      setJourneyNow(Date.now());
      await writeJson(StorageKeys.activeJourney, res.data);
      return res;
    } finally {
      setJourneyLoading(false);
    }
  }, []);

  const extendJourney = useCallback(
    async (extendMinutes = 10): Promise<ServiceResult<CompanionJourney>> => {
      if (!activeJourney) return { ok: false, error: 'No active journey to extend.' };
      setJourneyLoading(true);
      try {
        const res = await journeyService.extendJourney(activeJourney.id, extendMinutes);
        if (!res.ok) return res;
        setActiveJourney(res.data);
        setJourneyNow(Date.now());
        await writeJson(StorageKeys.activeJourney, res.data);
        return res;
      } finally {
        setJourneyLoading(false);
      }
    },
    [activeJourney]
  );

  const endJourney = useCallback(async (): Promise<ServiceResult<void>> => {
    setJourneyLoading(true);
    try {
      const res = await journeyService.completeJourney(activeJourney?.id);
      if (!res.ok && !res.error.toLowerCase().includes('no active journey')) {
        return res;
      }
      clearJourneyTimer();
      setActiveJourney(null);
      await removeKeys(StorageKeys.activeJourney);
      return { ok: true, data: undefined };
    } finally {
      setJourneyLoading(false);
    }
  }, [activeJourney, clearJourneyTimer]);

  useEffect(() => {
    clearJourneyTimer();
    if (!activeJourney || activeJourney.status !== 'active') {
      return;
    }

    journeyIntervalRef.current = setInterval(() => {
      setJourneyNow(Date.now());
    }, 1000);

    return () => clearJourneyTimer();
  }, [activeJourney, clearJourneyTimer]);

  // ---------- Fake Call scheduling & lifecycle ----------
  const clearFakeCallTimer = useCallback(() => {
    if (fakeCallIntervalRef.current) {
      clearInterval(fakeCallIntervalRef.current);
      fakeCallIntervalRef.current = null;
    }
  }, []);

  const navigateToIncomingCall = useCallback((caller: FakeCallCaller) => {
    router.push({
      pathname: '/incoming-call',
      params: {
        callerName: caller.name,
        callerSubtitle: caller.lineLabel || caller.subtitle,
        callerInitials: caller.initials,
        avatarColor: caller.avatarColor,
        audioScript: caller.audioScript,
      },
    });
  }, []);

  const triggerFakeCallNow = useCallback(
    (caller: FakeCallCaller) => {
      navigateToIncomingCall(caller);
    },
    [navigateToIncomingCall]
  );

  const fireScheduledFakeCall = useCallback(
    (schedule: ScheduledFakeCall) => {
      if (schedule.triggered || triggeredFakeCallIdsRef.current.has(schedule.sessionId)) return;
      schedule.triggered = true;
      triggeredFakeCallIdsRef.current.add(schedule.sessionId);
      scheduledFakeCallRef.current = null;
      setScheduledFakeCall(null);
      clearFakeCallTimer();
      void removeKeys(StorageKeys.scheduledFakeCall);
      void fakeCallService.cancelFakeCallNotification(schedule.notificationId);
      navigateToIncomingCall(schedule.caller);
    },
    [clearFakeCallTimer, navigateToIncomingCall]
  );

  const cancelScheduledFakeCall = useCallback(async () => {
    const current = scheduledFakeCallRef.current;
    scheduledFakeCallRef.current = null;
    setScheduledFakeCall(null);
    clearFakeCallTimer();
    await removeKeys(StorageKeys.scheduledFakeCall);
    if (current) {
      triggeredFakeCallIdsRef.current.add(current.sessionId);
      await fakeCallService.cancelFakeCallNotification(current.notificationId);
      await fakeCallService.cancelBackendFakeCall(current.sessionId);
    }
  }, [clearFakeCallTimer]);

  const scheduleFakeCall = useCallback(
    async (input: {
      caller: FakeCallCaller;
      delaySeconds: number;
      sessionId?: string;
    }): Promise<{ backgroundSupported: boolean }> => {
      if (input.delaySeconds <= 0) {
        navigateToIncomingCall(input.caller);
        return { backgroundSupported: true };
      }

      // Replace any previous pending schedule so only one call can be queued.
      const prev = scheduledFakeCallRef.current;
      if (prev) {
        triggeredFakeCallIdsRef.current.add(prev.sessionId);
        await fakeCallService.cancelFakeCallNotification(prev.notificationId);
      }

      const now = Date.now();
      const sessionId = input.sessionId || `FCALL-LOCAL-${now}-${Math.random().toString(36).slice(2, 6)}`;
      const notif = await fakeCallService.scheduleFakeCallNotification(
        input.caller,
        input.delaySeconds,
        sessionId
      );

      const nextSchedule: ScheduledFakeCall = {
        sessionId,
        caller: input.caller,
        delaySeconds: input.delaySeconds,
        scheduledAt: now,
        triggerAt: now + input.delaySeconds * 1000,
        notificationId: notif.notificationId,
        triggered: false,
      };

      scheduledFakeCallRef.current = nextSchedule;
      setScheduledFakeCall(nextSchedule);
      setFakeCallNow(now);
      await writeJson(StorageKeys.scheduledFakeCall, nextSchedule);

      return { backgroundSupported: notif.backgroundSupported };
    },
    [navigateToIncomingCall]
  );

  useEffect(() => {
    clearFakeCallTimer();
    if (!scheduledFakeCall) return;

    fakeCallIntervalRef.current = setInterval(() => {
      const now = Date.now();
      // The countdown shows whole seconds, so only redraw when the second changes
      // (the ring check below still runs every 0.5 s).
      setFakeCallNow(prev => (Math.floor(prev / 1000) === Math.floor(now / 1000) ? prev : now));
      const current = scheduledFakeCallRef.current;
      if (evaluateFakeCallSchedule(current, triggeredFakeCallIdsRef.current, now) === 'trigger' && current) {
        fireScheduledFakeCall(current);
      }
    }, 500);

    return () => clearFakeCallTimer();
  }, [scheduledFakeCall, clearFakeCallTimer, fireScheduledFakeCall]);

  // Notification handler + tap-to-open incoming-call when backgrounded
  useEffect(() => {
    if (Platform.OS === 'web') return;
    let responseSub: { remove?: () => void } | null = null;
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const Notifications = require('expo-notifications') as typeof import('expo-notifications');
      Notifications.setNotificationHandler({
        handleNotification: async () => ({
          shouldShowBanner: true,
          shouldShowList: true,
          shouldPlaySound: true,
          shouldSetBadge: false,
        }),
      });
      responseSub = Notifications.addNotificationResponseReceivedListener(response => {
        const data = response?.notification?.request?.content?.data as Record<string, unknown> | undefined;
        if (data?.type === 'fake_call') {
          const sid = typeof data.sessionId === 'string' ? data.sessionId : '';
          if (sid) triggeredFakeCallIdsRef.current.add(sid);
          scheduledFakeCallRef.current = null;
          setScheduledFakeCall(null);
          void removeKeys(StorageKeys.scheduledFakeCall);
          router.push({
            pathname: '/incoming-call',
            params: {
              callerName: String(data.callerName || 'Caller'),
              callerSubtitle: String(data.callerSubtitle || 'Simulated Incoming Call'),
              callerInitials: String(data.callerInitials || 'FC'),
              avatarColor: String(data.avatarColor || '#36064D'),
              audioScript: String(data.audioScript || ''),
            },
          });
        }
      });
    } catch {
      // Expo Go or environment without notification listener support.
    }
    return () => {
      try {
        responseSub?.remove?.();
      } catch {}
    };
  }, []);

  // ---------- Voice-Activated SOS lifecycle ----------
  const clearVoiceConfirmTimer = useCallback(() => {
    if (voiceConfirmIntervalRef.current) {
      clearInterval(voiceConfirmIntervalRef.current);
      voiceConfirmIntervalRef.current = null;
    }
    voiceConfirmSecondsRef.current = null;
    setVoiceConfirmSecondsLeft(null);
  }, []);

  const stopVoiceListener = useCallback(() => {
    if (voiceRestartTimerRef.current) {
      clearTimeout(voiceRestartTimerRef.current);
      voiceRestartTimerRef.current = null;
    }
    if (voiceStopListenerRef.current) {
      voiceStopListenerRef.current();
      voiceStopListenerRef.current = null;
    }
  }, []);

  const triggerSOS = useCallback(async (): Promise<ServiceResult<void>> => {
    if (manualSosInFlightRef.current) {
      return { ok: false, error: 'SOS dispatch is already in progress.' };
    }
    if (activeSosSessionRef.current) {
      Alert.alert(
        'SOS Already Active',
        'An emergency SOS session is already active. Open SOS or Voice SOS to resolve it when you are safe.'
      );
      return { ok: false, error: 'An emergency SOS session is already active.' };
    }

    manualSosInFlightRef.current = true;
    setManualSosLoading(true);
    try {
      const res = await sosService.dispatchEmergencySOS({
        mode: 'instant',
        contacts: contactsRef.current,
        fallbackCoords: liveShareSessionRef.current?.lastLocation ?? null,
      });

      // Keep the Cancel button of the call countdown free of message boxes.
      await sosCallService.waitForCountdown();
      if (!res.ok) {
        Alert.alert('SOS Dispatch Failed', res.error);
        return { ok: false, error: res.error };
      }

      if (res.data.sosSession) {
        // The SOS record exists now, so the call can be added to it.
        void sosCallService.uploadCallLog(res.data.sosSession.userId);
        activeSosSessionRef.current = res.data.sosSession;
        setActiveSosSession(res.data.sosSession);
        stopVoiceListener();
        setVoiceListeningState('sos_active');
      }

      const contactNote =
        contactsRef.current.length === 0
          ? 'No trusted contacts saved yet — session recorded on server.'
          : res.data.smsSent
            ? `Emergency SMS sent to ${res.data.smsSent.sent} of ${res.data.smsSent.total} trusted contacts.`
            : res.data.smsAttempted
            ? 'SMS composer opened for your trusted contacts.'
            : 'SMS is unavailable on this device, but your SOS session is recorded on server.';

      Alert.alert('Emergency SOS Activated', `Location: ${res.data.location.address}\n\n${contactNote}`);
      return { ok: true, data: undefined };
    } finally {
      manualSosInFlightRef.current = false;
      setManualSosLoading(false);
    }
  }, [stopVoiceListener]);

  const syncActiveSosSession = useCallback(async () => {
    if (authStatus !== 'signedIn') return;
    const res = await sosService.getActiveSOS();
    if (res.ok) {
      activeSosSessionRef.current = res.data;
      setActiveSosSession(res.data);
      if (res.data) {
        stopVoiceListener();
        setVoiceListeningState('sos_active');
      }
    }
  }, [authStatus, stopVoiceListener]);

  // SOS sent by the Floating SOS bubble or its notification: save it on the server now if the app
  // is running, otherwise as soon as the app opens (or comes back to the front).
  useEffect(() => {
    if (authStatus !== 'signedIn' || !userId) return;
    const upload = async () => {
      if (await floatingSosService.uploadPendingSos(userId)) await syncActiveSosSession();
      await sosCallService.uploadCallLog(userId); // after the SOS records they belong to
    };
    void upload();
    void sosCallService.syncPoliceStations();
    const stopListening = floatingSosService.onSos(() => void upload());
    const appState = AppState.addEventListener('change', s => s === 'active' && void upload());
    return () => {
      stopListening();
      appState.remove();
    };
  }, [authStatus, userId, syncActiveSosSession]);

  const executeVoiceSosDispatch = useCallback(async () => {
    clearVoiceConfirmTimer();
    if (voiceSosInFlightRef.current || activeSosSessionRef.current) return;

    voiceSosInFlightRef.current = true;
    setVoiceSosLoading(true);
    setVoiceError(null);

    try {
      const res = await sosService.dispatchEmergencySOS({
        mode: 'voice',
        contacts: contactsRef.current,
        fallbackCoords: liveShareSessionRef.current?.lastLocation ?? null,
      });

      if (!res.ok) {
        setVoiceError(res.error);
        setVoiceListeningState('error');
        Alert.alert('Voice SOS Failed', res.error);
        return;
      }

      if (res.data.sosSession) {
        activeSosSessionRef.current = res.data.sosSession;
        setActiveSosSession(res.data.sosSession);
      }
      stopVoiceListener();
      setVoiceListeningState('sos_active');
      Alert.alert(
        'Voice SOS Activated',
        `Emergency SOS recorded (${res.data.location.address}). ${
          res.data.smsAttempted
            ? 'SMS composer opened for your emergency contacts.'
            : 'No emergency contacts messaged via SMS.'
        }`
      );
    } finally {
      voiceSosInFlightRef.current = false;
      setVoiceSosLoading(false);
    }
  }, [clearVoiceConfirmTimer, stopVoiceListener]);

  const beginVoiceSosConfirmation = useCallback(() => {
    const now = Date.now();
    if (
      !shouldAcceptVoiceTrigger({
        now,
        lastTriggeredAt: voiceLastTriggeredAtRef.current,
        inFlight: voiceSosInFlightRef.current,
        confirming: voiceConfirmSecondsRef.current !== null,
        sosActive: Boolean(activeSosSessionRef.current),
      })
    ) {
      return;
    }

    voiceLastTriggeredAtRef.current = now;
    stopVoiceListener();
    setVoiceListeningState('confirming');
    voiceConfirmSecondsRef.current = VOICE_SOS_CONFIRMATION_SECONDS;
    setVoiceConfirmSecondsLeft(VOICE_SOS_CONFIRMATION_SECONDS);

    if (voiceConfirmIntervalRef.current) clearInterval(voiceConfirmIntervalRef.current);
    voiceConfirmIntervalRef.current = setInterval(() => {
      const next = (voiceConfirmSecondsRef.current ?? 1) - 1;
      if (next <= 0) {
        void executeVoiceSosDispatch();
      } else {
        voiceConfirmSecondsRef.current = next;
        setVoiceConfirmSecondsLeft(next);
      }
    }, 1000);
  }, [executeVoiceSosDispatch, stopVoiceListener]);

  const startVoiceListeningIfEligible = useCallback(async () => {
    if (authStatus !== 'signedIn' || !voiceSosEnabledRef.current) {
      stopVoiceListener();
      setVoiceListeningState('disabled');
      return;
    }
    if (activeSosSessionRef.current) {
      stopVoiceListener();
      setVoiceListeningState('sos_active');
      return;
    }
    if (voiceConfirmSecondsRef.current !== null) {
      setVoiceListeningState('confirming');
      return;
    }
    if (AppState.currentState !== 'active') {
      stopVoiceListener();
      setVoiceListeningState('paused_background');
      return;
    }

    const availability = voiceRecognitionService.getSpeechRecognitionAvailability();
    if (!availability.available) {
      stopVoiceListener();
      setVoiceError(availability.reason || 'Speech recognition unavailable.');
      setVoiceListeningState('unavailable');
      return;
    }

    const currentPerm = await voiceRecognitionService.getVoicePermissionsStatus();
    let granted = currentPerm.granted;
    if (!granted && currentPerm.canAskAgain) {
      const requested = await voiceRecognitionService.requestVoicePermissions();
      granted = requested.granted;
    }
    if (!granted) {
      stopVoiceListener();
      setVoiceError('Microphone or speech recognition permission denied.');
      setVoiceListeningState('permission_denied');
      return;
    }

    stopVoiceListener();
    setVoiceError(null);

    // On a timeout Android fires both onError and onEnd. Only one restart may be pending,
    // otherwise two recognizers start at once and the phone's speech service fails or crashes.
    // The 1.5 s gap also stops the mic restarting many times a second when it keeps failing.
    const scheduleRestart = () => {
      if (voiceRestartTimerRef.current) clearTimeout(voiceRestartTimerRef.current);
      voiceRestartTimerRef.current = setTimeout(() => {
        voiceRestartTimerRef.current = null;
        void startVoiceListeningRef.current();
      }, 1500);
    };

    const session = voiceRecognitionService.startForegroundSpeechRecognition(
      {
        onStart: () => {
          setVoiceListeningState('listening_foreground');
        },
        onResult: (transcripts, isFinal) => {
          // Partial results arrive many times a second while the user speaks. Showing each one
          // redrew the app constantly, so the screen text updates only when a sentence ends.
          // Matching below still checks every partial result, so detection stays fast.
          if (isFinal) setVoiceLastTranscript(transcripts[0] || '');
          const matched = transcripts.some(t => matchesActivationPhrase(t, voiceSosPhraseRef.current));
          if (matched) {
            beginVoiceSosConfirmation();
          }
        },
        onError: (code, message) => {
          if (code === 'aborted') return;
          if (code === 'not-allowed') {
            setVoiceError('Microphone permission is required for Voice SOS.');
            setVoiceListeningState('permission_denied');
            return;
          }
          if (code === 'service-not-allowed' || code === 'language-not-supported') {
            setVoiceError(message);
            setVoiceListeningState('unavailable');
            return;
          }
          // Transient Android recognition timeouts ('no-speech' / 'speech-timeout') restart cleanly while foregrounded.
          if ((code === 'no-speech' || code === 'speech-timeout') && voiceSosEnabledRef.current && AppState.currentState === 'active') {
            scheduleRestart();
            return;
          }
          setVoiceError(message || `Recognition error (${code})`);
          setVoiceListeningState('error');
        },
        onEnd: () => {
          if (
            voiceSosEnabledRef.current &&
            AppState.currentState === 'active' &&
            voiceConfirmSecondsRef.current === null &&
            !activeSosSessionRef.current
          ) {
            scheduleRestart();
          }
        },
      },
      voiceSosPhraseRef.current
    );

    if (session.started) {
      voiceStopListenerRef.current = session.stop;
      setVoiceListeningState('listening_foreground');
    } else {
      setVoiceError(session.error || 'Could not start voice recognition.');
      setVoiceListeningState('unavailable');
    }
  }, [authStatus, beginVoiceSosConfirmation, stopVoiceListener]);

  useEffect(() => {
    startVoiceListeningRef.current = startVoiceListeningIfEligible;
  }, [startVoiceListeningIfEligible]);

  const persistVoiceSettings = useCallback((enabled: boolean, phrase: string) => {
    const payload: VoiceSosSettings = { enabled, phrase };
    void writeJson(StorageKeys.voiceSosSettings, payload);
  }, []);

  const setVoiceSosEnabled = useCallback(
    async (enabled: boolean) => {
      voiceSosEnabledRef.current = enabled;
      setVoiceSosEnabledState(enabled);
      setVoiceError(null);
      persistVoiceSettings(enabled, voiceSosPhraseRef.current);

      if (!enabled) {
        clearVoiceConfirmTimer();
        stopVoiceListener();
        setVoiceListeningState(activeSosSessionRef.current ? 'sos_active' : 'disabled');
      } else {
        await startVoiceListeningIfEligible();
      }
    },
    [clearVoiceConfirmTimer, persistVoiceSettings, startVoiceListeningIfEligible, stopVoiceListener]
  );

  const updateVoiceSosPhrase = useCallback(
    async (phrase: string): Promise<ServiceResult<string>> => {
      const validationError = validateVoicePhrase(phrase);
      if (validationError) {
        return { ok: false, error: validationError };
      }
      const clean = normalizeSpeechText(phrase);
      voiceSosPhraseRef.current = clean;
      setVoiceSosPhrase(clean);
      persistVoiceSettings(voiceSosEnabledRef.current, clean);
      if (voiceSosEnabledRef.current) {
        await startVoiceListeningIfEligible();
      }
      return { ok: true, data: clean };
    },
    [persistVoiceSettings, startVoiceListeningIfEligible]
  );

  const restartVoiceListening = useCallback(async () => {
    await startVoiceListeningIfEligible();
  }, [startVoiceListeningIfEligible]);

  const simulateVoicePhraseTest = useCallback((transcript: string) => {
    const normalizedTranscript = normalizeSpeechText(transcript);
    setVoiceLastTranscript(transcript.trim());
    const matched = matchesActivationPhrase(transcript, voiceSosPhraseRef.current);
    return { matched, normalizedTranscript };
  }, []);

  const confirmVoiceSosNow = useCallback(async () => {
    await executeVoiceSosDispatch();
  }, [executeVoiceSosDispatch]);

  const cancelVoiceSosCountdown = useCallback(() => {
    clearVoiceConfirmTimer();
    voiceLastTriggeredAtRef.current = Date.now();
    if (voiceSosEnabledRef.current) {
      void startVoiceListeningIfEligible();
    } else {
      setVoiceListeningState('disabled');
    }
  }, [clearVoiceConfirmTimer, startVoiceListeningIfEligible]);

  const resolveActiveSosSession = useCallback(
    async (reason = 'User marked safe from GuardianX'): Promise<ServiceResult<void>> => {
      setVoiceSosLoading(true);
      try {
        const res = await sosService.cancelActiveSOS(activeSosSessionRef.current?.id, reason);
        if (!res.ok) return res;
        activeSosSessionRef.current = null;
        setActiveSosSession(null);
        if (voiceSosEnabledRef.current) {
          void startVoiceListeningIfEligible();
        } else {
          setVoiceListeningState('disabled');
        }
        return { ok: true, data: undefined };
      } finally {
        setVoiceSosLoading(false);
      }
    },
    [startVoiceListeningIfEligible]
  );

  useEffect(() => {
    void (async () => {
      if (authStatus === 'signedIn') {
        await Promise.all([syncLiveSharing(), syncJourneyStatus(), syncActiveSosSession()]);
        const savedCheckIn = await readJson<CheckInTimerState>(StorageKeys.checkInTimer);
        if (savedCheckIn && !savedCheckIn.sosTriggered && !triggeredCheckInIdsRef.current.has(savedCheckIn.id)) {
          checkInSessionRef.current = savedCheckIn;
          if (Date.now() >= savedCheckIn.endTime) {
            void handleCheckInExpiry(savedCheckIn);
          } else {
            setCheckInEndTime(savedCheckIn.endTime);
            const warnDue = isCheckInWarningDue(savedCheckIn.endTime);
            setCheckInWarningActive(warnDue);
            checkInWarningFiredRef.current = warnDue;
          }
        }

        const savedFakeCall = await readJson<ScheduledFakeCall>(StorageKeys.scheduledFakeCall);
        if (savedFakeCall && !savedFakeCall.triggered && !triggeredFakeCallIdsRef.current.has(savedFakeCall.sessionId)) {
          scheduledFakeCallRef.current = savedFakeCall;
          if (Date.now() >= savedFakeCall.triggerAt) {
            fireScheduledFakeCall(savedFakeCall);
          } else {
            setScheduledFakeCall(savedFakeCall);
            setFakeCallNow(Date.now());
          }
        } else {
          const remoteFakeCall = await fakeCallService.fetchScheduledFakeCall();
          if (remoteFakeCall.ok && remoteFakeCall.data) {
            const triggerAt = new Date(remoteFakeCall.data.scheduledTime).getTime();
            if (Number.isFinite(triggerAt) && !triggeredFakeCallIdsRef.current.has(remoteFakeCall.data.sessionId)) {
              const restored: ScheduledFakeCall = {
                sessionId: remoteFakeCall.data.sessionId,
                caller: remoteFakeCall.data.caller,
                delaySeconds: remoteFakeCall.data.delaySeconds,
                scheduledAt: Date.now(),
                triggerAt,
                triggered: false,
              };
              scheduledFakeCallRef.current = restored;
              if (Date.now() >= triggerAt) {
                fireScheduledFakeCall(restored);
              } else {
                setScheduledFakeCall(restored);
                setFakeCallNow(Date.now());
                await writeJson(StorageKeys.scheduledFakeCall, restored);
              }
            }
          }
        }

        const savedVoice = await readJson<VoiceSosSettings>(StorageKeys.voiceSosSettings);
        const phrase = savedVoice?.phrase ? normalizeSpeechText(savedVoice.phrase) : DEFAULT_VOICE_SOS_PHRASE;
        const enabled = Boolean(savedVoice?.enabled);
        voiceSosPhraseRef.current = phrase || DEFAULT_VOICE_SOS_PHRASE;
        setVoiceSosPhrase(voiceSosPhraseRef.current);
        voiceSosEnabledRef.current = enabled;
        setVoiceSosEnabledState(enabled);
        if (enabled) {
          await startVoiceListeningIfEligible();
        } else {
          setVoiceListeningState(activeSosSessionRef.current ? 'sos_active' : 'disabled');
        }
      } else if (authStatus === 'signedOut') {
        clearLiveShareWatcher();
        liveShareSessionRef.current = null;
        setLiveSharingSession(null);
        clearCheckInState();
        clearJourneyTimer();
        setActiveJourney(null);
        await cancelScheduledFakeCall();
        clearVoiceConfirmTimer();
        stopVoiceListener();
        activeSosSessionRef.current = null;
        setActiveSosSession(null);
        voiceSosEnabledRef.current = false;
        setVoiceSosEnabledState(false);
        setVoiceListeningState('disabled');
        await removeKeys(
          StorageKeys.liveShareSession,
          StorageKeys.checkInTimer,
          StorageKeys.activeJourney,
          StorageKeys.scheduledFakeCall
        );
      }
    })();
    return () => {
      clearLiveShareWatcher();
      stopVoiceListener();
      clearVoiceConfirmTimer();
    };
  }, [
    authStatus,
    syncLiveSharing,
    syncJourneyStatus,
    syncActiveSosSession,
    clearLiveShareWatcher,
    clearCheckInState,
    clearJourneyTimer,
    handleCheckInExpiry,
    fireScheduledFakeCall,
    cancelScheduledFakeCall,
    clearVoiceConfirmTimer,
    stopVoiceListener,
    startVoiceListeningIfEligible,
  ]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', state => {
      if (state === 'active' && authStatus === 'signedIn') {
        const active = liveShareSessionRef.current;
        if (active && Date.now() >= new Date(active.expiresAt).getTime()) {
          void stopLiveSharingWithReason('expired');
        } else {
          void syncLiveSharing();
        }
        evaluateCurrentCheckIn(Date.now());
        void syncJourneyStatus();
        void syncActiveSosSession();

        const pendingCall = scheduledFakeCallRef.current;
        if (pendingCall && evaluateFakeCallSchedule(pendingCall, triggeredFakeCallIdsRef.current, Date.now()) === 'trigger') {
          fireScheduledFakeCall(pendingCall);
        }

        if (voiceSosEnabledRef.current) {
          void startVoiceListeningIfEligible();
        }
      } else if (state !== 'active') {
        if (voiceSosEnabledRef.current) {
          stopVoiceListener();
          if (voiceConfirmSecondsRef.current === null && !activeSosSessionRef.current) {
            setVoiceListeningState('paused_background');
          }
        }
      }
    });
    return () => sub.remove();
  }, [
    authStatus,
    stopLiveSharingWithReason,
    syncLiveSharing,
    evaluateCurrentCheckIn,
    syncJourneyStatus,
    syncActiveSosSession,
    fireScheduledFakeCall,
    startVoiceListeningIfEligible,
    stopVoiceListener,
  ]);

  useEffect(() => {
    if (checkInEndTime || liveSharingEndTime) {
      timerIntervalRef.current = setInterval(() => {
        const now = Date.now();

        if (checkInSessionRef.current) {
          evaluateCurrentCheckIn(now);
        }

        if (liveSharingEndTime && now >= liveSharingEndTime) {
          void stopLiveSharingWithReason('expired');
        }
      }, 1000);
    } else {
      if (timerIntervalRef.current) clearInterval(timerIntervalRef.current);
    }

    return () => {
      if (timerIntervalRef.current) clearInterval(timerIntervalRef.current);
    };
  }, [checkInEndTime, liveSharingEndTime, stopLiveSharingWithReason, evaluateCurrentCheckIn]);

  // Foreground 200 m risk-zone proximity alerts while the application is active.
  const stopProximityWatcher = useCallback(() => {
    proximityWatcherRef.current?.remove();
    proximityWatcherRef.current = null;
  }, []);

  const startProximityWatcher = useCallback(async () => {
    // Only one start at a time, so two quick calls cannot leave two watchers running.
    if (proximityStartingRef.current) return;
    stopProximityWatcher();
    if (authStatus !== 'signedIn' || AppState.currentState !== 'active') return;
    proximityStartingRef.current = true;
    try {
      const perm = await Location.getForegroundPermissionsAsync();
      if (!perm.granted) return;
      if (!(await Location.hasServicesEnabledAsync().catch(() => false))) return;

      proximityWatcherRef.current = await Location.watchPositionAsync(
        { accuracy: Location.Accuracy.Balanced, distanceInterval: 25, timeInterval: 15000 },
        pos => {
          void getRiskZones().then(async zonesRes => {
            if (!zonesRes.ok || zonesRes.data.length === 0) return;
            const created = await recordProximityRiskAlerts(
              { latitude: pos.coords.latitude, longitude: pos.coords.longitude },
              zonesRes.data
            );
            // Never show a popup while the app is in the background (Android crashes with BadTokenException).
            if (created.length > 0 && AppState.currentState === 'active') {
              const first = created[0];
              const text = proximityAlertText(first);
              Alert.alert(text.title, text.message);
            }
          }).catch(() => {});
        }
      );
    } catch {
      // Ignore foreground watcher failures so core SOS/UI never breaks.
    } finally {
      proximityStartingRef.current = false;
    }
  }, [authStatus, stopProximityWatcher]);

  useEffect(() => {
    if (authStatus === 'signedIn') {
      void startProximityWatcher();
    } else {
      stopProximityWatcher();
    }
    // expo-location already pauses watchers in the background and resumes them on return, so we do
    // NOT stop/start ours on every app switch: doing that at the same moment as Android's own pause
    // crashed the app (ConcurrentModificationException). We only start it if it is not running yet,
    // e.g. the user has just allowed location in phone Settings.
    const sub = AppState.addEventListener('change', state => {
      if (state === 'active' && authStatus === 'signedIn' && !proximityWatcherRef.current) {
        void startProximityWatcher();
      }
    });
    return () => {
      sub.remove();
      stopProximityWatcher();
    };
  }, [authStatus, startProximityWatcher, stopProximityWatcher]);

  return (
    <AppContext.Provider
      value={{
        theme,
        toggleTheme,
        contacts: visibleContacts,
        contactsStatus: signedIn ? contactsStatus : 'idle',
        contactsError,
        reloadContacts,
        addContact: async input => applyContactChange(await contactsService.addContact(input)),
        editContact: async (id, input) => applyContactChange(await contactsService.updateContact(id, input)),
        removeContact: async id => applyContactChange(await contactsService.deleteContact(id)),
        makePrimaryContact: async id => applyContactChange(await contactsService.setPrimaryContact(id)),
        triggerSOS,
        manualSosLoading,
        checkInEndTime,
        checkInWarningActive,
        startCheckIn,
        confirmCheckIn,
        cancelCheckIn,
        liveSharingEndTime,
        liveSharingLink,
        liveSharingSession,
        liveSharingCoords,
        liveSharingLoading,
        startLiveSharing,
        stopLiveSharing,
        activeJourney,
        journeyRemainingMs,
        journeyLoading,
        startJourney,
        extendJourney,
        endJourney,
        syncJourneyStatus,
        scheduledFakeCall,
        fakeCallRemainingMs,
        triggerFakeCallNow,
        scheduleFakeCall,
        cancelScheduledFakeCall,
        voiceSosEnabled,
        voiceSosPhrase,
        voiceListeningState,
        voiceLastTranscript,
        voiceError,
        voiceConfirmSecondsLeft,
        activeSosSession,
        voiceSosLoading,
        setVoiceSosEnabled,
        updateVoiceSosPhrase,
        restartVoiceListening,
        simulateVoicePhraseTest,
        confirmVoiceSosNow,
        cancelVoiceSosCountdown,
        resolveActiveSosSession,
        syncActiveSosSession,
      }}
    >
      <ThemeContext.Provider value={themeValue}>{children}</ThemeContext.Provider>
    </AppContext.Provider>
  );
};

export const useAppContext = () => {
  const context = useContext(AppContext);
  if (context === undefined) {
    throw new Error('useAppContext must be used within an AppProvider');
  }
  return context;
};
