export const LIVE_SHARE_DURATIONS = [15, 30, 60] as const;
export type LiveShareDuration = (typeof LIVE_SHARE_DURATIONS)[number];

export const CHECK_IN_DURATIONS = [5, 10, 15, 30] as const;
export const CHECK_IN_WARNING_THRESHOLD_MS = 30_000;

export function getRemainingMs(endTime: number | null | undefined, now = Date.now()): number {
  if (!endTime || !Number.isFinite(endTime)) return 0;
  return Math.max(0, endTime - now);
}

export function formatCountdown(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '0:00';
  const totalSeconds = Math.ceil(ms / 1000);
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  const s = totalSeconds % 60;
  if (h > 0) {
    return `${h}:${m < 10 ? '0' : ''}${m}:${s < 10 ? '0' : ''}${s}`;
  }
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

export function isCheckInWarningDue(endTime: number | null | undefined, now = Date.now()): boolean {
  const remaining = getRemainingMs(endTime, now);
  return remaining > 0 && remaining <= CHECK_IN_WARNING_THRESHOLD_MS;
}

export function isCheckInExpired(endTime: number | null | undefined, now = Date.now()): boolean {
  return Boolean(endTime && Number.isFinite(endTime) && now >= endTime);
}

export function formatExpectedEndTime(isoOrMs: string | number): string {
  const date = typeof isoOrMs === 'number' ? new Date(isoOrMs) : new Date(isoOrMs);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function isValidLiveShareDuration(minutes: number): minutes is LiveShareDuration {
  return (LIVE_SHARE_DURATIONS as readonly number[]).includes(minutes);
}

export type CheckInSessionLike = {
  id: string;
  durationMinutes: number;
  startedAt: number;
  endTime: number;
  sosTriggered?: boolean;
};

// Evaluates a check-in tick and guarantees at most one SOS trigger per session ID.
export function evaluateCheckInTick(
  session: CheckInSessionLike | null,
  triggeredIds: Set<string>,
  warningFired: boolean,
  now = Date.now()
): {
  action: 'none' | 'warn' | 'trigger_sos';
  remainingMs: number;
} {
  if (!session) return { action: 'none', remainingMs: 0 };

  const remainingMs = getRemainingMs(session.endTime, now);

  if (now >= session.endTime) {
    if (session.sosTriggered || triggeredIds.has(session.id)) {
      return { action: 'none', remainingMs: 0 };
    }
    return { action: 'trigger_sos', remainingMs: 0 };
  }

  if (!warningFired && remainingMs > 0 && remainingMs <= CHECK_IN_WARNING_THRESHOLD_MS) {
    return { action: 'warn', remainingMs };
  }

  return { action: 'none', remainingMs };
}

export const JOURNEY_DURATIONS = [15, 30, 45, 60] as const;

export type JourneyLike = {
  id: string;
  startLocationName: string;
  destinationName?: string;
  durationMinutes: number;
  expectedEndTime: string;
  status: string;
};

export type JourneyDisplayInfo = {
  statusLabel: 'Active' | 'Overdue';
  isOverdue: boolean;
  startLocation: string;
  destination: string | null;
  durationMinutes: number;
  expectedEndFormatted: string;
  remainingMs: number;
  remainingFormatted: string;
};

export function getJourneyDisplayInfo(journey: JourneyLike | null | undefined, now = Date.now()): JourneyDisplayInfo | null {
  if (!journey || journey.status !== 'active') return null;

  const endMs = new Date(journey.expectedEndTime).getTime();
  const remainingMs = getRemainingMs(endMs, now);
  const isOverdue = Number.isFinite(endMs) && now >= endMs;

  const dest = journey.destinationName?.trim();

  return {
    statusLabel: isOverdue ? 'Overdue' : 'Active',
    isOverdue,
    startLocation: journey.startLocationName?.trim() || 'Current Location',
    destination: dest ? dest : null,
    durationMinutes: journey.durationMinutes,
    expectedEndFormatted: formatExpectedEndTime(journey.expectedEndTime),
    remainingMs,
    remainingFormatted: formatCountdown(remainingMs),
  };
}
