import { RawZone } from '../logic/riskEngine';

// SAMPLE DATA – used only when USE_MOCK is on (see src/config.ts).
// These are the same 8 sample Mumbai zones as backend-api/database/seed_risk_zones.js.
// The numbers are illustrative, not verified police statistics; the app labels them "Sample data".
export const SAMPLE_ZONES: RawZone[] = [
  {
    id: 'zone-mb-1',
    name: 'Dadar Station Commercial Corridor',
    policeStation: 'Dadar Police Station',
    center: { latitude: 19.0178, longitude: 72.8478 },
    radiusMeters: 550,
    crimeData: { womenCrimes: 38, theftRobbery: 45, otherCrimes: 60 },
    surroundings: { poorLighting: 18, noPoliceWithin1km: 8, industrialArea: 8, narrowLanes: 12, fewLateOpenPlaces: 8 },
  },
  {
    id: 'zone-mb-2',
    name: 'Kurla West Railway Approach',
    policeStation: 'Kurla Police Station',
    center: { latitude: 19.065, longitude: 72.8794 },
    radiusMeters: 650,
    crimeData: { womenCrimes: 52, theftRobbery: 65, otherCrimes: 80 },
    surroundings: { poorLighting: 26, noPoliceWithin1km: 14, industrialArea: 16, narrowLanes: 14, fewLateOpenPlaces: 2 },
  },
  {
    id: 'zone-mb-3',
    name: 'Bandra Kurla Complex (High Security Zone)',
    policeStation: 'BKC Police Station',
    center: { latitude: 19.0607, longitude: 72.868 },
    radiusMeters: 700,
    crimeData: { womenCrimes: 8, theftRobbery: 14, otherCrimes: 25 },
    surroundings: { poorLighting: 4, noPoliceWithin1km: 5, industrialArea: 4, narrowLanes: 3, fewLateOpenPlaces: 6 },
  },
  {
    id: 'zone-mb-4',
    name: 'Lower Parel Transit Hub',
    policeStation: 'N M Joshi Marg Police Station',
    center: { latitude: 19.0004, longitude: 72.8305 },
    radiusMeters: 500,
    crimeData: { womenCrimes: 24, theftRobbery: 30, otherCrimes: 40 },
    surroundings: { poorLighting: 12, noPoliceWithin1km: 6, industrialArea: 8, narrowLanes: 8, fewLateOpenPlaces: 6 },
  },
  {
    id: 'zone-mb-5',
    name: 'Marine Drive Promenade (Illuminated Arterial)',
    policeStation: 'Marine Drive Police Station',
    center: { latitude: 18.9432, longitude: 72.823 },
    radiusMeters: 600,
    crimeData: { womenCrimes: 6, theftRobbery: 10, otherCrimes: 18 },
    surroundings: { poorLighting: 2, noPoliceWithin1km: 4, industrialArea: 2, narrowLanes: 2, fewLateOpenPlaces: 8 },
  },
  {
    id: 'zone-mb-6',
    name: 'Mankhurd Station Cluster',
    policeStation: 'Mankhurd Police Station',
    center: { latitude: 19.0486, longitude: 72.9393 },
    radiusMeters: 600,
    crimeData: { womenCrimes: 48, theftRobbery: 58, otherCrimes: 70 },
    surroundings: { poorLighting: 24, noPoliceWithin1km: 18, industrialArea: 14, narrowLanes: 12, fewLateOpenPlaces: 2 },
  },
  {
    id: 'zone-mb-7',
    name: 'Andheri East Industrial Belt',
    policeStation: 'MIDC Police Station',
    center: { latitude: 19.1176, longitude: 72.8631 },
    radiusMeters: 550,
    crimeData: { womenCrimes: 36, theftRobbery: 42, otherCrimes: 55 },
    surroundings: { poorLighting: 20, noPoliceWithin1km: 12, industrialArea: 18, narrowLanes: 10, fewLateOpenPlaces: 2 },
  },
  {
    id: 'zone-mb-8',
    name: 'Sion Circle & Transit Junction',
    policeStation: 'Sion Police Station',
    center: { latitude: 19.039, longitude: 72.8619 },
    radiusMeters: 450,
    crimeData: { womenCrimes: 28, theftRobbery: 35, otherCrimes: 45 },
    surroundings: { poorLighting: 14, noPoliceWithin1km: 8, industrialArea: 8, narrowLanes: 10, fewLateOpenPlaces: 8 },
  },
];
