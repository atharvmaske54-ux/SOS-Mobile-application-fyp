// Safe Spots: police stations, hospitals and places open late, from OpenStreetMap.
// The list is a small file built by scripts/buildSafeSpots.js, so no outside service is called.
const { spots } = require('../data/safe_spots.json');
const { distanceMeters } = require('../utils/geo');

// At most this many of each type are sent, so the map stays smooth on small phones.
const MAX_PER_TYPE = { police: 15, hospital: 20, open_late: 20 };

// The nearest spots of each type within `radius` metres, nearest first.
function nearbySafeSpots(point, radius) {
  const near = spots
    .map(s => ({ ...s, distanceMeters: Math.round(distanceMeters(point, s)) }))
    .filter(s => s.distanceMeters <= radius)
    .sort((a, b) => a.distanceMeters - b.distanceMeters);
  const count = {};
  return near.filter(s => (count[s.type] = (count[s.type] || 0) + 1) <= MAX_PER_TYPE[s.type]);
}

module.exports = { nearbySafeSpots, allSafeSpots: spots };
