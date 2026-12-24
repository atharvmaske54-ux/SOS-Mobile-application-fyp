const { calculateSafeRoutes } = require('../services/safeRouting');
const { getScoredZones } = require('../services/zoneService');
const { nearbySafeSpots } = require('../services/safeSpots');
const PoliceStation = require('../models/PoliceStation');
const { isMongoDBConnected } = require('../config/db');

// Nominatim's usage policy asks for a real User-Agent and at most 1 request per second,
// so searches go through the backend and identical searches are cached for an hour.
const searchCache = new Map();
const CACHE_MS = 60 * 60 * 1000;
let lastNominatimCall = 0;

const isLatLng = p => p && Number.isFinite(Number(p.latitude)) && Number.isFinite(Number(p.longitude));

// GET /map/search?q=...&lat=..&lng=.. – destination search, biased towards the user's area.
const searchDestination = async (req, res) => {
  const q = String(req.query.q || '').trim();
  if (q.length < 3) return res.status(400).json({ success: false, message: 'Type at least 3 letters to search.' });

  const lat = Number(req.query.lat);
  const lng = Number(req.query.lng);
  const near = Number.isFinite(lat) && Number.isFinite(lng);
  const cacheKey = `${q.toLowerCase()}|${near ? `${lat.toFixed(1)},${lng.toFixed(1)}` : ''}`;
  const cached = searchCache.get(cacheKey);
  if (cached && Date.now() - cached.at < CACHE_MS) return res.json({ success: true, places: cached.places });

  const params = new URLSearchParams({ q, format: 'jsonv2', limit: '6', countrycodes: 'in', addressdetails: '0' });
  // A ~50 km box around the user ranks nearby places first but still allows farther ones.
  if (near) params.set('viewbox', `${lng - 0.5},${lat + 0.5},${lng + 0.5},${lat - 0.5}`);

  try {
    const wait = 1000 - (Date.now() - lastNominatimCall);
    if (wait > 0) await new Promise(r => setTimeout(r, wait));
    lastNominatimCall = Date.now();

    const response = await fetch(`https://nominatim.openstreetmap.org/search?${params}`, {
      headers: { 'User-Agent': 'GuardianX-student-project/1.0', 'Accept-Language': 'en' },
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) throw new Error(`Nominatim ${response.status}`);
    const data = await response.json();

    const places = data.map(item => ({
      id: String(item.place_id),
      name: item.name || item.display_name.split(',')[0],
      address: item.display_name,
      latitude: Number(item.lat),
      longitude: Number(item.lon),
    }));
    searchCache.set(cacheKey, { at: Date.now(), places });
    res.json({ success: true, places });
  } catch (err) {
    console.error('[MapController.search]', err.message);
    res.status(502).json({ success: false, message: 'Place search is not available right now. Please try again.' });
  }
};

// POST /map/safe-route { origin, destination, mode: 'walking' | 'driving' }
const calculateSafeRoute = async (req, res) => {
  const { origin, destination, mode = 'walking' } = req.body;
  if (!isLatLng(origin) || !isLatLng(destination)) {
    return res.status(400).json({ success: false, message: 'Start and destination are required.' });
  }
  if (!['walking', 'driving'].includes(mode)) {
    return res.status(400).json({ success: false, message: 'Mode must be walking or driving.' });
  }

  try {
    const zones = await getScoredZones(new Date());
    const routes = await calculateSafeRoutes(
      { latitude: Number(origin.latitude), longitude: Number(origin.longitude) },
      { latitude: Number(destination.latitude), longitude: Number(destination.longitude) },
      mode,
      zones
    );
    res.json({ success: true, mode, timeFactor: zones[0]?.timeFactor ?? 1, routes });
  } catch (err) {
    console.error('[MapController.safeRoute]', err.message);
    res.status(err.status || 500).json({ success: false, message: err.status ? err.message : 'Could not calculate routes. Please try again.' });
  }
};


// GET /map/safe-spots?lat=..&lng=..&radius=..
// Police stations, hospitals and places open late near a point, from our own OSM file.
const getSafeSpots = (req, res) => {
  const { lat, lng } = req.query;
  const point = { latitude: Number(lat), longitude: Number(lng) };
  const radius = Number(req.query.radius || 3000);
  if (!lat || !lng || !isLatLng(point) || Math.abs(point.latitude) > 90 || Math.abs(point.longitude) > 180) {
    return res.status(400).json({ success: false, message: 'A valid latitude and longitude are required.' });
  }
  if (!Number.isFinite(radius) || radius < 100 || radius > 10000) {
    return res.status(400).json({ success: false, message: 'Radius must be between 100 and 10000 metres.' });
  }
  res.json({ success: true, source: 'OpenStreetMap', spots: nearbySafeSpots(point, radius) });
};

// GET /map/nearby?lat=..&lng=..&radius=..
// Uses OpenStreetMap data through Overpass. Results are informational; users should
// verify availability and contact emergency services directly when needed.
const nearbyCache = new Map();
const NEARBY_CACHE_MS = 6 * 60 * 60 * 1000;
// A 2-decimal grid cell is ~1.1 km across, so searching 1 km wider keeps cached results complete.
const NEARBY_CACHE_MARGIN_M = 1000;

// Distances from the user's exact position, nearest first, within the requested radius.
function rankNearby(facilities, latitude, longitude, radius) {
  return facilities
    .map(place => ({ ...place, distanceMeters: Math.round(distanceMeters(latitude, longitude, place.latitude, place.longitude)) }))
    .filter(place => place.distanceMeters <= radius)
    .sort((a, b) => a.distanceMeters - b.distanceMeters)
    .slice(0, 60);
}
const EARTH_RADIUS_M = 6371000;
const distanceMeters = (aLat, aLng, bLat, bLng) => {
  const toRad = value => value * Math.PI / 180;
  const dLat = toRad(bLat - aLat);
  const dLng = toRad(bLng - aLng);
  const h = Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(aLat)) * Math.cos(toRad(bLat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.sqrt(h));
};

// Free public OpenStreetMap (Overpass) mirrors. Any of them can be slow or down,
// so all are asked at the same time and the first valid answer wins.
const OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
];
// Stays under the mobile app's 30 s request timeout.
const OVERPASS_TIMEOUT_MS = 25000;

async function queryOneMirror(endpoint, query, signal) {
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
      'User-Agent': 'GuardianX-student-project/1.0',
    },
    body: new URLSearchParams({ data: query }).toString(),
    signal,
  });
  if (!response.ok) throw new Error(`Overpass ${response.status}`);
  // A broken mirror can answer 200 with an HTML error page instead of JSON.
  const json = await response.json();
  if (!json || !Array.isArray(json.elements)) throw new Error('Overpass returned no data');
  return json;
}

async function queryOverpass(query) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), OVERPASS_TIMEOUT_MS);
  try {
    return await Promise.any(OVERPASS_ENDPOINTS.map(endpoint => queryOneMirror(endpoint, query, controller.signal)));
  } catch {
    throw new Error('Overpass unavailable');
  } finally {
    clearTimeout(timer);
    controller.abort(); // stop the slower mirrors once one has answered
  }
}

const findNearbyEmergencyServices = async (req, res) => {
  const latitude = Number(req.query.lat);
  const longitude = Number(req.query.lng);
  const radius = Number(req.query.radius || 5000);
  if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90 ||
      !Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
    return res.status(400).json({ success: false, message: 'A valid latitude and longitude are required.' });
  }
  if (!Number.isFinite(radius) || radius < 500 || radius > 10000) {
    return res.status(400).json({ success: false, message: 'Radius must be between 500 and 10000 metres.' });
  }

  // Police stations and hospitals rarely change, so results are cached per ~1 km grid cell for
  // 6 hours. The search covers an extra margin around the user, and distances are recomputed
  // from the user's exact position on every request, so a cached answer is still accurate.
  const cacheKey = `${latitude.toFixed(2)}:${longitude.toFixed(2)}:${radius}`;
  const cached = nearbyCache.get(cacheKey);
  if (cached && Date.now() - cached.at < NEARBY_CACHE_MS) {
    return res.json({ success: true, source: 'OpenStreetMap', places: rankNearby(cached.facilities, latitude, longitude, radius) });
  }

  const searchRadius = radius + NEARBY_CACHE_MARGIN_M;
  const query = `[out:json][timeout:15];(
    node(around:${searchRadius},${latitude},${longitude})[amenity~"^(police|hospital|fire_station)$"];
    way(around:${searchRadius},${latitude},${longitude})[amenity~"^(police|hospital|fire_station)$"];
    relation(around:${searchRadius},${latitude},${longitude})[amenity~"^(police|hospital|fire_station)$"];
  );out center tags;`;
  try {
    const payload = await queryOverpass(query);
    const facilities = (payload.elements || []).map(item => {
      const lat = Number(item.lat ?? item.center?.lat);
      const lng = Number(item.lon ?? item.center?.lon);
      const amenity = item.tags?.amenity;
      if (!Number.isFinite(lat) || !Number.isFinite(lng) ||
          !['police', 'hospital', 'fire_station'].includes(amenity)) return null;
      const address = [
        item.tags?.['addr:housenumber'],
        item.tags?.['addr:street'],
        item.tags?.['addr:suburb'],
        item.tags?.['addr:city'],
      ].filter(Boolean).join(', ');
      return {
        id: `${item.type}-${item.id}`,
        name: item.tags?.name || ({
          police: 'Police station',
          hospital: 'Hospital',
          fire_station: 'Fire station',
        }[amenity]),
        type: amenity,
        latitude: lat,
        longitude: lng,
        address,
        phone: item.tags?.phone || item.tags?.['contact:phone'] || '',
      };
    }).filter(Boolean);

    nearbyCache.set(cacheKey, { at: Date.now(), facilities });
    return res.json({ success: true, source: 'OpenStreetMap', places: rankNearby(facilities, latitude, longitude, radius) });
  } catch (error) {
    console.error('[MapController.nearby]', error.message);
    return res.status(502).json({
      success: false,
      message: 'Nearby emergency services are temporarily unavailable. Try again later.',
    });
  }
};

// GET /map/police-stations – local stations with a phone number and a position. The app keeps this
// small list on the phone, so "Call nearest police station" works without internet.
const getPoliceStations = async (req, res) => {
  if (!isMongoDBConnected()) return res.status(503).json({ success: false, message: 'Police station data is not available right now.' });
  try {
    const docs = await PoliceStation.find({ type: 'local', 'phones.0': { $exists: true }, location: { $exists: true } }).sort('psId').lean();
    res.json({
      success: true,
      stations: docs.map(d => ({
        id: d.psId, name: d.name, phone: d.phones[0],
        longitude: d.location.coordinates[0], latitude: d.location.coordinates[1], exact: d.locationExact,
      })),
    });
  } catch (err) {
    console.error('[MapController.policeStations]', err.message);
    res.status(500).json({ success: false, message: 'Could not load police stations.' });
  }
};

module.exports = {
  getPoliceStations, getSafeSpots, searchDestination, calculateSafeRoute, findNearbyEmergencyServices };
