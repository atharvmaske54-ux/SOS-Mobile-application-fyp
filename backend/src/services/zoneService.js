const RiskZone = require('../models/RiskZone');
const { isMongoDBConnected } = require('../config/db');
const { scoreZones } = require('./riskScoring');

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

async function getScoredZones(date = new Date()) {
  if (!isMongoDBConnected()) {
    const error = new Error('Risk-zone data is unavailable because the database is offline.');
    error.status = 503;
    throw error;
  }
  const docs = await RiskZone.find({}).lean();
  return scoreZones(docs.filter(d => d.location?.coordinates?.length === 2).map(toRawZone), date);
}

module.exports = { getScoredZones };
