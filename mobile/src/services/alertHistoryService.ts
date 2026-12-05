import { LatLng, RiskAlert, RiskZone } from '../types';
import { readJson, removeKeys, StorageKeys, writeJson } from './storage';

const MAX_ALERTS = 100;
const DEDUP_WINDOW_MS = 30 * 60 * 1000;
const PROXIMITY_RADIUS_METERS = 200;

// Serializes read-modify-write alert updates and tracks recent alerts in memory
// so concurrent foreground watchers never emit duplicate notifications.
const recentAlertAt = new Map<string, number>();
let alertQueue: Promise<unknown> = Promise.resolve();

function withAlertLock<T>(fn: () => Promise<T>): Promise<T> {
  const next = alertQueue.then(fn, fn);
  alertQueue = next.catch(() => {});
  return next;
}

export const getRiskAlerts = async () => (await readJson<RiskAlert[]>(StorageKeys.riskAlerts)) ?? [];

export function addRiskAlert(alert: RiskAlert): Promise<boolean> {
  return withAlertLock(async () => {
    const now = Date.now();
    const lastMemoryAt = recentAlertAt.get(alert.zoneId);
    if (lastMemoryAt && now - lastMemoryAt < DEDUP_WINDOW_MS) {
      return false;
    }

    const existing = await getRiskAlerts();
    const recentDuplicate = existing.some(
      item => item.zoneId === alert.zoneId && now - new Date(item.timestamp).getTime() < DEDUP_WINDOW_MS
    );
    if (recentDuplicate) {
      recentAlertAt.set(alert.zoneId, now);
      return false;
    }

    recentAlertAt.set(alert.zoneId, now);
    await writeJson(StorageKeys.riskAlerts, [alert, ...existing].slice(0, MAX_ALERTS));
    return true;
  });
}

const toRadians = (value: number) => (value * Math.PI) / 180;
export function distanceBetween(a: LatLng, b: LatLng): number {
  const dLat = toRadians(b.latitude - a.latitude);
  const dLng = toRadians(b.longitude - a.longitude);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRadians(a.latitude)) * Math.cos(toRadians(b.latitude)) * Math.sin(dLng / 2) ** 2;
  return 6371000 * 2 * Math.asin(Math.sqrt(h));
}

// Creates a local alert when the user enters the 200 m radius of a High/Critical zone.
export async function recordProximityRiskAlerts(
  location: LatLng,
  zones: RiskZone[],
): Promise<RiskAlert[]> {
  const created: RiskAlert[] = [];
  for (const zone of zones) {
    // Sample/demo zones must never generate real-world safety alerts.
    if (zone.isSample) continue;
    if (zone.riskLevel !== 'High' && zone.riskLevel !== 'Critical') continue;
    const distanceMeters = distanceBetween(location, zone.center);
    if (distanceMeters > PROXIMITY_RADIUS_METERS) continue;
    const alert: RiskAlert = {
      id: `RISK-${zone.id}-${Date.now()}`,
      zoneId: zone.id,
      zoneName: zone.name,
      riskLevel: zone.riskLevel,
      distanceMeters,
      timestamp: new Date().toISOString(),
    };
    if (await addRiskAlert(alert)) created.push(alert);
  }
  return created;
}

export async function clearRiskAlerts(): Promise<void> {
  recentAlertAt.clear();
  await removeKeys(StorageKeys.riskAlerts);
}
