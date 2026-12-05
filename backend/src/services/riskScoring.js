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
};
