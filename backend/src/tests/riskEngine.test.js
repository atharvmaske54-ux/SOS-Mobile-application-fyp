// Run with: npm test   (uses Node's built-in test runner, no extra library)
const test = require('node:test');
const assert = require('node:assert/strict');
const R = require('../services/riskScoring');
const { samplePoints, evaluateRoute, rankRoutes, distanceMeters } = require('../services/safeRouting');

const MUMBAI = { latitude: 19.076, longitude: 72.8777 };
// Builds a Date for a given Indian local time (IST = UTC+05:30).
const ist = (iso) => new Date(`${iso}+05:30`);

test('weighted crime W = 3×women + 2×theft + 1×other', () => {
  assert.equal(R.weightedCrime({ womenCrimes: 38, theftRobbery: 45, otherCrimes: 60 }), 264);
  assert.equal(R.weightedCrime({}), 0);
});

test('crime score = min(100, 50 × W / city average)', () => {
  assert.equal(R.crimeScore(200, 200), 50);
  assert.equal(R.crimeScore(400, 200), 100);
  assert.equal(R.crimeScore(900, 200), 100); // capped
  assert.equal(R.crimeScore(100, 0), 0); // no city data
});

test('surroundings: each factor capped, missing factors count as 0', () => {
  assert.equal(R.surroundingsScore({}), 0);
  assert.equal(R.surroundingsScore({ poorLighting: 50 }), 30);
  assert.equal(
    R.surroundingsScore({ poorLighting: 99, noPoliceWithin1km: 99, industrialArea: 99, narrowLanes: 99, fewLateOpenPlaces: 99 }),
    100
  );
});

test('risk levels: 0–34 Low, 35–59 Medium, 60–74 High, 75–100 Critical', () => {
  assert.deepEqual([0, 34, 35, 59, 60, 74, 75, 100].map(R.riskLevel), ['Low', 'Low', 'Medium', 'Medium', 'High', 'High', 'Critical', 'Critical']);
});

test('sunset in Mumbai is calculated for the date', () => {
  const nov = R.sunsetLocalMinutes(ist('2026-11-02T12:00:00'), MUMBAI.latitude, MUMBAI.longitude);
  const jun = R.sunsetLocalMinutes(ist('2026-06-21T12:00:00'), MUMBAI.latitude, MUMBAI.longitude);
  assert.ok(nov > 17 * 60 + 55 && nov < 18 * 60 + 20, `November sunset was ${nov}`);
  assert.ok(jun > 19 * 60 + 5 && jun < 19 * 60 + 25, `June sunset was ${jun}`);
});

test('time factor: day ×1.0, sunset–21:00 ×1.15, 21:00–05:00 ×1.3 (Indian time)', () => {
  const f = (t) => R.timeFactor(ist(`2026-11-02T${t}`), MUMBAI).factor;
  assert.equal(f('12:00:00'), 1.0);
  assert.equal(f('17:30:00'), 1.0);
  assert.equal(f('19:30:00'), 1.15);
  assert.equal(f('20:59:00'), 1.15);
  assert.equal(f('21:00:00'), 1.3);
  assert.equal(f('04:59:00'), 1.3);
  assert.equal(f('05:00:00'), 1.0);
});

test('zone score = (0.7 × crime + 0.3 × surroundings) × time factor, capped at 100', () => {
  const zone = (id, w, s) => ({
    id,
    name: id,
    center: MUMBAI,
    radiusMeters: 500,
    crimeData: { womenCrimes: w },
    surroundings: { poorLighting: s },
  });
  // W: 30 and 90 → city average 60 → crime scores 25 and 75.
  const [a, b] = R.scoreZones([zone('a', 10, 10), zone('b', 30, 30)], ist('2026-11-02T12:00:00'));
  assert.equal(a.crimeScore, 25);
  assert.equal(a.riskScore, Math.round(0.7 * 25 + 0.3 * 10)); // 21 → Low
  assert.equal(a.riskLevel, 'Low');
  assert.equal(b.riskScore, Math.round(0.7 * 75 + 0.3 * 30)); // 62 → High
  assert.equal(b.riskLevel, 'High');

  const [, night] = R.scoreZones([zone('a', 10, 10), zone('b', 30, 30)], ist('2026-11-02T23:00:00'));
  assert.equal(night.riskScore, Math.round(61.5 * 1.3)); // 80 → Critical
  assert.equal(night.riskLevel, 'Critical');
});

test('route is sampled about every 75 m', () => {
  const start = { latitude: 19.0, longitude: 72.8 };
  const end = { latitude: 19.009, longitude: 72.8 }; // ~1 km north
  const points = samplePoints([start, end]);
  const gaps = points.slice(1).map((p, i) => distanceMeters(points[i], p));
  assert.ok(Math.max(...gaps) <= 75.01);
  assert.ok(points.length >= 13);
});

test('a zone crossed many times is counted once', () => {
  const zone = { id: 'z', name: 'Z', center: { latitude: 19.0045, longitude: 72.8 }, radiusMeters: 300, baseScore: 50, timeFactor: 1.3, riskLevel: 'High', riskScore: 65 };
  const path = [{ latitude: 19.0, longitude: 72.8 }, { latitude: 19.009, longitude: 72.8 }, { latitude: 19.0, longitude: 72.8 }];
  const result = evaluateRoute(path, [zone]);
  assert.equal(result.zonesCrossed.length, 1);
  assert.equal(result.routeRisk, 65); // 50 × 1.3
});

test('labels: Safest = lowest risk, Fastest = lowest time, Recommended = 0.7/0.3 balance', () => {
  const route = (id, routeRisk, durationMin) => ({ id, routeRisk, durationMin, zonesCrossed: [], coordinates: [] });
  const ranked = rankRoutes([route('A', 200, 10), route('B', 50, 15), route('C', 100, 11)]);
  const labelsOf = (id) => ranked.find((r) => r.id === id).labels;
  assert.deepEqual(labelsOf('B'), ['Safest']);
  assert.deepEqual(labelsOf('A'), ['Fastest']);
  // C: 0.7 × 0.333 + 0.3 × 0.2 = 0.293, lower than B's 0.3 and A's 0.7.
  assert.deepEqual(labelsOf('C'), ['Recommended']);
});

test('explanations name the right route as safest and fastest', () => {
  const route = (id, routeRisk, durationMin) => ({ id, routeRisk, durationMin, zonesCrossed: [], coordinates: [] });
  const ranked = rankRoutes([route('A', 200, 10), route('B', 50, 15)]);
  assert.match(ranked.find((r) => r.id === 'A').explanation, /Quickest option/);
  assert.match(ranked.find((r) => r.id === 'B').explanation, /Lowest risk of the 2 routes checked/);
  assert.match(ranked.find((r) => r.id === 'B').explanation, /About 5 min longer/);
});

test('a single route gets all three labels', () => {
  const [only] = rankRoutes([{ id: 'X', routeRisk: 40, durationMin: 12, zonesCrossed: [], coordinates: [] }]);
  assert.deepEqual(only.labels, ['Safest', 'Fastest', 'Recommended']);
  assert.match(only.explanation, /only route/);
});
