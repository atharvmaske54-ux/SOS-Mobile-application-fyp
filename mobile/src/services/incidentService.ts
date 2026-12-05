import { LatLng, ServiceResult } from '../types';
import { apiRequest } from './api';

export type IncidentReport = {
  id: string;
  type: string;
  description: string;
  location: string;
  latitude: number | null;
  longitude: number | null;
  dateTime: string;
  isAnonymous: boolean;
  reporterName: string;
  status: string;
  workflowStage: string;
  createdAt: string;
};

export type CreateIncidentInput = {
  type: string;
  description: string;
  location: string;
  coords?: LatLng | null;
  isAnonymous: boolean;
};

export async function createIncidentReport(input: CreateIncidentInput): Promise<ServiceResult<IncidentReport>> {
  const res = await apiRequest<{ data: IncidentReport }>('/incidents', {
    method: 'POST',
    body: {
      type: input.type,
      description: input.description.trim(),
      location: input.location.trim(),
      ...(input.coords ? { latitude: input.coords.latitude, longitude: input.coords.longitude } : {}),
      isAnonymous: input.isAnonymous,
    },
  });
  if (!res.ok) return res;
  return { ok: true, data: res.data.data };
}

export async function fetchMyIncidentReports(): Promise<ServiceResult<IncidentReport[]>> {
  const res = await apiRequest<{ data: IncidentReport[] }>('/incidents/my-reports');
  if (!res.ok) return res;
  return { ok: true, data: Array.isArray(res.data.data) ? res.data.data : [] };
}
