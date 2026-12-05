import type { FakeCallCaller, FakeCallCategory, ScheduledFakeCall } from '../types';

export const FAKE_CALL_CATEGORIES: ('All' | FakeCallCategory)[] = [
  'All',
  'Family',
  'Friend',
  'Campus Security',
];

export const FAKE_CALL_DELAYS = [
  { seconds: 0, label: 'Trigger Now', icon: 'bolt' as const },
  { seconds: 10, label: 'In 10 Seconds', icon: 'clock' as const },
  { seconds: 60, label: 'In 1 Minute', icon: 'hourglass-half' as const },
  { seconds: 300, label: 'In 5 Minutes', icon: 'stopwatch' as const },
] as const;

export const DEFAULT_FAKE_CALL_PRESETS: FakeCallCaller[] = [
  {
    id: 'preset-mom',
    name: 'Mom',
    category: 'Family',
    subtitle: 'Family Member',
    lineLabel: 'Simulated Family Call',
    initials: 'M',
    avatarColor: '#6D28D9',
    audioScript: 'Hey! Where are you right now? I am waiting near the gate, stay on the line with me.',
  },
  {
    id: 'preset-dad',
    name: 'Dad',
    category: 'Family',
    subtitle: 'Family Member',
    lineLabel: 'Simulated Family Call',
    initials: 'D',
    avatarColor: '#2563EB',
    audioScript: 'Hi, I just arrived outside. Keep talking to me until you reach the main entrance.',
  },
  {
    id: 'preset-friend',
    name: 'Riya (Friend)',
    category: 'Friend',
    subtitle: 'Close Friend',
    lineLabel: 'Simulated Friend Call',
    initials: 'R',
    avatarColor: '#059669',
    audioScript: 'Hey! I am already waiting for you at the bus stop. Are you on your way?',
  },
  {
    id: 'preset-security',
    name: 'Campus Security Desk',
    category: 'Campus Security',
    subtitle: 'Campus Safety Patrol',
    lineLabel: 'Simulated Campus Security Line',
    initials: 'CS',
    avatarColor: '#DC2626',
    audioScript: 'This is Campus Security checking in on your route. Stay on this call while you walk to the checkpoint.',
  },
];

export function getCallerInitials(name: string): string {
  const parts = String(name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'FC';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

export function buildCustomCaller(name: string, category: FakeCallCategory): FakeCallCaller {
  const cleanName = name.trim() || 'Caller';
  return {
    id: `custom-${cleanName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
    name: cleanName,
    category,
    subtitle: category === 'Custom' ? 'Custom Caller' : category,
    lineLabel: `Simulated ${category} Call`,
    initials: getCallerInitials(cleanName),
    avatarColor: '#36064D',
    audioScript: 'Hey, I am waiting for you outside. Please stay on the line.',
  };
}

export function formatCallDuration(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

export function formatScheduleCountdown(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '0:00';
  const totalSeconds = Math.ceil(ms / 1000);
  const m = Math.floor(totalSeconds / 60);
  const s = totalSeconds % 60;
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

// Guarantees a scheduled fake call triggers at most once per sessionId.
export function evaluateFakeCallSchedule(
  schedule: ScheduledFakeCall | null,
  triggeredIds: Set<string>,
  now = Date.now()
): 'none' | 'trigger' {
  if (!schedule) return 'none';
  if (schedule.triggered || triggeredIds.has(schedule.sessionId)) return 'none';
  return now >= schedule.triggerAt ? 'trigger' : 'none';
}
