import { Platform } from 'react-native';
import { DEFAULT_FAKE_CALL_PRESETS } from '../logic/fakeCall';
import { FakeCallCaller, FakeCallCategory, ServiceResult } from '../types';
import { apiRequest } from './api';

type BackendFakeCallSession = {
  sessionId: string;
  caller: FakeCallCaller;
  delaySeconds: number;
  scheduledTime: string;
};

function getNotificationsModule(): typeof import('expo-notifications') | null {
  if (Platform.OS === 'web') return null;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('expo-notifications') as typeof import('expo-notifications');
  } catch {
    return null;
  }
}

export async function fetchFakeCallPresets(): Promise<ServiceResult<FakeCallCaller[]>> {
  const res = await apiRequest<{ presets: FakeCallCaller[] }>('/fake-calls/presets');
  if (!res.ok) return res;
  const presets = Array.isArray(res.data.presets) && res.data.presets.length > 0
    ? res.data.presets
    : DEFAULT_FAKE_CALL_PRESETS;
  return { ok: true, data: presets };
}

export async function requestBackendFakeCall(input: {
  callerPresetId?: string;
  customCallerName?: string;
  category?: FakeCallCategory;
  delaySeconds: number;
}): Promise<ServiceResult<BackendFakeCallSession>> {
  const endpoint = input.delaySeconds > 0 ? '/fake-calls/schedule' : '/fake-calls/trigger';
  const res = await apiRequest<{ fakeCallSession: BackendFakeCallSession }>(endpoint, {
    method: 'POST',
    body: {
      ...(input.callerPresetId ? { callerPresetId: input.callerPresetId } : {}),
      ...(input.customCallerName ? { customCallerName: input.customCallerName.trim() } : {}),
      ...(input.category ? { category: input.category } : {}),
      delaySeconds: input.delaySeconds,
    },
  });

  if (!res.ok) return res;
  return { ok: true, data: res.data.fakeCallSession };
}

export async function fetchScheduledFakeCall(): Promise<ServiceResult<BackendFakeCallSession | null>> {
  const res = await apiRequest<{ scheduled: BackendFakeCallSession | null }>('/fake-calls/scheduled');
  if (!res.ok) return res;
  return { ok: true, data: res.data.scheduled ?? null };
}

export async function cancelBackendFakeCall(sessionId?: string): Promise<ServiceResult<void>> {
  const res = await apiRequest('/fake-calls/cancel', {
    method: 'POST',
    body: sessionId ? { sessionId } : {},
  });
  if (!res.ok) return res;
  return { ok: true, data: undefined };
}

// Schedules a local OS notification fallback so backgrounded apps still alert the user
// when the scheduled time arrives. Returns null if notifications are unavailable/denied.
export async function scheduleFakeCallNotification(
  caller: FakeCallCaller,
  delaySeconds: number,
  sessionId: string
): Promise<{ notificationId: string | null; backgroundSupported: boolean }> {
  if (delaySeconds <= 0 || Platform.OS === 'web') {
    return { notificationId: null, backgroundSupported: false };
  }

  const Notifications = getNotificationsModule();
  if (!Notifications) {
    return { notificationId: null, backgroundSupported: false };
  }

  try {
    const perm = await Notifications.getPermissionsAsync();
    let granted = perm.granted;
    if (!granted && perm.canAskAgain) {
      const req = await Notifications.requestPermissionsAsync();
      granted = req.granted;
    }
    if (!granted) {
      return { notificationId: null, backgroundSupported: false };
    }

    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync('fake-call', {
        name: 'Simulated Fake Calls',
        importance: Notifications.AndroidImportance.MAX,
        vibrationPattern: [0, 500, 400, 500],
        sound: 'default',
      });
    }

    const notificationId = await Notifications.scheduleNotificationAsync({
      content: {
        title: `Incoming Call: ${caller.name}`,
        body: `${caller.lineLabel} — Tap to open simulated call screen`,
        sound: true,
        data: {
          type: 'fake_call',
          sessionId,
          callerName: caller.name,
          callerSubtitle: caller.lineLabel,
          callerInitials: caller.initials,
          avatarColor: caller.avatarColor,
          audioScript: caller.audioScript,
        },
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL,
        seconds: Math.max(1, Math.round(delaySeconds)),
        ...(Platform.OS === 'android' ? { channelId: 'fake-call' } : {}),
      },
    });

    return { notificationId, backgroundSupported: true };
  } catch {
    return { notificationId: null, backgroundSupported: false };
  }
}

export async function cancelFakeCallNotification(notificationId?: string | null): Promise<void> {
  if (!notificationId || Platform.OS === 'web') return;
  const Notifications = getNotificationsModule();
  if (!Notifications) return;
  try {
    await Notifications.cancelScheduledNotificationAsync(notificationId);
  } catch {
    // Ignore if already fired or dismissed.
  }
}
