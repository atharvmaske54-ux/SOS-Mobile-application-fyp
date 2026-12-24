import { LatLng, SafeSpot, ServiceResult } from '../types';
import { apiRequest } from './api';

export const SAFE_SPOT_RADIUS_M = 3000;

// Police stations, hospitals and places open late near a point (OpenStreetMap data).
export async function getSafeSpots(point: LatLng): Promise<ServiceResult<SafeSpot[]>> {
  const result = await apiRequest<{ spots: SafeSpot[] }>(
    `/map/safe-spots?lat=${point.latitude}&lng=${point.longitude}&radius=${SAFE_SPOT_RADIUS_M}`,
    { timeoutMs: 60000 }, // the free server may need to wake up first
  );
  return result.ok ? { ok: true, data: result.data.spots } : result;
}
