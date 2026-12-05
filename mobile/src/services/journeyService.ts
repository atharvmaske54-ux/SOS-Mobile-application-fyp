import { CompanionJourney, LatLng, ServiceResult } from '../types';
import { apiRequest } from './api';

export type StartJourneyInput = {
  startLocationName: string;
  destinationName?: string;
  durationMinutes: number;
  coords?: LatLng | null;
};

export async function startJourney(input: StartJourneyInput): Promise<ServiceResult<CompanionJourney>> {
  const res = await apiRequest<{ journey: CompanionJourney }>('/companion/start', {
    method: 'POST',
    body: {
      startLocationName: input.startLocationName.trim() || 'Current Location',
      ...(input.destinationName?.trim() ? { destinationName: input.destinationName.trim() } : {}),
      durationMinutes: input.durationMinutes,
      ...(input.coords ? { latitude: input.coords.latitude, longitude: input.coords.longitude } : {}),
    },
  });

  if (!res.ok) return res;
  return { ok: true, data: res.data.journey };
}

export async function getJourneyStatus(): Promise<ServiceResult<CompanionJourney | null>> {
  const res = await apiRequest<{ hasActiveJourney: boolean; journey: CompanionJourney | null }>('/companion/status');
  if (!res.ok) return res;
  return {
    ok: true,
    data: res.data.hasActiveJourney && res.data.journey?.status === 'active' ? res.data.journey : null,
  };
}

export async function extendJourney(journeyId: string, extendMinutes = 10): Promise<ServiceResult<CompanionJourney>> {
  const res = await apiRequest<{ journey: CompanionJourney }>('/companion/check-in', {
    method: 'POST',
    body: { journeyId, extendMinutes },
  });
  if (!res.ok) return res;
  return { ok: true, data: res.data.journey };
}

export async function completeJourney(journeyId?: string): Promise<ServiceResult<CompanionJourney>> {
  const res = await apiRequest<{ journey: CompanionJourney }>('/companion/complete', {
    method: 'POST',
    body: journeyId ? { journeyId } : {},
  });
  if (!res.ok) return res;
  return { ok: true, data: res.data.journey };
}

