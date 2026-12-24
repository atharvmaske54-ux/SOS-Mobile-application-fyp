const RiskZone = require('../models/RiskZone');
const { isMongoDBConnected } = require('../config/db');
const { scoreZones, applyTimeToStoredZones, periodCutoffs, applyPercentileLevels, MIN_ZONES_FOR_PERCENTILES } = require('./riskScoring');

// Reads the raw zone data (crime counts + surroundings) from MongoDB and scores it with the
// GuardianX formula at request time, so the time factor is always for "now".
// Field names in the database come from the original seed script; they are mapped here once.
function toRawZone(doc) {
  const [longitude, latitude] = doc.location.coordinates;
  const s = doc.surroundings || {};
  const c = doc.crimeData || {};
  return {
    id: doc.id || String(doc._id),
    name: doc.name,
    center: { latitude, longitude },
    radiusMeters: doc.radiusMeters || 500,
    policeStation: doc.policeStation,
    crimeData: { womenCrimes: c.womenCrimes, theftRobbery: c.theftRobbery, otherCrimes: c.otherIpc ?? c.otherCrimes },
    surroundings: {
      poorLighting: s.poorLighting,
      noPoliceWithin1km: s.noPolice1km ?? s.noPoliceWithin1km,
      industrialArea: s.industrialIsolated ?? s.industrialArea,
      narrowLanes: s.narrowLanes,
      fewLateOpenPlaces: s.fewShopsOpenLate ?? s.fewLateOpenPlaces,
    },
    source: doc.source,
    // Zones count as sample data until someone checks the numbers and sets verified: true.
    isSample: doc.verified !== true,
  };
}

// Zones written by scripts/importZones.js (scoringVersion 2) already hold their crime and
// surroundings scores, calculated from Praja / Mumbai Police / OpenStreetMap data.
// Here we only turn them into the shape the app uses; the time factor is added afterwards.
function toStoredZone(doc) {
  const [longitude, latitude] = doc.location.coordinates;
  return {
    id: doc.zoneId || doc.id || String(doc._id),
    name: doc.name,
    center: { latitude, longitude },
    radiusMeters: doc.radiusMeters,
    policeStation: doc.policeStation,
    type: doc.type,
    region: doc.region,
    weightedCrime: doc.weightedCrime,
    cityAverageW: doc.averageW,
    crimeScore: doc.crimeScore,
    surroundingsScore: doc.surroundingsScore,
    baseScore: doc.baseRiskScore, // before the time factor
    reason: doc.reason,
    source: doc.sourceLine || doc.source,
    locationSource: doc.locationSource,
    isSample: doc.verified !== true,
  };
}

// Percentile cut-offs (day / evening / night) for the current set of zones, cached.
// The key changes only when the zones change (i.e. after scripts/importZones.js --write),
// so the cut-offs are recalculated once per import, not on every request.
let cutoffCache = { key: null, cutoffs: null };
function cutoffsFor(zones) {
  const key = zones.map(z => z.baseScore).join(',');
  if (cutoffCache.key !== key) cutoffCache = { key, cutoffs: periodCutoffs(zones.map(z => z.baseScore)) };
  return cutoffCache.cutoffs;
}

// What the app is told about how levels were chosen (shown nowhere yet; useful for checking).
function levelInfo(zones) {
  if (zones.length < MIN_ZONES_FOR_PERCENTILES) return { method: 'fixed', bands: '0-34 Low, 35-59 Medium, 60-74 High, 75+ Critical' };
  return { method: 'percentile', bands: 'Low lowest 40%, Medium next 35%, High next 15%, Critical top 10%', cutoffs: cutoffsFor(zones) };
}

// Scores every zone for the given time. Pure function (no database) so it can be unit-tested.
function scoreStoredDocs(docs, date = new Date()) {
  const valid = docs.filter(d => d.location?.coordinates?.length === 2);
  const real = valid.filter(d => d.scoringVersion === 2);
  const old = valid.filter(d => d.scoringVersion !== 2);
  const zones = [
    ...applyTimeToStoredZones(real.map(toStoredZone), date),
    ...(old.length ? scoreZones(old.map(toRawZone), date) : []),
  ];
  // Relative levels (see riskScoring.js step 6b). With very few zones the fixed bands stay.
  return zones.length >= MIN_ZONES_FOR_PERCENTILES ? applyPercentileLevels(zones, cutoffsFor(zones)) : zones;
}

async function getScoredZones(date = new Date()) {
  if (!isMongoDBConnected()) {
    const error = new Error('Risk-zone data is unavailable because the database is offline.');
    error.status = 503;
    throw error;
  }
  const docs = await RiskZone.find({}).lean();
  return scoreStoredDocs(docs, date);
}

module.exports = { getScoredZones, scoreStoredDocs, levelInfo };
