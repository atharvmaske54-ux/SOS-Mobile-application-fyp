// Builds src/data/safe_spots.json (the Safe Spots on the map) from our OpenStreetMap files in
// data/osm. Run again after refreshing the OSM files:  node scripts/buildSafeSpots.js
// Nothing is invented: every spot is an OSM object, and places without a name are left out.
const fs = require('fs');
const path = require('path');

const OSM = path.join(__dirname, '..', '..', 'data', 'osm');
const OUT = path.join(__dirname, '..', 'src', 'data', 'safe_spots.json');
const readGeo = name => JSON.parse(fs.readFileSync(path.join(OSM, `${name}.geojson`), 'utf8'));

// Traffic posts and offices are left out: they are not places to walk into for help.
const POLICE_LABEL = { station: 'Police station', thane_police: 'Police station', chowki: 'Police chowki' };

// Late/24-7 places where there are staff and other people. Left out on purpose: ATMs, banks,
// bars and pubs, and small shops such as clothes or hardware.
const OPEN_LATE_LABEL = {
  restaurant: 'Restaurant', cafe: 'Cafe', coffee: 'Cafe', fast_food: 'Fast food', 'fast_food;cafe': 'Fast food',
  bakery: 'Bakery', ice_cream: 'Ice cream shop', pharmacy: 'Pharmacy', chemist: 'Pharmacy',
  supermarket: 'Supermarket', convenience: 'Convenience store', grocery: 'Grocery store',
  department_store: 'Department store', mall: 'Mall', fuel: 'Petrol pump',
};

const spot = (f, type, label, extra = {}) => {
  const [longitude, latitude] = f.geometry.coordinates;
  return { id: f.properties.osm_id, type, label, name: f.properties.name, latitude, longitude, ...extra };
};
const named = f => String(f.properties.name || '').trim() !== '';

const police = readGeo('police_stations').features
  .filter(f => named(f) && POLICE_LABEL[f.properties.category])
  .map(f => spot(f, 'police', POLICE_LABEL[f.properties.category]));
const hospitals = readGeo('hospitals').features.filter(named).map(f => spot(f, 'hospital', 'Hospital'));
const openLate = readGeo('late_open_places').features
  .filter(f => named(f) && OPEN_LATE_LABEL[f.properties.kind])
  .map(f => spot(f, 'open_late', OPEN_LATE_LABEL[f.properties.kind], { hours: f.properties.opening_hours }));

const spots = [...police, ...hospitals, ...openLate];
const osmDate = readGeo('police_stations').metadata.osm_data_as_of;
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, `{"source":"OpenStreetMap","osmDate":"${osmDate}","spots":[\n${spots.map(s => JSON.stringify(s)).join(',\n')}\n]}\n`);
console.log(`Saved ${spots.length} safe spots: ${police.length} police, ${hospitals.length} hospitals, ${openLate.length} open late.`);
