// Safe Spots: police stations and hospitals in Mumbai, from OpenStreetMap. Used for "police near
// the route". The list is built by scripts/buildSafeSpots.js; the app has the same list for the map.
const { spots } = require('../data/safe_spots.json');

module.exports = { allSafeSpots: spots };
