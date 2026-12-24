// GuardianX rule-based risk-zone scoring (no machine learning).
// mobile-app/src/logic/riskEngine.ts is a line-for-line TypeScript copy used when USE_MOCK is on;
// keep the two files in sync.

// All clock times are Indian local time, even when the server runs in UTC (e.g. on Render).
const TIME_ZONE = process.env.APP_TIMEZONE || 'Asia/Kolkata';

// Step 1 – weighted crime: crimes against women count three times, theft/robbery twice.
// W = 3 × crimes against women + 2 × theft/robbery + 1 × other crimes
function weightedCrime({ womenCrimes = 0, theftRobbery = 0, otherCrimes = 0 } = {}) {
  return 3 * womenCrimes + 2 * theftRobbery + 1 * otherCrimes;
}

// Step 2 – crime score compared with the city average: an average area scores 50,
// twice the average (or more) scores 100.
// Crime score = min(100, 50 × W / city average W)
function crimeScore(w, cityAverageW) {
  if (!(cityAverageW > 0)) return 0;
  return Math.min(100, (50 * w) / cityAverageW);
}

// Step 3 – surroundings score (0–100) from five factors, each capped at its maximum.
// A factor with no data counts as 0: we never invent data.
const SURROUNDING_LIMITS = {
  poorLighting: 30,
  noPoliceWithin1km: 25,
  industrialArea: 20,
  narrowLanes: 15,
  fewLateOpenPlaces: 10,
};

function surroundingsScore(factors = {}) {
  return Object.entries(SURROUNDING_LIMITS).reduce(
    (sum, [key, max]) => sum + Math.min(max, Math.max(0, Number(factors[key]) || 0)),
    0
  );
}

// ---- Time factor -------------------------------------------------------------

// Minutes since local midnight in TIME_ZONE.
function localMinutes(date) {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: TIME_ZONE, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(date)
    .reduce((acc, p) => ({ ...acc, [p.type]: Number(p.value) }), {});
  return parts.hour * 60 + parts.minute;
}

// Offset of TIME_ZONE from UTC in minutes on that date (IST = +330).
function timeZoneOffsetMinutes(date) {
  const utc = date.getUTCHours() * 60 + date.getUTCMinutes();
  let diff = localMinutes(date) - utc;
  if (diff < -720) diff += 1440;
  if (diff > 840) diff -= 1440;
  return diff;
}

// Sunset in local minutes after midnight, using the standard NOAA solar equations.
// Sunset changes through the year (about 18:00–19:15 in Mumbai), so it is calculated, not fixed.
function sunsetLocalMinutes(date, latitude, longitude) {
  const rad = Math.PI / 180;
  const startOfYear = Date.UTC(date.getUTCFullYear(), 0, 1);
  const dayOfYear = Math.floor((date.getTime() - startOfYear) / 86400000) + 1;
  const g = ((2 * Math.PI) / 365) * (dayOfYear - 1); // fractional year (radians)

  const eqTime =
    229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
  const decl =
    0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g) -
    0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);

  const cosHourAngle = Math.cos(90.833 * rad) / (Math.cos(latitude * rad) * Math.cos(decl)) - Math.tan(latitude * rad) * Math.tan(decl);
  const hourAngle = Math.acos(Math.min(1, Math.max(-1, cosHourAngle))) / rad; // degrees

  const sunsetUtc = 720 - 4 * (longitude - hourAngle) - eqTime;
  return (sunsetUtc + timeZoneOffsetMinutes(date) + 1440) % 1440;
}

const NIGHT_START = 21 * 60; // 21:00
const NIGHT_END = 5 * 60; // 05:00

// Step 4 – time of day: day ×1.0, sunset–21:00 ×1.15, 21:00–05:00 ×1.3.
function timeFactor(date, location) {
  const now = localMinutes(date);
  const sunset = Math.round(sunsetLocalMinutes(date, location.latitude, location.longitude));
  if (now >= NIGHT_START || now < NIGHT_END) return { factor: 1.3, period: 'night', sunsetMinutes: sunset };
  if (now >= sunset) return { factor: 1.15, period: 'evening', sunsetMinutes: sunset };
  return { factor: 1.0, period: 'day', sunsetMinutes: sunset };
}

// Step 5 – combine: Risk score = 0.7 × crime + 0.3 × surroundings, × time factor, capped at 100.
function baseRiskScore(crime, surroundings) {
  return 0.7 * crime + 0.3 * surroundings;
}

// Step 6 – levels: 0–34 Low, 35–59 Medium, 60–74 High, 75–100 Critical.
function riskLevel(score) {
  if (score >= 75) return 'Critical';
  if (score >= 60) return 'High';
  if (score >= 35) return 'Medium';
  return 'Low';
}

// Step 6b – RELATIVE levels (used by the app since Dec 2026).
// Fixed bands painted most of Mumbai High/Critical, which is not useful for a user. Instead
// each zone is compared with all the other zones (percentiles), after the time factor:
//   Low = lowest 40%, Medium = next 35%, High = next 15%, Critical = top 10%.
// The cut-off scores are worked out separately for day, evening and night and cached
// (see zoneService.js), so they are recalculated only when the zones are imported again.
// Zones with exactly the same score always get the same level, so the real counts can be
// slightly different from 40/35/15/10.
const PERCENTILE_BANDS = { Medium: 0.4, High: 0.75, Critical: 0.9 }; // where each level starts
const TIME_FACTORS = { day: 1.0, evening: 1.15, night: 1.3 };
// Percentiles need a real set of zones; with fewer than this the fixed bands above are used.
const MIN_ZONES_FOR_PERCENTILES = 10;

// The lowest score that counts as Medium, High and Critical in this list of scores.
// Ties go to the calmer level: a zone must score HIGHER than the last zone of the level below.
function percentileCutoffs(scores) {
  const sorted = [...scores].sort((a, b) => a - b);
  const startOf = share => sorted[Math.max(0, Math.ceil(share * sorted.length) - 1)] + 1; // scores are whole numbers
  return { Medium: startOf(PERCENTILE_BANDS.Medium), High: startOf(PERCENTILE_BANDS.High), Critical: startOf(PERCENTILE_BANDS.Critical) };
}

function levelFromCutoffs(score, cutoffs) {
  if (score >= cutoffs.Critical) return 'Critical';
  if (score >= cutoffs.High) return 'High';
  if (score >= cutoffs.Medium) return 'Medium';
  return 'Low';
}

// Cut-offs for each time of day, from the zones' base scores (before the time factor).
// Each period uses the score after its own time factor, exactly like the app shows it.
function periodCutoffs(baseScores) {
  return Object.fromEntries(
    Object.entries(TIME_FACTORS).map(([period, factor]) => [
      period,
      percentileCutoffs(baseScores.map(b => Math.round(Math.min(100, b * factor)))),
    ])
  );
}

// Gives every zone its relative level. `cutoffs` = periodCutoffs(...) for the same zones.
function applyPercentileLevels(zones, cutoffs) {
  if (zones.length < MIN_ZONES_FOR_PERCENTILES || !cutoffs) return zones;
  return zones.map(z => ({ ...z, riskLevel: levelFromCutoffs(z.riskScore, cutoffs[z.timePeriod] || cutoffs.day) }));
}

// How many zones are in each level, e.g. { Low: 40, Medium: 35, High: 14, Critical: 10 }.
function countLevels(zones) {
  const counts = { Low: 0, Medium: 0, High: 0, Critical: 0 };
  zones.forEach(z => { counts[z.riskLevel] += 1; });
  return counts;
}

// Scores every zone in one go: the city average W is the mean W of all zones given.
function scoreZones(rawZones, date = new Date()) {
  const ws = rawZones.map(z => weightedCrime(z.crimeData));
  const cityAverageW = ws.length ? ws.reduce((a, b) => a + b, 0) / ws.length : 0;

  return rawZones.map((z, i) => {
    const crime = crimeScore(ws[i], cityAverageW);
    const surroundings = surroundingsScore(z.surroundings);
    const base = baseRiskScore(crime, surroundings);
    const time = timeFactor(date, z.center);
    // Rounded before choosing the level so the number shown always matches the level shown.
    const score = Math.round(Math.min(100, base * time.factor));
    return {
      id: z.id,
      name: z.name,
      center: z.center,
      radiusMeters: z.radiusMeters,
      policeStation: z.policeStation,
      weightedCrime: ws[i],
      cityAverageW: Math.round(cityAverageW),
      crimeScore: Math.round(crime),
      surroundingsScore: Math.round(surroundings),
      // Before the time factor; route risk multiplies this by the time factor itself.
      baseScore: Math.round(base),
      timeFactor: time.factor,
      timePeriod: time.period,
      riskScore: score,
      riskLevel: riskLevel(score),
      source: z.source,
      isSample: z.isSample !== false,
    };
  });
}

// =====================================================================================
// Real-data scoring (used by scripts/importZones.js). Every input comes from a file in
// data/crime or data/osm; these functions only do the arithmetic.
// =====================================================================================

// (b) City trend factor T = this year's weighted crime (year to date) divided by the same
// period last year, kept between 0.8 and 1.2 so one unusual year cannot swing every zone too far.
function trendFactor(currentW, previousW) {
  if (!(previousW > 0)) return 1;
  return Math.min(1.2, Math.max(0.8, currentW / previousW));
}

// (c) Police-station zones. A region's weighted crime is shared equally by its police stations,
// then compared with the average region:
//   crime = min(100, 50 × (W_region / stations_in_region) / average) × T   (capped at 100)
// regions: [{ region, w, stations }]  ->  { [region]: { perStation, average, crime } }
function regionCrimeScores(regions, T = 1) {
  const perStation = regions.map(r => r.w / r.stations);
  const average = perStation.reduce((a, b) => a + b, 0) / perStation.length;
  return Object.fromEntries(
    regions.map((r, i) => [r.region, {
      perStation: perStation[i],
      average,
      crime: Math.min(100, Math.min(100, (50 * perStation[i]) / average) * T),
    }])
  );
}

// (c) Railway-station zones: W of each station = average of its latest two years, compared with
// the average station:   crime = min(100, 50 × W_station / average W of all stations) × T
// stations: [{ station, w }]  ->  { [station]: { w, average, crime } }
function railwayCrimeScores(stations, T = 1) {
  const average = stations.reduce((a, s) => a + s.w, 0) / stations.length;
  return Object.fromEntries(
    stations.map(s => [s.station, { w: s.w, average, crime: Math.min(100, Math.min(100, (50 * s.w) / average) * T) }])
  );
}

// (d) Surroundings, each factor measured inside the zone's circle (see importZones.js):
//   lighting:   share of road length NOT lit (lit=no counts fully, no lit tag counts as half)
//   police:     number of police points within 1 km of the zone centre
//   industrial: share of the zone's area that is industrial land
//   narrow:     share of road length that is not a main road
//   lateOpen:   number of places open 24/7 or after 22:00
function surroundingsFactors({ unlitShare, policeWithin1km, industrialShare, narrowShare, lateOpenCount }) {
  const clamp01 = x => Math.min(1, Math.max(0, Number(x) || 0));
  return {
    poorLighting: 30 * clamp01(unlitShare),
    noPoliceWithin1km: 25 * clamp01((3 - policeWithin1km) / 3), // 0 police -> 25, 3 or more -> 0
    industrialArea: 20 * clamp01(industrialShare),
    narrowLanes: 15 * clamp01(narrowShare),
    fewLateOpenPlaces: 10 * clamp01((20 - lateOpenCount) / 20), // none -> 10, 20 or more -> 0
  };
}

// (h) Optional local adjustment from news reports: +5 per incident in the last 24 months, at most +15.
function newsAdjustment(incidentDates, today = new Date()) {
  const cutoff = new Date(today);
  cutoff.setMonth(cutoff.getMonth() - 24);
  const recent = incidentDates.filter(d => d >= cutoff && d <= today).length;
  return Math.min(15, 5 * recent);
}

// Short reason shown in the zone popup, e.g. "High crime region + poorly lit roads".
// A surroundings factor is mentioned when it reaches at least 60% of its maximum.
function zoneReason({ type, crimeScore: crime, factors, newsPoints = 0 }) {
  const place = type === 'railway_station' ? 'station' : 'region';
  const parts = [crime >= 60 ? `High crime ${place}` : crime >= 35 ? `Average crime ${place}` : `Low crime ${place}`];
  const labels = {
    poorLighting: 'poorly lit roads',
    noPoliceWithin1km: 'few police posts within 1 km',
    industrialArea: 'industrial area',
    narrowLanes: 'mostly narrow lanes',
    fewLateOpenPlaces: 'few places open late',
  };
  for (const [key, label] of Object.entries(labels)) {
    if (factors[key] >= 0.6 * SURROUNDING_LIMITS[key]) parts.push(label);
  }
  if (newsPoints > 0) parts.push('recent news reports');
  return parts.join(' + ');
}

// Zones imported from real data already carry their crime, surroundings and base risk score.
// At request time we only apply the time factor (it depends on the current time).
function applyTimeToStoredZones(zones, date = new Date()) {
  return zones.map(z => {
    const time = timeFactor(date, z.center);
    const score = Math.round(Math.min(100, z.baseScore * time.factor));
    return { ...z, timeFactor: time.factor, timePeriod: time.period, riskScore: score, riskLevel: riskLevel(score) };
  });
}

module.exports = {
  weightedCrime,
  crimeScore,
  surroundingsScore,
  sunsetLocalMinutes,
  timeFactor,
  baseRiskScore,
  riskLevel,
  scoreZones,
  SURROUNDING_LIMITS,
  trendFactor,
  regionCrimeScores,
  railwayCrimeScores,
  surroundingsFactors,
  newsAdjustment,
  zoneReason,
  applyTimeToStoredZones,
  PERCENTILE_BANDS,
  TIME_FACTORS,
  MIN_ZONES_FOR_PERCENTILES,
  percentileCutoffs,
  levelFromCutoffs,
  periodCutoffs,
  applyPercentileLevels,
  countLevels,
};
