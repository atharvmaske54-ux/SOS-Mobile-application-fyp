// Small, pure helper functions for in-app turn-by-turn navigation.
// No React and no network here, so each one is easy to explain and to test.
import { LatLng, NavStep } from '../types';

const EARTH_RADIUS_M = 6371000;
const toRad = (deg: number) => (deg * Math.PI) / 180;

// Haversine formula: straight-line distance in metres between two GPS points.
export function haversineMeters(a: LatLng, b: LatLng): number {
  const dLat = toRad(b.latitude - a.latitude);
  const dLng = toRad(b.longitude - a.longitude);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.latitude)) * Math.cos(toRad(b.latitude)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.sqrt(h));
}

// Distance from the start of the route to each of its points (in metres).
// Worked out once per route so the per-GPS-update work stays small.
export function cumulativeDistances(path: LatLng[]): number[] {
  const out = [0];
  for (let i = 1; i < path.length; i++) out.push(out[i - 1] + haversineMeters(path[i - 1], path[i]));
  return out;
}

export type RouteProgress = {
  offRouteM: number; // how far the point is from the route line
  alongM: number;    // how far along the route the closest spot is
};

// Finds the spot on the route line closest to `point`.
// Over a few hundred metres the Earth is flat enough to treat latitude/longitude as x/y
// (scaled to metres), which keeps the maths to a simple "closest point on a segment".
export function routeProgress(point: LatLng, path: LatLng[], cumulative: number[]): RouteProgress {
  const mPerLat = 110540;
  const mPerLng = 111320 * Math.cos(toRad(point.latitude));
  let best: RouteProgress = { offRouteM: Infinity, alongM: 0 };
  for (let i = 0; i < path.length - 1; i++) {
    // Segment A→B and the point P, in metres relative to A.
    const bx = (path[i + 1].longitude - path[i].longitude) * mPerLng;
    const by = (path[i + 1].latitude - path[i].latitude) * mPerLat;
    const px = (point.longitude - path[i].longitude) * mPerLng;
    const py = (point.latitude - path[i].latitude) * mPerLat;
    const lengthSq = bx * bx + by * by;
    // t = how far along A→B the closest spot is (0 = at A, 1 = at B).
    const t = lengthSq === 0 ? 0 : Math.max(0, Math.min(1, (px * bx + py * by) / lengthSq));
    const distance = Math.hypot(px - t * bx, py - t * by);
    if (distance < best.offRouteM) {
      best = { offRouteM: distance, alongM: cumulative[i] + t * (cumulative[i + 1] - cumulative[i]) };
    }
  }
  return best;
}

// Shortest distance (in metres) from a point to the route line.
export function distanceToRoute(point: LatLng, path: LatLng[]): number {
  return routeProgress(point, path, cumulativeDistances(path)).offRouteM;
}

// Turns an OSRM step into a short spoken/written instruction, e.g. "Turn left onto MG Road".
export function stepText(step: NavStep): string {
  const onto = step.name ? ` onto ${step.name}` : '';
  const dir = step.modifier; // left, right, slight left, sharp right, straight, uturn
  switch (step.type) {
    case 'depart':
      return `Head ${dir || 'out'}${step.name ? ` on ${step.name}` : ''}`;
    case 'arrive':
      return 'Arrive at your destination'; // "You have arrived" is shown only within 30 m
    case 'roundabout':
    case 'rotary':
    case 'exit roundabout':
    case 'exit rotary':
      return step.exit ? `At the roundabout, take exit ${step.exit}${onto}` : `Go through the roundabout${onto}`;
    case 'fork':
      return `Keep ${dir.replace('slight ', '') || 'straight'} at the fork${onto}`;
    case 'merge':
      return `Merge${dir ? ` ${dir}` : ''}${onto}`;
    case 'end of road':
      return `At the end of the road, turn ${dir}${onto}`;
    default:
      // turn, continue, new name, on ramp, off ramp, notification …
      if (dir === 'uturn') return `Make a U-turn${onto}`;
      if (!dir || dir === 'straight') return `Continue straight${onto}`;
      return `${dir.startsWith('slight') || dir.startsWith('sharp') ? 'Take a' : 'Turn'} ${dir}${onto}`;
  }
}

// "450 m" below 1 km, otherwise "1.2 km".
export function formatDistance(meters: number): string {
  if (meters < 1000) return `${Math.max(0, Math.round(meters / 10) * 10)} m`;
  return `${(meters / 1000).toFixed(1)} km`;
}

// "8 min" or "1 h 05 min".
export function formatDuration(minutes: number): string {
  const m = Math.max(1, Math.round(minutes));
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min`;
}

// Clock time after `minutes` from now, e.g. "9:42 PM".
export function formatEta(minutes: number, now = new Date()): string {
  const eta = new Date(now.getTime() + minutes * 60000);
  return eta.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}
