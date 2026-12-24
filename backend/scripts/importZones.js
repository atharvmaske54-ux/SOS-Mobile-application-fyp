// GuardianX - Step 4: score every Mumbai risk zone from real, free data and (optionally) save to MongoDB.
//
//   node scripts/importZones.js            -> calculates, prints the table, writes data/crime/zones_scored.json
//   node scripts/importZones.js --write    -> also REPLACES the riskzones collection in MongoDB
//
// Inputs (all made in Steps 1-3, every number traceable to a file and page):
//   data/crime/region_crime.csv            Praja Foundation, region-wise crime 2022 (+ police stations per region)
//   data/crime/railway_station_crime.csv   Praja Foundation, Table 42, station-wise railway crime
//   data/crime/city_baseline.csv           Mumbai Police monthly reports (city trend)
//   data/crime/mumbai_zones.csv            zone list (Step 2)
//   data/crime/news_hotspots.csv           optional news adjustment (you fill it; every row needs a news_url)
//   data/osm/*.geojson                     OpenStreetMap surroundings (Step 3)
//
// The formulas themselves live in src/services/riskScoring.js so they can be unit-tested.

const fs = require('fs');
const path = require('path');
const R = require('../src/services/riskScoring');
const { printLevelCounts } = require('./levelCounts');

const DATA = path.join(__dirname, '..', '..', 'data');
const CRIME = path.join(DATA, 'crime');
const OSM = path.join(DATA, 'osm');

// ---------- small helpers ---------------------------------------------------------------

// Reads a CSV file into objects. Handles quoted fields that contain commas.
function readCsv(file) {
  const text = fs.readFileSync(file, 'utf8').replace(/^﻿/, '');
  const rows = [];
  let row = [], field = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { row.push(field); field = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field); field = '';
      if (row.some(c => c !== '')) rows.push(row);
      row = [];
    } else field += ch;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  const [header, ...data] = rows;
  return data.map(r => Object.fromEntries(header.map((h, i) => [h, r[i] ?? ''])));
}

const readGeo = name => JSON.parse(fs.readFileSync(path.join(OSM, `${name}.geojson`), 'utf8'));

function fail(message) {
  console.error(`STOPPED: ${message}`);
  process.exit(1);
}

// Flat-earth distance in metres (accurate enough inside a city).
function toXY(lat, lng, lat0, lng0) {
  return [(lng - lng0) * 111320 * Math.cos((lat0 * Math.PI) / 180), (lat - lat0) * 110540];
}
const metres = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

// Is point [x, y] inside polygon ring [[x, y], ...]?  (ray-casting test)
function inRing(p, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

// ---------- (b) city trend factor T -----------------------------------------------------
// Same crime groups everywhere so years compare like with like:
//   women = Rape + Molestation, street = Robbery + Chain Snatching + Snatching + Thefts,
//   other = Total IPC - women - street
function cityTrend() {
  const rows = readCsv(path.join(CRIME, 'city_baseline.csv'));
  const get = (month, head) => {
    const r = rows.find(x => x.report_month === month && x.table === 'IPC crime' && x.crime_head === head && x.period === 'year_to_date');
    return r && r.registered !== '' ? Number(r.registered) : 0;
  };
  const w = month => {
    // From 2026 the report lists "Sexual Offences (Sec 69 BNS)" separately; in 2025 these were inside Rape,
    // so we add it back to crimes against women to compare like with like.
    const women = get(month, 'Rape') + get(month, 'Sexual Offences (Sec 69 BNS -only Mej') + get(month, 'Molestation');
    const street = get(month, 'Robbery') + get(month, 'Robbery Chain Snatching') + get(month, 'Snatching') + get(month, 'Thefts');
    const total = get(month, 'Total IPC');
    if (!total) fail(`city_baseline.csv has no Total IPC for ${month}`);
    return { women, street, other: total - women - street, W: R.weightedCrime({ womenCrimes: women, theftRobbery: street, otherCrimes: total - women - street }) };
  };
  // Jan-Oct 2026 (Oct-2026 report) vs Jan-Oct 2025 (Oct-2025 report's own year-to-date column).
  const current = w('2026-10');
  const previous = w('2025-10');
  return { current, previous, raw: current.W / previous.W, T: R.trendFactor(current.W, previous.W) };
}

// ---------- (a)+(c) crime per region and per railway station ----------------------------
function regionScores(T) {
  const rows = readCsv(path.join(CRIME, 'region_crime.csv')).filter(r => r.year === '2022');
  const regions = [...new Set(rows.map(r => r.region))].map(region => {
    const c = head => {
      const r = rows.find(x => x.region === region && x.crime_head === head);
      if (!r) fail(`region_crime.csv: no ${head} for ${region} 2022`);
      return Number(r.cases);
    };
    const women = c('Rape') + c('Molestation');
    const street = c('Robbery/Dacoity') + c('Chain Snatching') + c('Thefts');
    const total = c('Total reported crime (all heads)');
    const stations = Number(rows.find(x => x.region === region).police_stations_in_region);
    return { region, women, street, other: total - women - street, stations,
             w: R.weightedCrime({ womenCrimes: women, theftRobbery: street, otherCrimes: total - women - street }) };
  });
  const scores = R.regionCrimeScores(regions, T);
  return regions.map(r => ({ ...r, ...scores[r.region] }));
}

function railwayScores(T) {
  const rows = readCsv(path.join(CRIME, 'railway_station_crime.csv'));
  const years = [...new Set(rows.map(r => Number(r.year)))].sort().slice(-2); // latest two years
  const stations = [...new Set(rows.map(r => r.station_name))].map(station => {
    const perYear = years.map(year => {
      const c = head => Number(rows.find(x => x.station_name === station && Number(x.year) === year && x.crime_head === head).cases);
      return R.weightedCrime({
        womenCrimes: c('Rape') + c('Molestation'),
        theftRobbery: c('Dacoity/Robbery') + c('All Thefts'),
        otherCrimes: c('Murder') + c('Other IPC'),
      });
    });
    return { station, years, perYear, w: perYear.reduce((a, b) => a + b, 0) / perYear.length };
  });
  const scores = R.railwayCrimeScores(stations, T);
  return stations.map(s => ({ ...s, ...scores[s.station] }));
}

// ---------- (d) surroundings inside each zone -------------------------------------------
function loadSurroundings() {
  const roads = readGeo('lit_roads').features.map(f => ({
    lit: f.properties.lit,
    main: ['motorway', 'trunk', 'primary', 'secondary', 'motorway_link', 'trunk_link', 'primary_link', 'secondary_link'].includes(f.properties.highway),
    coords: f.geometry.coordinates,
  }));
  // Rule (d): count police STATIONS only (not chowkis, traffic posts, offices or Thane police).
  const police = readGeo('police_stations').features
    .filter(f => f.properties.category === 'station')
    .map(f => f.geometry.coordinates);
  const industrial = readGeo('industrial_areas').features.map(f => f.geometry.coordinates[0]);
  const lateOpen = readGeo('late_open_places').features.map(f => f.geometry.coordinates);
  const osmDate = readGeo('lit_roads').metadata.osm_data_as_of;
  return { roads, police, industrial, lateOpen, osmDate };
}

function measureZone(zone, s) {
  const lat0 = zone.lat, lng0 = zone.lng, r = zone.radius_m;
  const xy = ([lng, lat]) => toXY(lat, lng, lat0, lng0);
  const centre = [0, 0];

  // Roads: add up each road piece whose middle lies inside the circle.
  let total = 0, unlit = 0, notMain = 0;
  for (const road of s.roads) {
    for (let i = 1; i < road.coords.length; i++) {
      const a = xy(road.coords[i - 1]), b = xy(road.coords[i]);
      const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      if (Math.abs(mid[0]) > r || Math.abs(mid[1]) > r || metres(mid, centre) > r) continue;
      const len = metres(a, b);
      total += len;
      unlit += road.lit === 'yes' ? 0 : road.lit === 'no' ? len : len / 2; // no tag = half lit
      if (!road.main) notMain += len;
    }
  }

  // Industrial share: lay a grid of points over the circle and count how many are on industrial land.
  const step = r / 12;
  let inside = 0, onIndustrial = 0;
  const rings = s.industrial.map(ring => ring.map(xy)).filter(ring => ring.some(p => Math.abs(p[0]) < r * 1.5 && Math.abs(p[1]) < r * 1.5));
  for (let x = -r; x <= r; x += step) {
    for (let y = -r; y <= r; y += step) {
      if (Math.hypot(x, y) > r) continue;
      inside++;
      if (rings.some(ring => inRing([x, y], ring))) onIndustrial++;
    }
  }

  const policeWithin1km = s.police.filter(p => metres(xy(p), centre) <= 1000).length;
  const lateOpenCount = s.lateOpen.filter(p => metres(xy(p), centre) <= r).length;

  return {
    roadLengthM: Math.round(total),
    unlitShare: total ? unlit / total : 0.5, // no roads mapped: treat as "unknown" (half)
    narrowShare: total ? notMain / total : 0,
    industrialShare: inside ? onIndustrial / inside : 0,
    policeWithin1km,
    lateOpenCount,
  };
}

// ---------- (h) news hotspots -------------------------------------------------------------
function newsByZone() {
  const file = path.join(CRIME, 'news_hotspots.csv');
  if (!fs.existsSync(file)) {
    fs.writeFileSync(file, 'zone_id,date,incident_type,news_url\n'); // headers only - you fill it
    return {};
  }
  const out = {};
  readCsv(file).forEach((r, i) => {
    if (!r.news_url || !/^https?:\/\//.test(r.news_url)) fail(`news_hotspots.csv row ${i + 2} has no news_url`);
    const d = new Date(r.date);
    if (Number.isNaN(d.getTime())) fail(`news_hotspots.csv row ${i + 2}: bad date "${r.date}" (use YYYY-MM-DD)`);
    (out[r.zone_id] = out[r.zone_id] || []).push(d);
  });
  return out;
}

// ---------- main ------------------------------------------------------------------------------
function buildZones() {
  const trend = cityTrend();
  const regions = Object.fromEntries(regionScores(trend.T).map(r => [r.region, r]));
  const railway = Object.fromEntries(railwayScores(trend.T).map(s => [s.station, s]));
  const surroundings = loadSurroundings();
  const news = newsByZone();
  const zones = readCsv(path.join(CRIME, 'mumbai_zones.csv'));
  const now = new Date();

  const scored = zones.map(z => {
    z.lat = Number(z.lat); z.lng = Number(z.lng); z.radius_m = Number(z.radius_m);
    const isRail = z.type === 'railway_station';
    const stationKey = z.name.replace(' railway station', '');
    const crimeInfo = isRail ? railway[stationKey] : regions[z.region];
    if (!crimeInfo) fail(`no crime data for zone ${z.zone_id} ${z.name}`);

    const m = measureZone(z, surroundings);
    const factors = R.surroundingsFactors(m);
    const surroundingsScore = R.surroundingsScore(factors);
    const newsPoints = R.newsAdjustment(news[z.zone_id] || [], now);
    const base = Math.min(100, R.baseRiskScore(crimeInfo.crime, surroundingsScore) + newsPoints);
    const baseRounded = Math.round(base);

    const sources = isRail
      ? [{ name: 'Praja Foundation', year: `${crimeInfo.years.join('-')}`, file: 'praja_mumbai_policing_report.pdf', page: '37-38 (Table 42)' }]
      : [{ name: 'Praja Foundation', year: '2022', file: 'praja_mumbai_policing_report.pdf', page: '8 (Table 3), 31-35 (Tables 31-39)' }];
    sources.push(
      { name: 'Mumbai Police', year: 'Oct 2026 trend', file: 'mumbai_police_oct-2026.pdf + mumbai_police_oct-2025.pdf', page: '1' },
      { name: 'OpenStreetMap', year: String(surroundings.osmDate).slice(0, 10), file: 'data/osm/*.geojson', page: '-' }
    );
    if (newsPoints) sources.push({ name: 'News reports', year: 'last 24 months', file: 'news_hotspots.csv', page: '-' });

    return {
      id: z.zone_id,
      zoneId: z.zone_id,
      name: z.name,
      policeStation: isRail ? `${z.region} region (nearest police zone)` : z.name,
      type: z.type,
      region: z.region,
      regionSource: z.region_source,
      locationSource: z.location_source,
      location: { type: 'Point', coordinates: [z.lng, z.lat] },
      radiusMeters: z.radius_m,
      weightedCrime: Math.round(isRail ? crimeInfo.w : crimeInfo.perStation),
      averageW: Math.round(isRail ? crimeInfo.average : crimeInfo.average),
      trendFactor: Number(trend.T.toFixed(3)),
      crimeScore: Math.round(crimeInfo.crime),
      surroundingsMeasures: m,
      surroundingsBreakdown: Object.fromEntries(Object.entries(factors).map(([k, v]) => [k, Number(v.toFixed(1))])),
      surroundingsScore: Math.round(surroundingsScore),
      newsAdjustment: newsPoints,
      baseRiskScore: baseRounded, // 0.7 x crime + 0.3 x surroundings (+ news), before the time factor
      riskScore: baseRounded, // daytime value; the API applies the time factor per request
      riskLevel: R.riskLevel(baseRounded),
      sourceYear: isRail ? Math.max(...crimeInfo.years) : 2022,
      reasons: [R.zoneReason({ type: z.type, crimeScore: crimeInfo.crime, factors, newsPoints })],
      reason: R.zoneReason({ type: z.type, crimeScore: crimeInfo.crime, factors, newsPoints }),
      sources,
      sourceLine: `Praja Foundation (${isRail ? crimeInfo.years.join('-') : '2022'} data), Mumbai Police (Oct 2026 trend), OpenStreetMap`,
      source: `Praja Foundation (${isRail ? crimeInfo.years.join('-') : '2022'} data), Mumbai Police (Oct 2026 trend), OpenStreetMap`,
      scoringVersion: 2,
      verified: true,
      lastUpdated: now.toISOString(),
    };
  });
  return { scored, trend, regions, railway };
}

function printReport({ scored, trend, regions, railway }) {
  console.log('\nCity trend (Mumbai Police, year to date):');
  console.log(`  Jan-Oct 2026 W = ${trend.current.W}  (women ${trend.current.women}, street ${trend.current.street}, other ${trend.current.other})`);
  console.log(`  Jan-Oct 2025 W = ${trend.previous.W}  (women ${trend.previous.women}, street ${trend.previous.street}, other ${trend.previous.other})`);
  console.log(`  ratio ${trend.raw.toFixed(3)} -> T = ${trend.T}`);
  console.log('\nRegions (Praja 2022):');
  Object.values(regions).forEach(r =>
    console.log(`  ${r.region.padEnd(8)} W=${r.w} / ${r.stations} stations = ${Math.round(r.perStation)} per station (avg ${Math.round(r.average)}) -> crime ${r.crime.toFixed(1)}`));
  console.log('\nRailway stations (Praja, average of latest 2 years):');
  Object.values(railway).forEach(s =>
    console.log(`  ${s.station.padEnd(11)} W=${Math.round(s.w)} (avg ${Math.round(s.average)}) -> crime ${s.crime.toFixed(1)}`));

  const sorted = [...scored].sort((a, b) => b.riskScore - a.riskScore);
  const line = z => `  ${z.zoneId.padEnd(7)} ${z.name.slice(0, 34).padEnd(34)} ${z.region.padEnd(8)} crime ${String(z.crimeScore).padStart(3)}  surr ${String(z.surroundingsScore).padStart(3)}  risk ${String(z.riskScore).padStart(3)} ${z.riskLevel.padEnd(8)} ${z.reason}`;
  console.log(`\nAll ${sorted.length} zones by daytime risk score:`);
  sorted.forEach(z => console.log(line(z)));
  console.log('\n10 highest:');
  sorted.slice(0, 10).forEach(z => console.log(line(z)));
  console.log('\n10 lowest:');
  sorted.slice(-10).forEach(z => console.log(line(z)));
  // Levels are relative (percentiles); the server uses the same cut-offs and refreshes them after an import.
  printLevelCounts(scored.map(z => z.baseRiskScore));
}

async function writeToMongo(docs) {
  const dns = require('dns');
  dns.setServers(['8.8.8.8', '8.8.4.4', '1.1.1.1']);
  const mongoose = require('mongoose');
  const RiskZone = require('../src/models/RiskZone');
  const { requireEnv } = require('../src/config/env');
  await mongoose.connect(requireEnv('MONGO_URI'), { serverSelectionTimeoutMS: 15000 });
  console.log(`\nConnected to MongoDB (database: ${mongoose.connection.name})`);
  const removed = await RiskZone.deleteMany({});
  const inserted = await RiskZone.insertMany(docs);
  console.log(`Replaced ${removed.deletedCount} old zones with ${inserted.length} scored zones.`);
  await mongoose.disconnect();
}

async function main() {
  const result = buildZones();
  printReport(result);
  const out = path.join(CRIME, 'zones_scored.json');
  fs.writeFileSync(out, JSON.stringify(result.scored, null, 1));
  console.log(`\nSaved ${out}`);
  if (process.argv.includes('--write')) await writeToMongo(result.scored);
  else console.log('Dry run: MongoDB not changed. Run with --write to replace the riskzones collection.');
}

if (require.main === module) {
  main().catch(err => { console.error(err); process.exit(1); });
}

module.exports = { readCsv, inRing, measureZone, buildZones };
