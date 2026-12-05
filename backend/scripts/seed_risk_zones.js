// Seeds SAMPLE Mumbai risk zones into MongoDB Atlas collection 'riskzones'.
// Only the raw inputs are stored (crime counts + surroundings factors). Scores are calculated by
// services/riskScoring.js at request time, so they always use the current time of day.
// These numbers are sample values: set `verified: true` on a zone only after checking it
// against a real source (e.g. NCRB / Mumbai Police station data).

const dns = require('dns');
dns.setServers(['8.8.8.8', '8.8.4.4', '1.1.1.1']);
const mongoose = require('mongoose');
const RiskZone = require('../src/models/RiskZone');

// Read from backend/.env; never hard-code the connection string.
const { requireEnv } = require('../src/config/env');
const uri = requireEnv('MONGO_URI');

const SAMPLE_ZONES = [
  {
    name: 'Dadar Station Commercial Corridor',
    policeStation: 'Dadar Police Station',
    lat: 19.0178,
    lng: 72.8478,
    radiusMeters: 550,
    crimeData: { womenCrimes: 38, theftRobbery: 45, otherIpc: 60 },
    surroundings: { poorLighting: 18, noPolice1km: 8, industrialIsolated: 8, narrowLanes: 12, fewShopsOpenLate: 8 },
    source: 'Mumbai Police & Praja Foundation',
    sourceYear: 2024,
  },
  {
    name: 'Kurla West Railway Approach',
    policeStation: 'Kurla Police Station',
    lat: 19.0650,
    lng: 72.8794,
    radiusMeters: 650,
    crimeData: { womenCrimes: 52, theftRobbery: 65, otherIpc: 80 },
    surroundings: { poorLighting: 26, noPolice1km: 14, industrialIsolated: 16, narrowLanes: 14, fewShopsOpenLate: 2 },
    source: 'NCRB & Mumbai Police Data',
    sourceYear: 2024,
  },
  {
    name: 'Bandra Kurla Complex (High Security Zone)',
    policeStation: 'BKC Police Station',
    lat: 19.0607,
    lng: 72.8680,
    radiusMeters: 700,
    crimeData: { womenCrimes: 8, theftRobbery: 14, otherIpc: 25 },
    surroundings: { poorLighting: 4, noPolice1km: 5, industrialIsolated: 4, narrowLanes: 3, fewShopsOpenLate: 6 },
    source: 'Mumbai Police Statistics',
    sourceYear: 2024,
  },
  {
    name: 'Lower Parel Transit Hub',
    policeStation: 'N M Joshi Marg Police Station',
    lat: 19.0004,
    lng: 72.8305,
    radiusMeters: 500,
    crimeData: { womenCrimes: 24, theftRobbery: 30, otherIpc: 40 },
    surroundings: { poorLighting: 12, noPolice1km: 6, industrialIsolated: 8, narrowLanes: 8, fewShopsOpenLate: 6 },
    source: 'Praja Foundation Report',
    sourceYear: 2024,
  },
  {
    name: 'Marine Drive Promenade (Illuminated Arterial)',
    policeStation: 'Marine Drive Police Station',
    lat: 18.9432,
    lng: 72.8230,
    radiusMeters: 600,
    crimeData: { womenCrimes: 6, theftRobbery: 10, otherIpc: 18 },
    surroundings: { poorLighting: 2, noPolice1km: 4, industrialIsolated: 2, narrowLanes: 2, fewShopsOpenLate: 8 },
    source: 'Mumbai Police Safety Audit',
    sourceYear: 2024,
  },
  {
    name: 'Mankhurd Station Cluster',
    policeStation: 'Mankhurd Police Station',
    lat: 19.0486,
    lng: 72.9393,
    radiusMeters: 600,
    crimeData: { womenCrimes: 48, theftRobbery: 58, otherIpc: 70 },
    surroundings: { poorLighting: 24, noPolice1km: 18, industrialIsolated: 14, narrowLanes: 12, fewShopsOpenLate: 2 },
    source: 'NCRB 2024 Statistics',
    sourceYear: 2024,
  },
  {
    name: 'Andheri East Industrial Belt',
    policeStation: 'MIDC Police Station',
    lat: 19.1176,
    lng: 72.8631,
    radiusMeters: 550,
    crimeData: { womenCrimes: 36, theftRobbery: 42, otherIpc: 55 },
    surroundings: { poorLighting: 20, noPolice1km: 12, industrialIsolated: 18, narrowLanes: 10, fewShopsOpenLate: 2 },
    source: 'Mumbai Police & OpenStreetMap Audit',
    sourceYear: 2024,
  },
  {
    name: 'Sion Circle & Transit Junction',
    policeStation: 'Sion Police Station',
    lat: 19.0390,
    lng: 72.8619,
    radiusMeters: 450,
    crimeData: { womenCrimes: 28, theftRobbery: 35, otherIpc: 45 },
    surroundings: { poorLighting: 14, noPolice1km: 8, industrialIsolated: 8, narrowLanes: 10, fewShopsOpenLate: 8 },
    source: 'Praja Foundation',
    sourceYear: 2024,
  },
];

async function seed() {
  try {
    await mongoose.connect(uri, { serverSelectionTimeoutMS: 10000 });
    console.log(`Connected to MongoDB Atlas (Database: ${mongoose.connection.name})`);

    await RiskZone.deleteMany({});
    console.log('Cleared old risk zones');

    const docs = SAMPLE_ZONES.map((z, idx) => ({
      id: `zone-mb-${idx + 1}`,
      name: z.name,
      policeStation: z.policeStation,
      location: { type: 'Point', coordinates: [z.lng, z.lat] },
      radiusMeters: z.radiusMeters,
      crimeData: z.crimeData,
      surroundings: z.surroundings,
      source: z.source,
      sourceYear: z.sourceYear,
      verified: false,
    }));

    const inserted = await RiskZone.insertMany(docs);
    console.log(`Seeded ${inserted.length} SAMPLE risk zones into MongoDB Atlas.`);
    process.exit(0);
  } catch (err) {
    console.error('Seeding error:', err);
    process.exit(1);
  }
}

seed();
