import { Linking } from 'react-native';
import { LatLng, NavStep, Place, RiskZone, SafeRoute, ServiceResult, TravelMode } from '../types';
import { USE_MOCK } from '../config';
import { detourPoints, distanceMeters, evaluateRoute, rankRoutes } from '../logic/riskEngine';
import { apiRequest } from './api';

// ---------- Destination search (Nominatim) ----------

export async function searchPlaces(query: string, near?: LatLng): Promise<ServiceResult<Place[]>> {
  const q = query.trim();
  if (q.length < 3) return { ok: false, error: 'Type at least 3 letters to search.' };
  if (!USE_MOCK) {
    const params = new URLSearchParams({ q, ...(near ? { lat: String(near.latitude), lng: String(near.longitude) } : {}) });
    const result = await apiRequest<{ places: Place[] }>(`/map/search?${params}`, { timeoutMs: 60000 });
    return result.ok ? { ok: true, data: result.data.places } : result;
  }
  // USE_MOCK: call Nominatim directly (same parameters as the backend).
  try {
    const params = new URLSearchParams({ q, format: 'jsonv2', limit: '6', countrycodes: 'in' });
    if (near) params.set('viewbox', `${near.longitude - 0.5},${near.latitude + 0.5},${near.longitude + 0.5},${near.latitude - 0.5}`);
    const res = await fetch(`https://nominatim.openstreetmap.org/search?${params}`, {
      headers: { 'User-Agent': 'GuardianX-student-project/1.0' },
      signal: AbortSignal.timeout(8000),
    });
    const data: { place_id: number; name?: string; display_name: string; lat: string; lon: string }[] = await res.json();
    return {
      ok: true,
      data: data.map(d => ({ id: String(d.place_id), name: d.name || d.display_name.split(',')[0], address: d.display_name, latitude: Number(d.lat), longitude: Number(d.lon) })),
    };
  } catch {
    return { ok: false, error: "Can't search right now. Check your internet connection." };
  }
}

// ---------- Safe routes ----------

export async function getSafeRoutes(origin: LatLng, destination: LatLng, mode: TravelMode, zones: RiskZone[]): Promise<ServiceResult<SafeRoute[]>> {
  if (!USE_MOCK) {
    const result = await apiRequest<{ routes: SafeRoute[] }>('/map/safe-route', { method: 'POST', body: { origin, destination, mode }, timeoutMs: 60000 });
    return result.ok ? { ok: true, data: result.data.routes } : result;
  }
  try {
    return { ok: true, data: await calculateLocally(origin, destination, mode, zones) };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'Could not calculate routes.' };
  }
}

// USE_MOCK version of backend-api/services/safeRouting.js#calculateSafeRoutes.
const OSRM_URL: Record<TravelMode, string> = {
  walking: 'https://routing.openstreetmap.de/routed-foot/route/v1/driving',
  driving: 'https://routing.openstreetmap.de/routed-car/route/v1/driving',
};

async function fetchOsrm(stops: LatLng[], mode: TravelMode, alternatives: boolean) {
  const coords = stops.map(p => `${p.longitude},${p.latitude}`).join(';');
  const res = await fetch(`${OSRM_URL[mode]}/${coords}?alternatives=${alternatives ? 3 : 'false'}&overview=full&geometries=geojson&steps=true`, {
    signal: AbortSignal.timeout(12000),
  }).catch(() => null);
  const data = res ? await res.json().catch(() => null) : null;
  if (!data || data.code !== 'Ok') throw new Error(data?.code === 'NoRoute' ? 'No route found between these places.' : 'The routing service is not available right now.');
  return (data.routes as { geometry: { coordinates: [number, number][] }; distance: number; duration: number; legs?: OsrmLeg[] }[]).map(r => ({
    coordinates: r.geometry.coordinates.map(([longitude, latitude]) => ({ latitude, longitude })),
    distanceKm: Math.round(r.distance / 10) / 100,
    durationMin: Math.max(1, Math.round(r.duration / 60)),
    steps: osrmSteps(r.legs ?? []),
  }));
}

type OsrmLeg = { steps?: { distance: number; name?: string; maneuver: { type: string; modifier?: string; exit?: number; location: [number, number] } }[] };

// Same as backend safeRouting.js#osrmSteps: one flat step list; the stop at a detour point is dropped.
function osrmSteps(legs: OsrmLeg[]): NavStep[] {
  return legs.flatMap((leg, legIndex) =>
    (leg.steps ?? [])
      .filter(s => !(s.maneuver.type === 'arrive' && legIndex < legs.length - 1) && !(s.maneuver.type === 'depart' && legIndex > 0))
      .map(s => ({
        type: s.maneuver.type,
        modifier: s.maneuver.modifier ?? '',
        name: s.name ?? '',
        exit: s.maneuver.exit,
        distanceM: Math.round(s.distance),
        location: { latitude: s.maneuver.location[1], longitude: s.maneuver.location[0] },
      })),
  );
}

async function calculateLocally(origin: LatLng, destination: LatLng, mode: TravelMode, zones: RiskZone[]) {
  type Raw = Awaited<ReturnType<typeof fetchOsrm>>[number] & { via?: LatLng };
  const evaluate = (r: Raw, i: number) => ({ ...r, id: `route-${i + 1}`, ...evaluateRoute(r.coordinates, zones) });
  const raws: Raw[] = (await fetchOsrm([origin, destination], mode, true)).slice(0, 3);

  const first = evaluate(raws[0], 0);
  const avoidable = first.zonesCrossed
    .map(c => zones.find(z => z.id === c.id)!)
    .filter(z => distanceMeters(origin, z.center) > z.radiusMeters && distanceMeters(destination, z.center) > z.radiusMeters)
    .sort((a, b) => b.riskScore - a.riskScore);
  if (raws.length < 3 && avoidable[0]) {
    for (const via of detourPoints(avoidable[0], origin, destination)) {
      if (raws.length >= 3) break;
      try {
        const [detour] = await fetchOsrm([origin, via, destination], mode, false);
        const duplicate = raws.some(r => Math.abs(r.distanceKm - detour.distanceKm) / r.distanceKm < 0.02 && Math.abs(r.durationMin - detour.durationMin) / r.durationMin < 0.02);
        if (!duplicate) raws.push({ ...detour, via });
      } catch {}
    }
  }
  const quickest = Math.min(...raws.map(r => r.durationMin));
  return rankRoutes(raws.filter(r => r.durationMin <= quickest * 2).map(evaluate));
}

// ---------- Start navigation in Google Maps ----------

// Opens turn-by-turn navigation in the Google Maps app. For a detour route we pass its detour
// point as a waypoint so Google goes around the risk zone too. (Each waypoint becomes a stop in
// Google Maps, so we only add the one that matters instead of many points along the line.)
export async function openInGoogleMaps(route: SafeRoute, mode: TravelMode): Promise<boolean> {
  const path = route.coordinates;
  const fmt = (p: LatLng) => `${p.latitude.toFixed(6)},${p.longitude.toFixed(6)}`;
  const params = new URLSearchParams({ api: '1', origin: fmt(path[0]), destination: fmt(path[path.length - 1]), travelmode: mode });
  if (route.via) params.set('waypoints', fmt(route.via));
  try {
    await Linking.openURL(`https://www.google.com/maps/dir/?${params}`);
    return true;
  } catch {
    return false;
  }
}
