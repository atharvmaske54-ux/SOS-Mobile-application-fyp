// GuardianX smart navigation: real routes from OSRM, scored against risk zones, then labelled
// Safest / Fastest / Recommended by fixed rules. Nothing here is AI: the ranking is pure maths,
// and an AI explanation (Phase 6) may only describe the result, never change it.
// mobile-app/src/logic/riskEngine.ts mirrors this file for USE_MOCK mode; keep them in sync.

// OSRM servers run by FOSSGIS: unlike the main OSRM demo server they have real walking routes.
const OSRM_URL = {
  walking: 'https://routing.openstreetmap.de/routed-foot/route/v1/driving',
  driving: 'https://routing.openstreetmap.de/routed-car/route/v1/driving',
};
const SAMPLE_SPACING_METERS = 75;
const MAX_ROUTES = 3;
// A detour point is placed this far outside the edge of the zone being avoided.
const DETOUR_CLEARANCE_METERS = 400;
// Detours more than twice as long as the quickest route are not useful, so they are dropped.
const MAX_DETOUR_RATIO = 2;

// Great-circle distance in metres (haversine formula).
function distanceMeters(a, b) {
  const R = 6371000;
  const rad = Math.PI / 180;
  const dLat = (b.latitude - a.latitude) * rad;
  const dLng = (b.longitude - a.longitude) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.latitude * rad) * Math.cos(b.latitude * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

// A point every ~75 m along the route line. Route points can be far apart on straight roads,
// so extra points are added in between; otherwise a small zone could be "jumped over".
function samplePoints(path, spacing = SAMPLE_SPACING_METERS) {
  if (path.length === 0) return [];
  const points = [path[0]];
  for (let i = 1; i < path.length; i++) {
    const from = path[i - 1];
    const to = path[i];
    const steps = Math.floor(distanceMeters(from, to) / spacing);
    for (let s = 1; s <= steps; s++) {
      const t = (s * spacing) / distanceMeters(from, to);
      points.push({ latitude: from.latitude + (to.latitude - from.latitude) * t, longitude: from.longitude + (to.longitude - from.longitude) * t });
    }
    points.push(to);
  }
  return points;
}

// Zones the route passes through. A zone is counted once even if many sample points fall inside it.
// routeRisk = sum of (zone base score × time factor) for every zone crossed.
function evaluateRoute(path, zones) {
  const crossed = new Map();
  for (const point of samplePoints(path)) {
    for (const zone of zones) {
      if (!crossed.has(zone.id) && distanceMeters(point, zone.center) <= zone.radiusMeters) crossed.set(zone.id, zone);
    }
  }
  const zonesCrossed = [...crossed.values()];
  const routeRisk = zonesCrossed.reduce((sum, z) => sum + z.baseScore * z.timeFactor, 0);
  const order = ['Low', 'Medium', 'High', 'Critical'];
  const worst = zonesCrossed.reduce((lvl, z) => (order.indexOf(z.riskLevel) > order.indexOf(lvl) ? z.riskLevel : lvl), 'Low');
  return {
    routeRisk: Math.round(routeRisk),
    riskLevel: zonesCrossed.length ? worst : 'Low',
    zonesCrossed: zonesCrossed.map(z => ({ id: z.id, name: z.name, riskLevel: z.riskLevel, riskScore: z.riskScore })),
  };
}

// Min–max normalisation to 0..1 so risk and duration can be added together fairly.
const normalise = (value, min, max) => (max > min ? (value - min) / (max - min) : 0);

// Safest = lowest risk; Fastest = lowest duration;
// Recommended = lowest 0.7 × normalised risk + 0.3 × normalised duration.
// One route can win more than one label (e.g. when it is both the safest and the fastest).
function rankRoutes(routes) {
  if (routes.length === 0) return [];
  const risks = routes.map(r => r.routeRisk);
  const durations = routes.map(r => r.durationMin);
  const scored = routes.map(r => ({
    ...r,
    balanceScore:
      0.7 * normalise(r.routeRisk, Math.min(...risks), Math.max(...risks)) +
      0.3 * normalise(r.durationMin, Math.min(...durations), Math.max(...durations)),
  }));

  // Ties are broken by the other measure, so the result is always the same for the same input.
  const best = (key, tie) => scored.reduce((a, b) => (b[key] < a[key] || (b[key] === a[key] && b[tie] < a[tie]) ? b : a));
  const safest = best('routeRisk', 'durationMin');
  const fastest = best('durationMin', 'routeRisk');
  const recommended = best('balanceScore', 'routeRisk');

  return scored
    .map(r => ({
      ...r,
      labels: [r === safest && 'Safest', r === fastest && 'Fastest', r === recommended && 'Recommended'].filter(Boolean),
    }))
    // A route that wins no label is not shown: the app only offers labelled choices.
    .filter(r => r.labels.length > 0)
    .map(r => ({ ...r, explanation: explainRoute(r, scored, safest, fastest) }));
}

// Plain-language reason built only from the numbers above. Shown when the AI explanation is
// unavailable, and given to the AI as the facts it must stick to.
function explainRoute(route, all, safest, fastest) {
  const parts = [];
  if (route.zonesCrossed.length === 0) parts.push('Passes through no known risk zones.');
  else parts.push(`Passes through ${route.zonesCrossed.length} risk zone(s): ${route.zonesCrossed.map(z => `${z.name} (${z.riskLevel})`).join(', ')}.`);

  if (all.length === 1) parts.push('This is the only route found for this trip.');
  else {
    // Compare by id: `route` is a copy with labels added, so `===` would never match.
    if (route.id === safest.id) parts.push(`Lowest risk of the ${all.length} routes checked (risk ${route.routeRisk}).`);
    else parts.push(`Risk ${route.routeRisk}, compared with ${safest.routeRisk} on the safest route.`);
    const extra = route.durationMin - fastest.durationMin;
    if (route.id === fastest.id) parts.push(`Quickest option at about ${route.durationMin} min.`);
    else parts.push(`About ${extra} min longer than the fastest route.`);
  }
  return parts.join(' ');
}

// Asks OSRM for real road routes through the given stops. Throws if OSRM cannot be reached;
// we never draw made-up straight-line routes, because a fake route is dangerous in a safety app.
async function fetchOsrmRoutes(stops, mode, alternatives) {
  const base = OSRM_URL[mode] || OSRM_URL.walking;
  const coords = stops.map(p => `${p.longitude},${p.latitude}`).join(';');
  // steps=true also returns the turn-by-turn instructions used by in-app navigation.
  const url = `${base}/${coords}?alternatives=${alternatives ? MAX_ROUTES : 'false'}&overview=full&geometries=geojson&steps=true`;
  const res = await fetch(url, { headers: { 'User-Agent': 'GuardianX-student-project/1.0' }, signal: AbortSignal.timeout(12000) });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data || data.code !== 'Ok') {
    const error = new Error(data?.code === 'NoRoute' ? 'No route found between these places.' : 'The routing service is not available right now.');
    error.status = data?.code === 'NoRoute' ? 404 : 502;
    throw error;
  }
  return data.routes.map(r => ({
    coordinates: r.geometry.coordinates.map(([longitude, latitude]) => ({ latitude, longitude })),
    distanceKm: Math.round(r.distance / 10) / 100,
    durationMin: Math.max(1, Math.round(r.duration / 60)),
    steps: osrmSteps(r.legs || []),
  }));
}

// Turns OSRM's legs into one flat list of navigation steps. A detour route has two legs
// (start → detour point → destination); the "arrive" and "depart" at the detour point are
// dropped, because the user does not stop there.
function osrmSteps(legs) {
  const steps = [];
  legs.forEach((leg, legIndex) => {
    for (const s of leg.steps || []) {
      const type = s.maneuver?.type;
      if (type === 'arrive' && legIndex < legs.length - 1) continue;
      if (type === 'depart' && legIndex > 0) continue;
      const [longitude, latitude] = s.maneuver.location;
      steps.push({
        type,                                   // e.g. depart, turn, roundabout, arrive
        modifier: s.maneuver.modifier || '',    // e.g. left, slight right, straight
        name: s.name || '',                     // street name ('' if the road has no name)
        exit: s.maneuver.exit,                  // roundabout exit number, if any
        distanceM: Math.round(s.distance),      // length of this step, in metres
        location: { latitude, longitude },      // where the manoeuvre happens
      });
    }
  });
  return steps;
}

// Two points beside a zone, on either side of the straight start→destination line,
// just outside the zone's edge. Routing through one of them makes OSRM go around the zone.
function detourPoints(zone, origin, destination) {
  const metersPerDegLat = 110540;
  const metersPerDegLng = 111320 * Math.cos((zone.center.latitude * Math.PI) / 180);
  const dx = (destination.longitude - origin.longitude) * metersPerDegLng;
  const dy = (destination.latitude - origin.latitude) * metersPerDegLat;
  const length = Math.hypot(dx, dy) || 1;
  const offset = zone.radiusMeters + DETOUR_CLEARANCE_METERS;
  // (-dy, dx) is perpendicular to the travel direction.
  return [1, -1].map(side => ({
    latitude: zone.center.latitude + (side * (dx / length) * offset) / metersPerDegLat,
    longitude: zone.center.longitude + (side * (-dy / length) * offset) / metersPerDegLng,
  }));
}

// Two routes are the same choice if their length and time differ by less than 2%.
const isDuplicate = (a, b) =>
  Math.abs(a.distanceKm - b.distanceKm) / Math.max(a.distanceKm, 0.01) < 0.02 &&
  Math.abs(a.durationMin - b.durationMin) / Math.max(a.durationMin, 1) < 0.02;

async function calculateSafeRoutes(origin, destination, mode, scoredZones) {
  const evaluate = r => ({ ...r, ...evaluateRoute(r.coordinates, scoredZones) });
  let routes = (await fetchOsrmRoutes([origin, destination], mode, true)).map(evaluate);

  // OSRM often finds only one route. If that route crosses risk zones, look for real
  // alternatives that go around the riskiest zone on it (one OSRM request per side).
  // A zone that contains the start or the destination cannot be avoided, so it is skipped.
  const avoidable = routes[0].zonesCrossed
    .map(c => scoredZones.find(z => z.id === c.id))
    .filter(z => distanceMeters(origin, z.center) > z.radiusMeters && distanceMeters(destination, z.center) > z.radiusMeters);
  const zone = avoidable.sort((a, b) => b.riskScore - a.riskScore)[0];
  if (routes.length < MAX_ROUTES && zone) {
    for (const via of detourPoints(zone, origin, destination)) {
      if (routes.length >= MAX_ROUTES) break;
      try {
        const [detour] = await fetchOsrmRoutes([origin, via, destination], mode, false);
        if (detour && !routes.some(r => isDuplicate(r, detour))) routes.push(evaluate({ ...detour, via }));
      } catch {
        // No road around that side of the zone: keep the routes we already have.
      }
    }
  }

  const quickest = Math.min(...routes.map(r => r.durationMin));
  routes = routes.filter(r => r.durationMin <= quickest * MAX_DETOUR_RATIO).map((r, i) => ({ ...r, id: `route-${i + 1}` }));
  return rankRoutes(routes).map(({ balanceScore, ...route }) => ({ ...route, balanceScore: Math.round(balanceScore * 100) / 100 }));
}

module.exports = { distanceMeters, samplePoints, evaluateRoute, rankRoutes, explainRoute, detourPoints, calculateSafeRoutes };
