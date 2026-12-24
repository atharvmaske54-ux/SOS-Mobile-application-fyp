// Percentile levels, Safe Spots and the coloured route segments.
const test = require('node:test');
const assert = require('node:assert/strict');
const R = require('../services/riskScoring');
const { routeInsights } = require('../services/routeInsights');
const { allSafeSpots } = require('../services/safeSpots');
const { scoreStoredDocs } = require('../services/zoneService');

test('percentile levels: 40% Low, 35% Medium, 15% High, 10% Critical', () => {
  const base = Array.from({ length: 20 }, (_, i) => 30 + i * 2); // 20 different scores
  const cut = R.periodCutoffs(base);
  for (const [period, factor] of Object.entries(R.TIME_FACTORS)) {
    const zones = base.map(b => ({ riskLevel: R.levelFromCutoffs(Math.round(Math.min(100, b * factor)), cut[period]) }));
    assert.deepEqual(R.countLevels(zones), { Low: 8, Medium: 7, High: 3, Critical: 2 }, period);
  }
  assert.notDeepEqual(cut.day, cut.night); // cached separately
});

test('percentile levels: equal scores always share the calmer level', () => {
  const cut = R.percentileCutoffs(Array(20).fill(90));
  assert.equal(R.levelFromCutoffs(90, cut), 'Low');
});

test('cut-offs are recalculated when the zones change (new import)', () => {
  const docs = scores => scores.map((b, i) => ({
    zoneId: `Z${i}`, name: `Z${i}`, scoringVersion: 2, verified: true, radiusMeters: 500,
    location: { type: 'Point', coordinates: [72.83, 18.92] }, baseRiskScore: b,
  }));
  const noon = new Date('2026-11-02T12:00:00+05:30');
  const levelOf50 = scores => scoreStoredDocs(docs(scores), noon).find(z => z.riskScore === 50).riskLevel;
  assert.equal(levelOf50([50, 60, 61, 62, 63, 64, 65, 66, 67, 68]), 'Low');
  // Same number of zones AND the same total (626), but 50 is now the highest score's neighbour.
  assert.equal(levelOf50([50, 10, 11, 12, 13, 14, 15, 16, 17, 468]), 'High');
});

// A straight 3 km road going north, with a care zone in the middle and a Medium zone at the end.
const at = metres => ({ latitude: 19 + metres / 111195, longitude: 72.85 });
const zone = (id, name, metres, radiusMeters, riskLevel) => ({ id, name, center: at(metres), radiusMeters, riskLevel, riskScore: 70 });
const path = [at(0), at(3000)];

test('route is split into coloured segments that join up', () => {
  const r = routeInsights(path, [zone('a', 'Kurla Police Station', 1000, 200, 'High'), zone('b', 'Sion Police Station', 2800, 200, 'Medium')], []);
  assert.deepEqual(r.segments.map(s => s.band), ['safe', 'care', 'safe', 'alert']);
  r.segments.slice(1).forEach((s, i) => assert.deepEqual(s.coordinates[0], r.segments[i].coordinates.at(-1)));
  assert.match(r.summary, /^Mostly safe · 1 take-care stretch near Kurla \((3|4)\d0 m\)$/);
});

test('"Mostly safe" is not claimed when most of the route needs care', () => {
  const r = routeInsights(path, [zone('a', 'Kurla', 1500, 1200, 'Critical')], []);
  assert.match(r.summary, /^Take care on much of this route/);
  assert.equal(routeInsights(path, [zone('a', 'Sion', 1500, 2000, 'Low')], []).summary, 'Mostly safe · no take-care stretches');
  // Outside every zone there is no data, so nothing is claimed.
  assert.match(routeInsights(path, [], []).summary, /^No safety data/);
});

test('tip names a police station only when it is really ahead and within 500 m', () => {
  const zones = [zone('a', 'Kurla', 1000, 200, 'High')];
  const police = metres => ({ id: 'p', type: 'police', label: 'Police station', name: 'P', ...at(metres) });
  const ahead = routeInsights(path, zones, [police(1200)]);
  assert.match(ahead.stretches[0].tip, /^Stay on the main road · Police station \d+ m ahead$/);
  assert.equal(ahead.policeNearby.length, 1);
  assert.doesNotMatch(routeInsights(path, zones, [police(300)]).stretches[0].tip, /Police/); // already passed
  assert.equal(routeInsights(path, zones, [{ ...police(1200), longitude: 72.86 }]).policeNearby.length, 0); // ~1 km away
});

test('wording stays calm: never "danger"', () => {
  const r = routeInsights(path, [zone('a', 'Kurla', 1500, 1200, 'Critical')], []);
  assert.doesNotMatch(JSON.stringify(r), /danger/i);
});

test('safe spots: police and hospitals across the whole of Mumbai, no shops', () => {
  assert.deepEqual([...new Set(allSafeSpots.map(s => s.type))].sort(), ['hospital', 'police']);
  assert.equal(new Set(allSafeSpots.map(s => s.id)).size, allSafeSpots.length);
  // South Mumbai, Andheri, Borivali, Mulund, Mankhurd: each has both within about 3 km.
  for (const [lat, lng] of [[18.94, 72.83], [19.119, 72.846], [19.229, 72.857], [19.172, 72.956], [19.048, 72.932]]) {
    for (const type of ['police', 'hospital']) {
      assert.ok(allSafeSpots.some(s => s.type === type && Math.abs(s.latitude - lat) < 0.03 && Math.abs(s.longitude - lng) < 0.03), `${type} near ${lat},${lng}`);
    }
  }
});
