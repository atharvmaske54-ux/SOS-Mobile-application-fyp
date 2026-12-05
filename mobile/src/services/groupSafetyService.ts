import { GroupMember, MemberLocation, toMemberLocation } from '../logic/groupSafety';
import { getApiBaseUrl } from './api';
import { readJson, StorageKeys, writeJson } from './storage';

// Group members are saved on this phone only (name + their live-share token).
export async function loadGroupMembers(): Promise<GroupMember[]> {
  const saved = await readJson<GroupMember[]>(StorageKeys.groupMembers);
  return Array.isArray(saved) ? saved : [];
}

export async function saveGroupMembers(members: GroupMember[]): Promise<void> {
  await writeJson(StorageKeys.groupMembers, members);
}

// Reads one member's latest position from the public live-share endpoint.
// Uses fetch directly (not apiRequest) because 410 "sharing ended" must be told apart from a network error.
export async function fetchMemberLocation(shareToken: string): Promise<MemberLocation> {
  const base = getApiBaseUrl();
  if (!base) return { status: 'unreachable' };
  try {
    const res = await fetch(`${base}/live-share/track/${encodeURIComponent(shareToken)}`, {
      signal: AbortSignal.timeout(20000),
    });
    const body = await res.json().catch(() => null);
    return toMemberLocation(res.status, body);
  } catch {
    return toMemberLocation(null, null);
  }
}
