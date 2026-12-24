import { EmergencyContact, LatLng, ServiceResult, User } from '../types';
import { apiRequest } from './api';
import { readJson, readString, removeKeys, StorageKeys, writeJson, writeString } from './storage';
import { clearUser, syncContacts } from './floatingSosService';
import { signOutOfGoogle } from './googleAuth';

type Session = { token: string; user: User; contacts: EmergencyContact[] };

export type RegisterInput = {
  name: string;
  email: string;
  phone: string;
  address: string;
  password: string;
  location?: LatLng;
};

// Saving the token is what keeps the user logged in after the app is closed.
async function saveSession(result: ServiceResult<Session>): Promise<ServiceResult<User>> {
  if (!result.ok) return result;
  const { token, user, contacts } = result.data;
  await writeString(StorageKeys.token, token);
  await writeJson(StorageKeys.user, user);
  await writeJson(StorageKeys.contacts, contacts);
  syncContacts(contacts, user.id); // copy for the Floating SOS bubble (native code)
  return { ok: true, data: user };
}

export const login = async (email: string, password: string) =>
  saveSession(await apiRequest<Session>('/auth/login', { method: 'POST', auth: false, body: { email: email.trim(), password } }));

export const register = async (input: RegisterInput) =>
  saveSession(
    await apiRequest<Session>('/auth/register', {
      method: 'POST',
      auth: false,
      body: { ...input, email: input.email.trim(), location: input.location && { ...input.location, address: input.address } },
    })
  );

export const loginWithGoogle = async (idToken: string) =>
  saveSession(await apiRequest<Session>('/auth/google', { method: 'POST', auth: false, body: { idToken } }));

// The user saved on the phone, used to open the app instantly (and offline) before the server answers.
export async function getSavedSession(): Promise<User | null> {
  const token = await readString(StorageKeys.token);
  const user = token ? await readJson<User>(StorageKeys.user) : null;
  // Users who were already logged in when the Floating SOS bubble was added also need the native copy.
  if (user) syncContacts((await readJson<EmergencyContact[]>(StorageKeys.contacts)) ?? [], user.id);
  return user;
}

// Fresh profile from the server; also refreshes the saved copy.
export async function fetchProfile(): Promise<ServiceResult<User>> {
  const result = await apiRequest<{ user: User; contacts: EmergencyContact[] }>('/auth/me');
  if (!result.ok) return result;
  await writeJson(StorageKeys.user, result.data.user);
  await writeJson(StorageKeys.contacts, result.data.contacts);
  syncContacts(result.data.contacts, result.data.user.id);
  return { ok: true, data: result.data.user };
}

export type ProfileUpdate = { name?: string; phone?: string; address?: string; location?: LatLng & { address: string } };

export async function updateProfile(update: ProfileUpdate): Promise<ServiceResult<User>> {
  const result = await apiRequest<{ user: User }>('/auth/profile', { method: 'PUT', body: update });
  if (!result.ok) return result;
  await writeJson(StorageKeys.user, result.data.user);
  return { ok: true, data: result.data.user };
}

// Logging out removes everything personal from the phone.
export async function logout(): Promise<void> {
  clearUser(); // native contacts removed, Floating SOS bubble off
  await removeKeys(StorageKeys.token, StorageKeys.user, StorageKeys.contacts, StorageKeys.riskAlerts);
  await signOutOfGoogle();
}
