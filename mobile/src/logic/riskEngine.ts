// GuardianX rule-based risk engine (TypeScript copy of backend-api/services/riskScoring.js and
// safeRouting.js). The app uses it only when USE_MOCK is on; normally the backend does this work.
// Keep both copies identical in behaviour: the same inputs must give the same scores and labels.
import { areaName } from './riskText';
import { LatLng, RiskLevel, RiskZone, RouteLabel, SafeRoute } from '../types';

const TIME_ZONE = 'Asia/Kolkata';

// ---------- Zone scoring ----------

export type RawZone = {
  id: string;
  name: string;
  center: LatLng;
  radiusMeters: number;
  policeStation?: string;
  crimeData: { womenCrimes?: number; theftRobbery?: number; otherCrimes?: number };
  surroundings: Partial<Record<keyof typeof SURROUNDING_LIMITS, number>>;
  source?: string;
};

// W = 3 × crimes against women + 2 × theft/robbery + 1 × other crimes
export const weightedCrime = ({ womenCrimes = 0, theftRobbery = 0, otherCrimes = 0 }: RawZone['crimeData']) =>
  3 * womenCrimes + 2 * theftRobbery + otherCrimes;

// Crime score = min(100, 50 × W / city average W)
export const crimeScore = (w: number, cityAverageW: number) => (cityAverageW > 0 ? Math.min(100, (50 * w) / cityAverageW) : 0);

// Each factor is capped at its maximum; a factor with no data counts as 0 (never invented).
export const SURROUNDING_LIMITS = {
  poorLighting: 30,
  noPoliceWithin1km: 25,
  industrialArea: 20,
  narrowLanes: 15,
  fewLateOpenPlaces: 10,
};

export const surroundingsScore = (factors: RawZone['surroundings']) =>
  (Object.keys(SURROUNDING_LIMITS) as (keyof typeof SURROUNDING_LIMITS)[]).reduce(
    (sum, key) => sum + Math.min(SURROUNDING_LIMITS[key], Math.max(0, Number(factors[key]) || 0)),
    0
  );

// Minutes since local midnight in India.
function localMinutes(date: Date) {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: TIME_ZONE, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(date);
  const get = (type: string) => Number(parts.find(p => p.type === type)?.value ?? 0);
  return get('hour') * 60 + get('minute');
}

function timeZoneOffsetMinutes(date: Date) {
  let diff = localMinutes(date) - (date.getUTCHours() * 60 + date.getUTCMinutes());
  if (diff < -720) diff += 1440;
  if (diff > 840) diff -= 1440;
  return diff;
}

// Sunset (local minutes after midnight) from the standard NOAA solar equations.
export function sunsetLocalMinutes(date: Date, latitude: number, longitude: number) {
  const rad = Math.PI / 180;
  const dayOfYear = Math.floor((date.getTime() - Date.UTC(date.getUTCFullYear(), 0, 1)) / 86400000) + 1;
  const g = ((2 * Math.PI) / 365) * (dayOfYear - 1);
  const eqTime = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
  const decl =
    0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g) -
    0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
  const cosHourAngle = Math.cos(90.833 * rad) / (Math.cos(latitude * rad) * Math.cos(decl)) - Math.tan(latitude * rad) * Math.tan(decl);
  const hourAngle = Math.acos(Math.min(1, Math.max(-1, cosHourAngle))) / rad;
  const sunsetUtc = 720 - 4 * (longitude - hourAngle) - eqTime;
  return (sunsetUtc + timeZoneOffsetMinutes(date) + 1440) % 1440;
}

// Day ×1.0, sunset–21:00 ×1.15, 21:00–05:00 ×1.3
export function timeFactor(date: Date, location: LatLng) {
  const now = localMinutes(date);
  const sunset = Math.round(sunsetLocalMinutes(date, location.latitude, location.longitude));
  if (now >= 21 * 60 || now < 5 * 60) return { factor: 1.3, period: 'night' as const };
  if (now >= sunset) return { factor: 1.15, period: 'evening' as const };
  return { factor: 1.0, period: 'day' as const };
}

// Fixed bands. The backend uses percentile levels (riskScoring.js step 6b), but those need at
// least 10 zones and the sample data has only 8, so USE_MOCK mode keeps these bands.
// 0–34 Low, 35–59 Medium, 60–74 High, 75–100 Critical
export function riskLevel(score: number): RiskLevel {
  if (score >= 75) return 'Critical';
  if (score >= 60) return 'High';
  if (score >= 35) return 'Medium';
  return 'Low';
}

// Scores all zones together: the city average W is the mean W of the zones given.
export function scoreZones(raw: RawZone[], date = new Date()): RiskZone[] {
  const ws = raw.map(z => weightedCrime(z.crimeData));
  const cityAverageW = ws.length ? ws.reduce((a, b) => a + b, 0) / ws.length : 0;
  return raw.map((z, i) => {
    const crime = crimeScore(ws[i], cityAverageW);
    const surroundings = surroundingsScore(z.surroundings);
    const base = 0.7 * crime + 0.3 * surroundings;
    const time = timeFactor(date, z.center);
    const score = Math.round(Math.min(100, base * time.factor));
    return {
      id: z.id,
      name: z.name,
      center: z.center,
      radiusMeters: z.radiusMeters,
      policeStation: z.policeStation,
      weightedCrime: ws[i],
      cityAverageW: Math.round(cityAverageW),
      crimeScore: Math.round(crime),
      surroundingsScore: Math.round(surroundings),
      baseScore: Math.round(base),
      timeFactor: time.factor,
      timePeriod: time.period,
      riskScore: score,
      riskLevel: riskLevel(score),
      source: z.source,
      isSample: true,
    };
  });
}

// ---------- Route evaluation and ranking ----------

export function distanceMeters(a: LatLng, b: LatLng) {
  const rad = Math.PI / 180;
  const dLat = (b.latitude - a.latitude) * rad;
  const dLng = (b.longitude - a.longitude) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.latitude * rad) * Math.cos(b.latitude * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(h));
}

// A point every ~75 m along the route, adding points on long straight segments.
export function samplePoints(path: LatLng[], spacing = 75): LatLng[] {
  if (path.length === 0) return [];
  const points = [path[0]];
  for (let i = 1; i < path.length; i++) {
    const from = path[i - 1];
    const to = path[i];
    const length = distanceMeters(from, to);
    for (let s = 1; s <= Math.floor(length / spacing); s++) {
      const t = (s * spacing) / length;
      points.push({ latitude: from.latitude + (to.latitude - from.latitude) * t, longitude: from.longitude + (to.longitude - from.longitude) * t });
    }
    points.push(to);
  }
  return points;
}

const LEVEL_ORDER: RiskLevel[] = ['Low', 'Medium', 'High', 'Critical'];

// Zones crossed (each counted once); routeRisk = sum of zone base score × time factor.
export function evaluateRoute(path: LatLng[], zones: RiskZone[]) {
  const crossed = new Map<string, RiskZone>();
  for (const point of samplePoints(path)) {
    for (const zone of zones) {
      if (!crossed.has(zone.id) && distanceMeters(point, zone.center) <= zone.radiusMeters) crossed.set(zone.id, zone);
    }
  }
  const list = [...crossed.values()];
  return {
    routeRisk: Math.round(list.reduce((sum, z) => sum + z.baseScore * z.timeFactor, 0)),
    riskLevel: list.reduce<RiskLevel>((lvl, z) => (LEVEL_ORDER.indexOf(z.riskLevel) > LEVEL_ORDER.indexOf(lvl) ? z.riskLevel : lvl), 'Low'),
    zonesCrossed: list.map(z => ({ id: z.id, name: z.name, riskLevel: z.riskLevel, riskScore: z.riskScore, center: z.center, radiusMeters: z.radiusMeters })),
  };
}

type EvaluatedRoute = Omit<SafeRoute, 'labels' | 'explanation'>;

const normalise = (v: number, min: number, max: number) => (max > min ? (v - min) / (max - min) : 0);

// Safest = lowest risk; Fastest = lowest duration; Recommended = lowest 0.7 × norm risk + 0.3 × norm duration.
export function rankRoutes(routes: EvaluatedRoute[]): SafeRoute[] {
  if (routes.length === 0) return [];
  const risks = routes.map(r => r.routeRisk);
  const durations = routes.map(r => r.durationMin);
  const scored = routes.map(r => ({
    ...r,
    balance:
      0.7 * normalise(r.routeRisk, Math.min(...risks), Math.max(...risks)) + 0.3 * normalise(r.durationMin, Math.min(...durations), Math.max(...durations)),
  }));
  type Scored = (typeof scored)[number];
  const best = (key: 'routeRisk' | 'durationMin' | 'balance', tie: 'routeRisk' | 'durationMin') =>
    scored.reduce((a, b) => (b[key] < a[key] || (b[key] === a[key] && b[tie] < a[tie]) ? b : a));
  const safest = best('routeRisk', 'durationMin');
  const fastest = best('durationMin', 'routeRisk');
  const recommended = best('balance', 'routeRisk');

  const labelsOf = (r: Scored) =>
    ([r === safest && 'Safest', r === fastest && 'Fastest', r === recommended && 'Recommended'].filter(Boolean) as RouteLabel[]);

  return scored
    .map(r => ({ ...r, labels: labelsOf(r) }))
    .filter(r => r.labels.length > 0)
    .map(({ balance, ...r }) => ({ ...r, explanation: explainRoute(r, scored, safest, fastest) }));
}

export function explainRoute(route: EvaluatedRoute, all: EvaluatedRoute[], safest: EvaluatedRoute, fastest: EvaluatedRoute) {
  const parts: string[] = [];
  const care = route.zonesCrossed.filter(z => z.riskLevel !== 'Low');
  if (route.zonesCrossed.length === 0) parts.push('We have no safety data for this area yet.');
  else if (care.length === 0) parts.push('No areas on this route need extra care.');
  else parts.push(`Stay alert around ${care.slice(0, 3).map(z => areaName(z.name)).join(', ')}${care.length > 3 ? ` and ${care.length - 3} more area(s)` : ''}.`);
  if (all.length === 1) parts.push('This is the only route found for this trip.');
  else {
    parts.push(route.id === safest.id ? `Lowest risk of the ${all.length} routes checked (risk ${route.routeRisk}).` : `Risk ${route.routeRisk}, compared with ${safest.routeRisk} on the safest route.`);
    parts.push(route.id === fastest.id ? `Quickest option at about ${route.durationMin} min.` : `About ${route.durationMin - fastest.durationMin} min longer than the fastest route.`);
  }
  return parts.join(' ');
}

// Two points just outside a zone, either side of the start→destination line (for detours).
export function detourPoints(zone: RiskZone, origin: LatLng, destination: LatLng, clearance = 400): LatLng[] {
  const perLat = 110540;
  const perLng = 111320 * Math.cos((zone.center.latitude * Math.PI) / 180);
  const dx = (destination.longitude - origin.longitude) * perLng;
  const dy = (destination.latitude - origin.latitude) * perLat;
  const length = Math.hypot(dx, dy) || 1;
  const offset = zone.radiusMeters + clearance;
  return [1, -1].map(side => ({
    latitude: zone.center.latitude + (side * (dx / length) * offset) / perLat,
    longitude: zone.center.longitude + (side * (-dy / length) * offset) / perLng,
  }));
}

// The zone the user is standing in (the riskiest if zones overlap), or null.
export function zoneAt(point: LatLng, zones: RiskZone[]): RiskZone | null {
  return zones
    .filter(z => distanceMeters(point, z.center) <= z.radiusMeters)
    .sort((a, b) => b.riskScore - a.riskScore)[0] ?? null;
}
