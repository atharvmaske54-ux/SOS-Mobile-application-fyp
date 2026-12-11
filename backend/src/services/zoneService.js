const RiskZone = require('../models/RiskZone');
const { isMongoDBConnected } = require('../config/db');
const { scoreZones, applyTimeToStoredZones } = require('./riskScoring');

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

// Scores every zone for the given time. Pure function (no database) so it can be unit-tested.
function scoreStoredDocs(docs, date = new Date()) {
  const valid = docs.filter(d => d.location?.coordinates?.length === 2);
  const real = valid.filter(d => d.scoringVersion === 2);
  const old = valid.filter(d => d.scoringVersion !== 2);
  return [
    ...applyTimeToStoredZones(real.map(toStoredZone), date),
    ...(old.length ? scoreZones(old.map(toRawZone), date) : []),
  ];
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

module.exports = { getScoredZones, scoreStoredDocs };
