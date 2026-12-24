// Turns "which zones does this route cross" into something calm and useful:
//   1. coloured segments   green (Low / no zone), yellow (Medium), red (High / Critical)
//   2. stretches with a tip e.g. "Stay on the main road · Police station 400 m ahead"
//   3. police stations within 500 m of the route
//   4. one summary line     "Mostly safe · 1 take-care stretch near Kurla (400 m)"
// Everything is rule-based and uses only our zone scores and OpenStreetMap places.
const { distanceMeters, samplePoints } = require('../utils/geo');
const { allSafeSpots } = require('./safeSpots');

const POLICE_NEAR_ROUTE_M = 500;
// A tip only mentions places close enough to matter: at most 1 km past the start of the stretch.
const TIP_AHEAD_M = 1000;
const LEVEL_ORDER = ['Low', 'Medium', 'High', 'Critical'];
const BAND_OF_LEVEL = { Low: 'safe', Medium: 'alert', High: 'care', Critical: 'care' };

// The highest-level zone containing this point, or null. Zones overlap; the higher level wins.
function zoneAtPoint(point, zones) {
  let worst = null;
  for (const z of zones) {
    if (distanceMeters(point, z.center) > z.radiusMeters) continue;
    if (!worst || LEVEL_ORDER.indexOf(z.riskLevel) > LEVEL_ORDER.indexOf(worst.riskLevel) ||
        (z.riskLevel === worst.riskLevel && z.riskScore > worst.riskScore)) worst = z;
  }
  return worst;
}

// Splits the route into segments of one colour. Neighbouring segments share a point, so the
// line has no gaps. startM/endM are metres from the start of the route.
function routeSegments(path, zones) {
  const points = samplePoints(path);
  const segments = [];
  let along = 0;
  for (let i = 1; i < points.length; i++) {
    const length = distanceMeters(points[i - 1], points[i]);
    if (length === 0) continue;
    const zone = zoneAtPoint(points[i], zones);
    const band = zone ? BAND_OF_LEVEL[zone.riskLevel] : 'safe';
    let current = segments[segments.length - 1];
    if (!current || current.band !== band) {
      current = { band, startM: along, endM: along, coordinates: [points[i - 1]], zoneMetres: new Map() };
      segments.push(current);
    }
    current.coordinates.push(points[i]);
    along += length;
    current.endM = along;
    if (zone) current.zoneMetres.set(zone, (current.zoneMetres.get(zone) || 0) + length);
  }
  return segments;
}

// Spots within `maxMetres` of the route, with how far along the route they are.
function spotsNearRoute(path, spots, maxMetres) {
  const points = samplePoints(path);
  const lats = points.map(p => p.latitude);
  const lngs = points.map(p => p.longitude);
  // A quick box check first (0.01 degrees is about 1 km), so far-away spots cost nothing.
  const box = { s: Math.min(...lats) - 0.01, n: Math.max(...lats) + 0.01, w: Math.min(...lngs) - 0.01, e: Math.max(...lngs) + 0.01 };
  const found = [];
  for (const spot of spots) {
    if (spot.latitude < box.s || spot.latitude > box.n || spot.longitude < box.w || spot.longitude > box.e) continue;
    let best = { distance: Infinity, alongM: 0 };
    let along = 0;
    points.forEach((p, i) => {
      if (i > 0) along += distanceMeters(points[i - 1], p);
      const distance = distanceMeters(p, spot);
      if (distance < best.distance) best = { distance, alongM: along };
    });
    if (best.distance <= maxMetres) found.push({ ...spot, distanceMeters: Math.round(best.distance), alongM: Math.round(best.alongM) });
  }
  return found.sort((a, b) => a.alongM - b.alongM);
}

// 387 -> "390 m", 1240 -> "1.2 km"
const formatMetres = m => (m < 1000 ? `${Math.max(10, Math.round(m / 10) * 10)} m` : `${(m / 1000).toFixed(1)} km`);

// "Kurla Police Station" -> "Kurla": the zone is an area, and "take care near ... Police Station"
// would sound as if the station itself were the problem.
const areaName = zone => zone.name.replace(/\s+Police Station$/i, '').replace(/\.$/, '');

// One helpful tip. A place is mentioned only if it really is ahead, inside or just after the stretch.
function stretchTip(segment, police, openLate) {
  const ahead = list => list.find(s => s.alongM >= segment.startM && s.alongM <= Math.min(segment.endM + POLICE_NEAR_ROUTE_M, segment.startM + TIP_AHEAD_M));
  const station = ahead(police);
  if (station) return `Stay on the main road · ${station.label} ${formatMetres(station.alongM - segment.startM)} ahead`;
  const place = ahead(openLate);
  if (place) return `Stay on the main road · ${place.name} is usually open late on the way`;
  return 'Stay on the main road · Share your live location with someone you trust';
}

function summaryText(segments, stretches) {
  const total = segments.length ? segments[segments.length - 1].endM : 0;
  const metres = band => segments.filter(s => s.band === band).reduce((sum, s) => sum + s.endM - s.startM, 0);
  // "Mostly safe" is said only when at least 60% of the route really is green.
  const opening = metres('safe') >= 0.6 * total ? 'Mostly safe'
    : metres('care') >= 0.5 * total ? 'Take care on much of this route'
    : 'Stay alert on parts of this route';

  // Outside our zones we know nothing, so we must not call the route safe.
  if (!segments.some(s => s.zoneMetres.size)) return 'No safety data for this area yet · stay aware';

  const care = stretches.filter(s => s.band === 'care');
  const list = care.length ? care : stretches;
  if (!list.length) return `${opening} · no take-care stretches`;
  const longest = list.reduce((a, b) => (b.lengthM > a.lengthM ? b : a));
  const kind = care.length ? 'take-care' : 'stay-alert';
  const where = `near ${longest.areaName} (${formatMetres(longest.lengthM)})`;
  return list.length === 1 ? `${opening} · 1 ${kind} stretch ${where}` : `${opening} · ${list.length} ${kind} stretches, longest ${where}`;
}

function routeInsights(path, zones, spots = allSafeSpots) {
  const segments = routeSegments(path, zones);
  const police = spotsNearRoute(path, spots.filter(s => s.type === 'police'), POLICE_NEAR_ROUTE_M);
  const openLate = spotsNearRoute(path, spots.filter(s => s.type === 'open_late'), 150);

  const stretches = segments.filter(s => s.band !== 'safe').map(s => {
    // Named after the zone that covers most of the stretch.
    const [zone] = [...s.zoneMetres.entries()].reduce((a, b) => (b[1] > a[1] ? b : a));
    return {
      band: s.band,
      zoneIds: [...s.zoneMetres.keys()].map(z => z.id),
      areaName: areaName(zone),
      startM: Math.round(s.startM),
      endM: Math.round(s.endM),
      lengthM: Math.round(s.endM - s.startM),
      tip: stretchTip(s, police, openLate),
    };
  });

  return {
    segments: segments.map(s => ({ band: s.band, coordinates: s.coordinates })),
    stretches,
    policeNearby: police,
    summary: summaryText(segments, stretches),
  };
}

module.exports = { routeInsights, routeSegments, spotsNearRoute, areaName };
