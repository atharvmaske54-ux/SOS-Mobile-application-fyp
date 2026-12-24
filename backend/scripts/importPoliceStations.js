// GuardianX - official Mumbai police station phone numbers.
//
//   node scripts/importPoliceStations.js            -> reads the official pages, writes the CSV + app file, prints a report
//   node scripts/importPoliceStations.js --refresh  -> downloads every page again (otherwise saved pages are reused)
//   node scripts/importPoliceStations.js --write    -> also REPLACES the policeStations collection in MongoDB
//
// Source: https://mumbaipolice.gov.in/policestation?ps=N  (official Mumbai Police website)
// Map positions: data/crime/mumbai_zones.csv (made from OpenStreetMap in the risk-zone step).
// GOLDEN RULE: nothing is invented. A missing or strange phone number is left blank and reported.

const fs = require('fs');
const path = require('path');
const { readCsv } = require('./importZones');

const DATA = path.join(__dirname, '..', '..', 'data');
const OUT_DIR = path.join(DATA, 'police');
const RAW_DIR = path.join(OUT_DIR, 'raw'); // saved pages, so re-running does not load the website again
const CSV_FILE = path.join(OUT_DIR, 'mumbai_police_stations.csv');
const NAMES_FILE = path.join(OUT_DIR, 'station_names.csv'); // official Marathi name -> English name, by ps number
const FIXES_FILE = path.join(OUT_DIR, 'location_fixes.csv'); // positions you add by hand
// Copy inside the app, so the nearest station can be found without internet.
const APP_FILE = path.join(__dirname, '..', '..', 'mobile', 'modules', 'floating-sos', 'android', 'src', 'main', 'assets', 'police_stations.json');
const PAGE = 'https://mumbaipolice.gov.in/policestation?ps=';

const LAST_PAGE = 130;
const STOP_AFTER_EMPTY = 10;
const WAIT_MS = 1200;
const sleep = ms => new Promise(r => setTimeout(r, ms));

// ---------- Download ----------------------------------------------------------------------

// Returns the page's HTML, or '' for a page without a station. The site answers "500 Server Error"
// for numbers that do not exist, so 500 is tried twice and then counted as empty.
async function loadPage(n, refresh) {
  const file = path.join(RAW_DIR, `${n}.html`);
  if (!refresh && fs.existsSync(file)) return fs.readFileSync(file, 'utf8');
  let html = '';
  for (let attempt = 1; attempt <= 3; attempt++) {
    await sleep(WAIT_MS); // be polite to the server
    try {
      const res = await fetch(PAGE + n, { signal: AbortSignal.timeout(40000) });
      if (res.ok) { html = await res.text(); break; }
      if (attempt >= 2) break;
    } catch (err) {
      // No connection is NOT an empty page: stop instead of saving a wrong result.
      if (attempt === 3) throw new Error(`page ${n} could not be loaded (${err.message}). Run the script again to continue.`);
    }
  }
  fs.writeFileSync(file, html);
  return html;
}

// ---------- Reading one page ----------------------------------------------------------------

const toAsciiDigits = s => s.replace(/[०-९]/g, d => String(d.charCodeAt(0) - 0x0966));
const clean = s =>
  s.replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&#0?39;/g, "'").replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();

// The page is a list of <p title=" static.NAME"><span>Label :</span> value</p>. Returns the value's HTML.
function field(html, name) {
  const m = html.match(new RegExp(`<p title="\\s*static\\.${name}"[^>]*>([\\s\\S]*?)</p>`));
  return m ? m[1].replace(/<span[^>]*>[^<]*<\/span>/, '') : ''; // drop the label
}

// '२६६८२७५६' -> '02226682756'. Returns '' when it is not a complete Mumbai landline or mobile number.
function normalisePhone(text) {
  const digits = toAsciiDigits(text).replace(/\D/g, '').replace(/^(0091|91)(?=\d{10}$)/, '');
  if (/^[2-7]\d{7}$/.test(digits)) return `022${digits}`; // 8-digit Mumbai landline
  if (/^22[2-7]\d{7}$/.test(digits)) return `0${digits}`;
  if (/^022[2-7]\d{7}$/.test(digits)) return digits;
  if (/^0?[6-9]\d{9}$/.test(digits)) return digits.slice(-10); // mobile
  return '';
}

// Fixed word list for the Marathi zone and region names. Unknown words stay as on the website.
const WORDS = [
  [/पो\.?\s*उप\.?\s*आ\.?/g, ''], [/प्रादेशिक विभाग/g, ''], [/परिमंडळ/g, 'Zone'], [/बंदर/g, 'Port'],
  [/दक्षिण/g, 'South'], [/मध्य/g, 'Central'], [/पूर्व/g, 'East'], [/पश्चिम/g, 'West'], [/उत्तर/g, 'North'], [/गुन्हे/g, 'Crime Branch'],
];
const translate = s => WORDS.reduce((t, [from, to]) => t.replace(from, to), toAsciiDigits(s)).replace(/\s+/g, ' ').trim();

function parseStation(html, n, names) {
  // The heading looks like <h1 title="Aarey Sub">वरळी Police Station</h1>. Its English title says
  // "Aarey Sub" on EVERY page (a mistake on the website), so only the visible Marathi name is used.
  const h1 = html.match(/<h1 title="[^"]*"[^>]*>([\s\S]*?)<\/h1>/);
  const marathi = h1 ? clean(h1[1]).replace(/Police Station$/i, '').trim() : '';
  if (!marathi) return null; // empty page

  // The page must be the station we think it is, otherwise a number could get the wrong name.
  const known = names.get(n);
  const same = s => s.replace(/[\s.-]/g, '');
  if (!known || same(known.name_marathi) !== same(marathi)) {
    throw new Error(`page ${n} says "${marathi}" but station_names.csv says "${known?.name_marathi}". Check station_names.csv.`);
  }

  // Every telephone number on the station's own line (officers' and hospitals' numbers are ignored).
  const texts = [...field(html, 'Tel_no').matchAll(/<a[^>]*>([\s\S]*?)<\/a>/g)].flatMap(m => clean(m[1]).split(/[,/;]/)).filter(t => /[\d०-९]/.test(t));
  const phones = [...new Set(texts.map(normalisePhone).filter(Boolean))];

  return {
    ps_id: n,
    type: known.type, // local / cyber / coastal
    station_name: `${known.name_english} Police Station`,
    phone_1: phones[0] || '',
    phone_2: phones[1] || '',
    email: clean(field(html, 'Email_id')).replace(/\s*\[dot\]\s*/gi, '.').replace(/\s*\[at\]\s*/gi, '@').replace(/\s/g, ''),
    division: clean(field(html, 'Div')),
    zone: translate(clean(field(html, 'zone'))),
    region: translate(clean(field(html, 'region'))),
    nearest_railway_station: clean(field(html, 'ps_rs')),
    source_url: PAGE + n,
    rejectedPhones: texts.filter(t => !normalisePhone(t)).map(t => toAsciiDigits(t)),
    extraPhones: phones.slice(2),
  };
}

// ---------- Matching with our map positions ---------------------------------------------------

// station_names.csv uses the same English names as mumbai_zones.csv, whose positions were matched to
// OpenStreetMap (and checked) in the risk-zone step. So this is a plain name match.
function addLocations(stations) {
  const places = readCsv(path.join(DATA, 'crime', 'mumbai_zones.csv')).filter(z => z.type === 'police_station');
  const byName = new Map(places.map(p => [p.name, p]));
  // Your corrections win over everything: ps_id,lat,lng,note
  if (!fs.existsSync(FIXES_FILE)) fs.writeFileSync(FIXES_FILE, 'ps_id,lat,lng,note\n');
  const fixes = new Map(readCsv(FIXES_FILE).map(f => [Number(f.ps_id), f]));

  for (const s of stations) {
    const fix = fixes.get(s.ps_id);
    const place = byName.get(s.station_name);
    if (place) { place.used = true; s.zoneId = place.zone_id; s.riskRegion = place.region; }
    const from = fix || place;
    if (!from || !Number(from.lat) || !Number(from.lng)) continue;
    s.lat = Number(from.lat);
    s.lng = Number(from.lng);
    // 'exact' = the station building in OSM; 'approx' = centre of its area only.
    s.locationSource = fix ? `manual fix: ${fix.note}` : place.location_source;
    s.locationExact = Boolean(fix) || place.location_source.startsWith('exact');
  }
  return places.filter(p => !p.used);
}

// ---------- Output ----------------------------------------------------------------------------

const COLUMNS = ['ps_id', 'station_name', 'phone_1', 'phone_2', 'email', 'division', 'zone', 'region', 'nearest_railway_station', 'source_url'];
const csvCell = v => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));

function saveFiles(stations) {
  const lines = [COLUMNS.join(','), ...stations.map(s => COLUMNS.map(c => csvCell(s[c])).join(','))];
  fs.writeFileSync(CSV_FILE, '﻿' + lines.join('\n') + '\n'); // BOM so Excel shows Marathi correctly

  // Small list for the phone: only stations that can be called and placed on a map.
  const usable = stations.filter(s => s.phone_1 && s.lat && s.type === 'local');
  const rows = usable.map(s => JSON.stringify({ id: s.ps_id, name: s.station_name, phone: s.phone_1, latitude: s.lat, longitude: s.lng, exact: s.locationExact }));
  fs.writeFileSync(APP_FILE, `{"source":"mumbaipolice.gov.in + OpenStreetMap","savedOn":"${new Date().toISOString().slice(0, 10)}","stations":[\n${rows.join(',\n')}\n]}\n`);
  return usable.length;
}

const toDocument = s => ({
  psId: s.ps_id, name: s.station_name, type: s.type, phones: [s.phone_1, s.phone_2].filter(Boolean), email: s.email,
  division: s.division, zone: s.zone, region: s.region,
  riskRegion: s.riskRegion || null, // region name used by our risk scoring (Praja report)
  riskZoneId: s.zoneId || null, nearestRailwayStation: s.nearest_railway_station,
  // Left out when unknown: a 2dsphere index accepts a missing location but not an empty one.
  ...(s.lat ? { location: { type: 'Point', coordinates: [s.lng, s.lat] }, locationSource: s.locationSource, locationExact: s.locationExact } : {}),
  sourceUrl: s.source_url, importedAt: new Date(),
});

async function writeToMongo(stations) {
  require('dns').setServers(['8.8.8.8', '8.8.4.4', '1.1.1.1']);
  const mongoose = require('mongoose');
  const PoliceStation = require('../src/models/PoliceStation');
  const { requireEnv } = require('../src/config/env');
  await mongoose.connect(requireEnv('MONGO_URI'), { serverSelectionTimeoutMS: 15000 });
  console.log(`\nConnected to MongoDB (database: ${mongoose.connection.name})`);
  await PoliceStation.createIndexes();
  const removed = await PoliceStation.deleteMany({});
  const inserted = await PoliceStation.insertMany(stations.map(toDocument));
  console.log(`Replaced ${removed.deletedCount} old police stations with ${inserted.length}.`);
  await mongoose.disconnect();
}

function printReport(stations, unusedPlaces, usable) {
  const list = (title, rows) => {
    console.log(`\n${title}: ${rows.length}`);
    rows.forEach(r => console.log(`  ${r}`));
  };
  console.log(`\nStations on the official website: ${stations.length} (Mumbai has about 94)`);
  for (const type of ['local', 'cyber', 'coastal']) console.log(`  ${type}: ${stations.filter(s => s.type === type).length}`);
  list('Not matched to a map position (add them to data/police/location_fixes.csv)', stations.filter(s => !s.lat).map(s => `ps=${s.ps_id} ${s.station_name}`));
  list('Without a usable phone number', stations.filter(s => !s.phone_1).map(s => `ps=${s.ps_id} ${s.station_name}`));
  list('Phone text on the website that is not a complete number (left out)', stations.filter(s => s.rejectedPhones.length).map(s => `ps=${s.ps_id} ${s.station_name}: ${s.rejectedPhones.join(' | ')}`));
  list('More than two numbers (only two kept)', stations.filter(s => s.extraPhones.length).map(s => `ps=${s.ps_id} ${s.station_name}: ${s.extraPhones.join(', ')}`));
  list('Region differs from our risk data', stations.filter(s => s.riskRegion && s.region !== s.riskRegion).map(s => `ps=${s.ps_id} ${s.station_name}: website "${s.region}", risk data "${s.riskRegion}"`));
  list('Our map stations not found on the website', unusedPlaces.map(p => `${p.zone_id} ${p.name}`));
  console.log(`\nApproximate positions (area centre, not the building): ${stations.filter(s => s.lat && !s.locationExact).length}`);
  console.log(`Usable for "Call nearest police station" (phone + position): ${usable}`);
}

async function main() {
  fs.mkdirSync(RAW_DIR, { recursive: true });
  const refresh = process.argv.includes('--refresh');
  const names = new Map(readCsv(NAMES_FILE).map(r => [Number(r.ps_id), r]));
  const stations = [];
  let emptyInARow = 0;
  for (let n = 1; n <= LAST_PAGE && emptyInARow < STOP_AFTER_EMPTY; n++) {
    const station = parseStation(await loadPage(n, refresh), n, names);
    emptyInARow = station ? 0 : emptyInARow + 1;
    if (station) stations.push(station);
    console.log(`ps=${n}  ${station ? `${station.station_name}  ${station.phone_1 || '(no phone)'}` : 'empty'}`);
  }
  const unused = addLocations(stations);
  printReport(stations, unused, saveFiles(stations));
  console.log(`\nSaved ${CSV_FILE}`);
  if (process.argv.includes('--write')) await writeToMongo(stations);
  else console.log('Dry run: MongoDB not changed. Run with --write to import into the policeStations collection.');
}

if (require.main === module) main().catch(err => { console.error(`STOPPED: ${err.message}`); process.exit(1); });

module.exports = { normalisePhone, parseStation, translate };
