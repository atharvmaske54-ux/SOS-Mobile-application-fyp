import { LatLng, SafeSpot } from '../types';

// What the map shows right now: its centre, and its height/width in degrees.
export type MapRegion = LatLng & { latitudeDelta: number; longitudeDelta: number };

const SHOW_ALL_WIDTH = 0.015; // about 1.5 km across: close enough to show every hospital
const SMALL_PINS_WIDTH = 0.1; // about 10 km across: use smaller pins

export const smallPinsAt = (region: MapRegion) => region.longitudeDelta > SMALL_PINS_WIDTH;

// Mumbai has over 1000 hospitals. Drawing them all at once makes the map slow and unreadable, so:
//   1. only spots in (or just outside) the visible part of the map are used
//   2. every police station there is shown
//   3. hospitals are thinned: the map is divided into squares, one hospital per square.
//      Zooming in makes the squares smaller, so more hospitals appear, until all are shown.
// Square sizes double (powers of two) and start at fixed places, so pins stay put while moving.
export function visibleSpots(spots: SafeSpot[], region: MapRegion): SafeSpot[] {
  const inView = spots.filter(
    s =>
      Math.abs(s.latitude - region.latitude) <= region.latitudeDelta * 0.6 &&
      Math.abs(s.longitude - region.longitude) <= region.longitudeDelta * 0.6,
  );
  if (region.longitudeDelta <= SHOW_ALL_WIDTH) return inView;

  const square = 2 ** Math.ceil(Math.log2(region.longitudeDelta / 8));
  const used = new Set<string>();
  return inView.filter(s => {
    if (s.type === 'police') return true;
    const key = `${Math.floor(s.latitude / square)},${Math.floor(s.longitude / square)}`;
    if (used.has(key)) return false;
    used.add(key);
    return true;
  });
}
