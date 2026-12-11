// Tests for the real-data scoring rules (Step 4) and for serving the imported zones.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const R = require('../services/riskScoring');
const { scoreStoredDocs } = require('../services/zoneService');

const ist = s => new Date(`${s}+05:30`);

test('trend factor T is clamped between 0.8 and 1.2', () => {
  assert.equal(R.trendFactor(110, 100), 1.1);
  assert.equal(R.trendFactor(200, 100), 1.2);
  assert.equal(R.trendFactor(10, 100), 0.8);
  assert.equal(R.trendFactor(50, 0), 1); // no previous data: no trend
});

test('region crime: W per station compared with the average region, times T, capped at 100', () => {
  const s = R.regionCrimeScores([
    { region: 'A', w: 1000, stations: 10 }, // 100 per station
    { region: 'B', w: 3000, stations: 10 }, // 300 per station  (average = 200)
  ], 1.1);
  assert.equal(s.A.average, 200);
  assert.equal(Math.round(s.A.crime), 28); // 50 x 100/200 = 25, x1.1 = 27.5
  assert.equal(s.B.crime, 82.5); // 75 x 1.1
  const capped = R.regionCrimeScores([{ region: 'A', w: 100, stations: 1 }, { region: 'B', w: 900, stations: 1 }], 1.2);
  assert.equal(capped.B.crime, 100);
});

test('railway crime: station W compared with the average station', () => {
  const s = R.railwayCrimeScores([{ station: 'X', w: 500 }, { station: 'Y', w: 1500 }], 1);
  assert.equal(s.X.crime, 25);
  assert.equal(s.Y.crime, 75);
});

test('surroundings factors follow the rule limits', () => {
  const worst = R.surroundingsFactors({ unlitShare: 1, policeWithin1km: 0, industrialShare: 1, narrowShare: 1, lateOpenCount: 0 });
  assert.equal(R.surroundingsScore(worst), 100);
  const best = R.surroundingsFactors({ unlitShare: 0, policeWithin1km: 3, industrialShare: 0, narrowShare: 0, lateOpenCount: 20 });
  assert.equal(R.surroundingsScore(best), 0);
  const mid = R.surroundingsFactors({ unlitShare: 0.5, policeWithin1km: 1, industrialShare: 0, narrowShare: 0, lateOpenCount: 10 });
  assert.equal(Math.round(mid.poorLighting), 15);
  assert.equal(Math.round(mid.noPoliceWithin1km * 10) / 10, 16.7);
  assert.equal(mid.fewLateOpenPlaces, 5);
});

test('news adjustment: +5 per incident in the last 24 months, max +15', () => {
  const today = new Date('2026-12-11');
  assert.equal(R.newsAdjustment([new Date('2026-01-01')], today), 5);
  assert.equal(R.newsAdjustment([new Date('2023-01-01')], today), 0); // too old
  assert.equal(R.newsAdjustment(Array(5).fill(new Date('2026-06-01')), today), 15);
});

test('zone reason names the main causes', () => {
  const factors = R.surroundingsFactors({ unlitShare: 0.9, policeWithin1km: 3, industrialShare: 0, narrowShare: 0, lateOpenCount: 20 });
  assert.equal(R.zoneReason({ type: 'police_station', crimeScore: 70, factors }), 'High crime region + poorly lit roads');
  assert.equal(R.zoneReason({ type: 'railway_station', crimeScore: 20, factors: R.surroundingsFactors({ policeWithin1km: 5, lateOpenCount: 30 }) }), 'Low crime station');
});

test('stored zones get the time factor at request time', () => {
  const doc = {
    zoneId: 'PS-001', name: 'Test PS', scoringVersion: 2, verified: true,
    location: { type: 'Point', coordinates: [72.83, 18.92] }, radiusMeters: 1500,
    crimeScore: 60, surroundingsScore: 40, baseRiskScore: 54, sourceLine: 'Praja Foundation (2022 data)',
  };
  const [day] = scoreStoredDocs([doc], ist('2026-11-02T12:00:00'));
  assert.equal(day.riskScore, 54);
  assert.equal(day.riskLevel, 'Medium');
  assert.equal(day.isSample, false);
  assert.equal(day.baseScore, 54);
  const [night] = scoreStoredDocs([doc], ist('2026-11-02T22:00:00'));
  assert.equal(night.timeFactor, 1.3);
  assert.equal(night.riskScore, 70); // 54 x 1.3 = 70.2
  assert.equal(night.riskLevel, 'High');
});

// Uses the real output of scripts/importZones.js when it has been run.
const scoredFile = path.join(__dirname, '..', '..', '..', 'data', 'crime', 'zones_scored.json');
test('imported zone file has every field the app needs', { skip: !fs.existsSync(scoredFile) }, () => {
  const docs = JSON.parse(fs.readFileSync(scoredFile, 'utf8'));
  const zones = scoreStoredDocs(docs, ist('2026-11-02T21:00:00'));
  assert.equal(zones.length, docs.length);
  for (const z of zones) {
    for (const key of ['id', 'name', 'center', 'radiusMeters', 'crimeScore', 'surroundingsScore', 'baseScore', 'riskScore', 'riskLevel', 'source']) {
      assert.notEqual(z[key], undefined, `${z.id} missing ${key}`);
    }
    assert.ok(z.riskScore >= 0 && z.riskScore <= 100);
    assert.equal(z.timeFactor, 1.3);
  }
  for (const d of docs) assert.ok(d.sources.length >= 2 && d.sources.every(s => s.name && s.year && s.file && s.page));
});
