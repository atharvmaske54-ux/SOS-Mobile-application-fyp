import { RiskZone, ServiceResult } from '../types';
import { USE_MOCK } from '../config';
import { scoreZones } from '../logic/riskEngine';
import { SAMPLE_ZONES } from '../data/sampleZones';
import { apiRequest } from './api';
import { readJson, StorageKeys, writeJson } from './storage';

// Scores depend on the time of day, so a fresh copy is fetched at most every 10 minutes.
const FRESH_MS = 10 * 60 * 1000;
let memory: { at: number; zones: RiskZone[] } | null = null;

export type ZonesResult = ServiceResult<RiskZone[]> & { stale?: boolean };

// Risk zones scored for "now". When offline, the last saved copy is returned with stale: true
// so the map and the 200 m alerts still work without internet.
export async function getRiskZones(force = false): Promise<ZonesResult> {
  if (USE_MOCK) return { ok: true, data: scoreZones(SAMPLE_ZONES, new Date()) };
  if (!force && memory && Date.now() - memory.at < FRESH_MS) return { ok: true, data: memory.zones };

  const result = await apiRequest<{ zones: RiskZone[] }>('/risk/zones');
  if (result.ok) {
    memory = { at: Date.now(), zones: result.data.zones };
    await writeJson(StorageKeys.riskZones, result.data.zones);
    return { ok: true, data: result.data.zones };
  }
  const saved = await readJson<RiskZone[]>(StorageKeys.riskZones);
  return saved?.length ? { ok: true, data: saved, stale: true } : result;
}
