// Pure helpers for Group Safety (members on the map). No React or network code here,
// so the rules can be unit-tested from the backend test suite.
//
// How it works: each member starts Live Location Sharing on their own phone and sends
// their tracking link. Adding that link here puts them on your Group map. Their position
// is read from the public endpoint GET /live-share/track/:token every few seconds.

export const GROUP_REFRESH_MS = 15_000;
export const MAX_GROUP_MEMBERS = 10;
// A location older than this is shown as "last seen" instead of "live".
export const STALE_AFTER_MS = 2 * 60 * 1000;

export type GroupMember = {
  id: string;
  name: string;
  shareToken: string;
  addedAt: string;
};

export type MemberStatus = 'loading' | 'live' | 'stale' | 'ended' | 'unreachable';

export type MemberLocation = {
  status: MemberStatus;
  latitude?: number;
  longitude?: number;
  updatedAt?: string;
  expiresAt?: string;
  sharedName?: string;
};

// Share tokens are 24 hex characters (crypto.randomBytes(12) on the backend).
const TOKEN_PATTERN = /^[a-f0-9]{24}$/i;

// Accepts a full tracking link (".../track/<token>"), the API link, the whole share
// message ("Track my live location ...: https://.../track/<token>"), or just the token.
export function extractShareToken(input: string): string | null {
  const text = (input ?? '').trim();
  if (!text) return null;
  const fromLink = text.match(/\/track\/([a-f0-9]{24})(?![a-f0-9])/i);
  if (fromLink) return fromLink[1].toLowerCase();
  return TOKEN_PATTERN.test(text) ? text.toLowerCase() : null;
}

export type AddMemberCheck = { ok: true; token: string; name: string } | { ok: false; error: string };

export function validateNewMember(name: string, link: string, existing: GroupMember[]): AddMemberCheck {
  const cleanName = (name ?? '').trim();
  if (!cleanName) return { ok: false, error: 'Enter the member’s name.' };
  if (cleanName.length > 40) return { ok: false, error: 'Name must be 40 characters or fewer.' };
  const token = extractShareToken(link);
  if (!token) return { ok: false, error: 'Paste the GuardianX tracking link the member shared with you.' };
  if (existing.some(m => m.shareToken === token)) return { ok: false, error: 'This member is already in your group.' };
  if (existing.length >= MAX_GROUP_MEMBERS) return { ok: false, error: `A group can have up to ${MAX_GROUP_MEMBERS} members.` };
  return { ok: true, token, name: cleanName };
}

// Turns the backend's answer into a status for the map and list.
export function toMemberLocation(
  httpStatus: number | null,
  body: { active?: boolean; session?: { userName?: string; expiresAt?: string; lastLocation?: { latitude?: number; longitude?: number; updatedAt?: string } } } | null,
  now = Date.now()
): MemberLocation {
  if (httpStatus === null) return { status: 'unreachable' };
  if (httpStatus === 404 || httpStatus === 410) return { status: 'ended' };
  const loc = body?.session?.lastLocation;
  if (httpStatus !== 200 || !body?.active || !loc || !Number.isFinite(loc.latitude) || !Number.isFinite(loc.longitude)) {
    return { status: 'unreachable' };
  }
  const updatedMs = loc.updatedAt ? new Date(loc.updatedAt).getTime() : NaN;
  const stale = !Number.isFinite(updatedMs) || now - updatedMs > STALE_AFTER_MS;
  return {
    status: stale ? 'stale' : 'live',
    latitude: loc.latitude,
    longitude: loc.longitude,
    updatedAt: loc.updatedAt,
    expiresAt: body.session?.expiresAt,
    sharedName: body.session?.userName,
  };
}

// "just now", "3 min ago", "2 h ago".
export function formatLastSeen(updatedAt: string | undefined, now = Date.now()): string {
  if (!updatedAt) return 'unknown';
  const diff = now - new Date(updatedAt).getTime();
  if (!Number.isFinite(diff)) return 'unknown';
  if (diff < 60_000) return 'just now';
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)} min ago`;
  return `${Math.floor(diff / 3_600_000)} h ago`;
}

export const memberStatusLabel: Record<MemberStatus, string> = {
  loading: 'Checking…',
  live: 'Live',
  stale: 'Last seen',
  ended: 'Sharing ended',
  unreachable: 'Can’t reach server',
};

export function canShowOnMap(loc: MemberLocation | undefined): loc is MemberLocation & { latitude: number; longitude: number } {
  return !!loc && (loc.status === 'live' || loc.status === 'stale') && Number.isFinite(loc.latitude) && Number.isFinite(loc.longitude);
}
