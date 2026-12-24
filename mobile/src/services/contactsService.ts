import { EmergencyContact, ServiceResult } from '../types';
import { apiRequest } from './api';
import { syncContacts } from './floatingSosService';
import { readJson, StorageKeys, writeJson } from './storage';

export type ContactInput = { name: string; phone: string; relation: string; isPrimary?: boolean };

// Every change returns the full, server-sorted list (primary first), which we also save on the
// phone. SOS reads that saved copy, so it still works with no internet connection.
async function saveList(result: ServiceResult<{ contacts: EmergencyContact[] }>): Promise<ServiceResult<EmergencyContact[]>> {
  if (!result.ok) return result;
  await writeJson(StorageKeys.contacts, result.data.contacts);
  syncContacts(result.data.contacts); // copy for the Floating SOS bubble (native code)
  return { ok: true, data: result.data.contacts };
}

export const getCachedContacts = async () => (await readJson<EmergencyContact[]>(StorageKeys.contacts)) ?? [];

export const fetchContacts = async () => saveList(await apiRequest('/auth/contacts'));

export const addContact = async (input: ContactInput) =>
  saveList(await apiRequest('/auth/contacts', { method: 'POST', body: input }));

export const updateContact = async (id: string, input: ContactInput) =>
  saveList(await apiRequest(`/auth/contacts/${encodeURIComponent(id)}`, { method: 'PUT', body: input }));

export const setPrimaryContact = async (id: string) =>
  saveList(await apiRequest(`/auth/contacts/${encodeURIComponent(id)}/primary`, { method: 'PATCH' }));

export const deleteContact = async (id: string) =>
  saveList(await apiRequest(`/auth/contacts/${encodeURIComponent(id)}`, { method: 'DELETE' }));
