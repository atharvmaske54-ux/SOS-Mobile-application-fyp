import { NearbyPlace, ServiceResult } from '../types';
import { apiRequest } from './api';

type NearbyResponse = { places: (NearbyPlace & { address?: string })[]; source?: string };

export async function getNearbyEmergencyServices(
  latitude: number,
  longitude: number,
  radius = 5000,
): Promise<ServiceResult<NearbyResponse>> {
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
    return { ok: false, error: 'A valid current location is required.' };
  }
  return apiRequest<NearbyResponse>(
    `/map/nearby?lat=${encodeURIComponent(latitude)}&lng=${encodeURIComponent(longitude)}&radius=${radius}`,
  );
}
