// GuardianX - Step 6: check the safe-route logic on five real Mumbai trips at 21:00.
//
//   node scripts/testRoutes.js             (walking, 21:00 today, India time)
//   node scripts/testRoutes.js driving
//
// It runs exactly what POST /api/v1/map/safe-route runs (getScoredZones + calculateSafeRoutes),
// but with the clock fixed at 21:00 so the night time factor (x1.3) is used. It only READS
// the database. Routes come from the free OSRM servers, so it needs internet.

const { connectDB } = require('../src/config/db');
const { getScoredZones } = require('../src/services/zoneService');
const { calculateSafeRoutes } = require('../src/services/safeRouting');

// Coordinates from OpenStreetMap (data/osm/railway_stations.geojson) or Nominatim, with their OSM ids.
const PLACES = {
  wadala: { name: 'Wadala', latitude: 19.026919, longitude: 72.875934, from: 'Nominatim n700688007 (area centre)' },
  atharva: { name: 'Atharva College of Engineering, Malad', latitude: 19.197725, longitude: 72.827058, from: 'Nominatim n1416530124' },
  dadar: { name: 'Dadar station', latitude: 19.019227, longitude: 72.842848, from: 'OSM n2630075004' },
  bandra: { name: 'Bandra station', latitude: 19.054979, longitude: 72.84022, from: 'OSM n2630075000' },
  andheri: { name: 'Andheri station', latitude: 19.119698, longitude: 72.84642, from: 'OSM n5696928866' },
  powai: { name: 'Powai', latitude: 19.11872, longitude: 72.907348, from: 'Nominatim n4759418251 (area centre)' },
  cst: { name: 'CST (Mumbai CSMT)', latitude: 18.940493, longitude: 72.835786, from: 'OSM n12176277888' },
  colaba: { name: 'Colaba', latitude: 18.915091, longitude: 72.825969, from: 'Nominatim n1640184983 (area centre)' },
  kurla: { name: 'Kurla station', latitude: 19.06528, longitude: 72.87938, from: 'OSM n2663447640' },
  ghatkopar: { name: 'Ghatkopar station', latitude: 19.085693, longitude: 72.908367, from: 'OSM n4264539430' },
};

const TRIPS = [
  ['wadala', 'atharva'],
  ['dadar', 'bandra'],
  ['andheri', 'powai'],
  ['cst', 'colaba'],
  ['kurla', 'ghatkopar'],
];

// 21:00 today in India time (the server may run in UTC, so we build the time with +05:30).
function ninePmIndia() {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date()); // YYYY-MM-DD
  return new Date(`${today}T21:00:00+05:30`);
}

async function main() {
  const mode = process.argv[2] === 'driving' ? 'driving' : 'walking';
  const at = ninePmIndia();
  await connectDB();
  const zones = await getScoredZones(at);
  console.log(`${zones.length} zones scored for ${at.toISOString()} (21:00 India time), time factor ${zones[0]?.timeFactor}, mode ${mode}\n`);

  for (const [fromKey, toKey] of TRIPS) {
    const from = PLACES[fromKey];
    const to = PLACES[toKey];
    console.log(`=== ${from.name} -> ${to.name}`);
    try {
      const routes = await calculateSafeRoutes(from, to, mode, zones);
      for (const r of routes) {
        console.log(`  [${r.labels.join(' / ')}] ${r.distanceKm} km, ${r.durationMin} min | route risk ${r.routeRisk} | worst level ${r.riskLevel} | ${r.zonesCrossed.length} zones`);
        console.log(`    zones: ${r.zonesCrossed.map(z => `${z.name.replace(' Police Station', ' PS')} (${z.riskScore} ${z.riskLevel})`).join(', ') || 'none'}`);
      }
    } catch (err) {
      console.log(`  could not route: ${err.message}`);
    }
    console.log('');
    await new Promise(r => setTimeout(r, 1500)); // be polite to the free OSRM server
  }
  process.exit(0);
}

main().catch(err => {
  console.error(err.message);
  process.exit(1);
});
