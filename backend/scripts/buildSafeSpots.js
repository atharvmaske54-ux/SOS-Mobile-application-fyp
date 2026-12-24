// Builds src/data/safe_spots.json (the Safe Spots on the map) from our OpenStreetMap files in
// data/osm. Run again after refreshing the OSM files:  node scripts/buildSafeSpots.js
// Nothing is invented: every spot is an OSM object, and places without a name are left out.
const fs = require('fs');
const path = require('path');

const OSM = path.join(__dirname, '..', '..', 'data', 'osm');
// The server uses the list for routes, the app shows it on the map.
const OUTS = [
  path.join(__dirname, '..', 'src', 'data', 'safe_spots.json'),
  path.join(__dirname, '..', '..', 'mobile', 'src', 'data', 'safe_spots.json'),
];
const readGeo = name => JSON.parse(fs.readFileSync(path.join(OSM, `${name}.geojson`), 'utf8'));

// Traffic posts and offices are left out: they are not places to walk into for help.
const POLICE_LABEL = { station: 'Police station', thane_police: 'Police station', chowki: 'Police chowki' };

const spot = (f, type, label) => {
  const [longitude, latitude] = f.geometry.coordinates;
  return { id: f.properties.osm_id, type, label, name: f.properties.name, latitude, longitude };
};
const named = f => String(f.properties.name || '').trim() !== '';

const police = readGeo('police_stations').features
  .filter(f => named(f) && POLICE_LABEL[f.properties.category])
  .map(f => spot(f, 'police', POLICE_LABEL[f.properties.category]));
const hospitals = readGeo('hospitals').features.filter(named).map(f => spot(f, 'hospital', 'Hospital'));

const spots = [...police, ...hospitals];
const osmDate = readGeo('police_stations').metadata.osm_data_as_of;
const text = `{"source":"OpenStreetMap","osmDate":"${osmDate}","spots":[\n${spots.map(s => JSON.stringify(s)).join(',\n')}\n]}\n`;
for (const out of OUTS) {
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, text);
}
console.log(`Saved ${spots.length} safe spots: ${police.length} police, ${hospitals.length} hospitals.`);
