const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

// Stub AsyncStorage in require.cache before loading mobile alertHistoryService.ts
const memoryStorage = new Map();
const asyncStoragePath = require.resolve(
  path.resolve(__dirname, '../../../mobile/node_modules/@react-native-async-storage/async-storage')
);
require.cache[asyncStoragePath] = {
  id: asyncStoragePath,
  filename: asyncStoragePath,
  loaded: true,
  exports: {
    __esModule: true,
    default: {
      getItem: async k => (memoryStorage.has(k) ? memoryStorage.get(k) : null),
      setItem: async (k, v) => {
        memoryStorage.set(k, v);
      },
      multiRemove: async keys => {
        for (const k of keys) memoryStorage.delete(k);
      },
    },
  },
};

const alertService = require(path.resolve(__dirname, '../../../mobile/src/services/alertHistoryService.ts'));

function makeZone(overrides = {}) {
  return {
    id: 'zone-real-1',
    name: 'Test Junction',
    center: { latitude: 19.076, longitude: 72.8777 },
    radiusMeters: 500,
    weightedCrime: 100,
    cityAverageW: 50,
    crimeScore: 80,
    surroundingsScore: 70,
    baseScore: 77,
    timeFactor: 1.0,
    timePeriod: 'day',
    riskScore: 77,
    riskLevel: 'Critical',
    isSample: false,
    ...overrides,
  };
}

test('200m Risk-Zone Proximity Alerts – threshold, risk levels, sample exclusion & deduplication', async (t) => {
  t.beforeEach(async () => {
    memoryStorage.clear();
    await alertService.clearRiskAlerts();
  });

  await t.test('triggers alert within 200m of non-sample High and Critical zones', async () => {
    const userPos = { latitude: 19.0769, longitude: 72.8777 }; // ~100m north of 19.0760
    const zones = [
      makeZone({ id: 'z-crit', name: 'Critical Zone', riskLevel: 'Critical', isSample: false }),
      makeZone({
        id: 'z-high',
        name: 'High Zone',
        riskLevel: 'High',
        isSample: false,
        center: { latitude: 19.0772, longitude: 72.8777 }, // ~33m north
      }),
    ];

    const created = await alertService.recordProximityRiskAlerts(userPos, zones);
    assert.equal(created.length, 2);
    assert.ok(created.every(a => a.distanceMeters <= 200));

    const saved = await alertService.getRiskAlerts();
    assert.equal(saved.length, 2);
  });

  await t.test('skips sample zones, Low/Medium zones, and zones beyond 200m', async () => {
    const userPos = { latitude: 19.076, longitude: 72.8777 };
    const zones = [
      makeZone({ id: 'z-sample', name: 'Sample Zone', riskLevel: 'Critical', isSample: true }),
      makeZone({ id: 'z-med', name: 'Medium Zone', riskLevel: 'Medium', isSample: false }),
      makeZone({ id: 'z-low', name: 'Low Zone', riskLevel: 'Low', isSample: false }),
      makeZone({
        id: 'z-far',
        name: 'Far Critical Zone',
        riskLevel: 'Critical',
        isSample: false,
        center: { latitude: 19.08, longitude: 72.8777 }, // ~445m away
      }),
    ];

    const created = await alertService.recordProximityRiskAlerts(userPos, zones);
    assert.equal(created.length, 0);
  });

  await t.test('deduplicates repeated proximity alerts for the same zone within 30 minutes', async () => {
    const userPos = { latitude: 19.0765, longitude: 72.8777 }; // ~55m away
    const zones = [makeZone({ id: 'z-dedup', name: 'Dedup Zone', riskLevel: 'High', isSample: false })];

    const [first, second] = await Promise.all([
      alertService.recordProximityRiskAlerts(userPos, zones),
      alertService.recordProximityRiskAlerts(userPos, zones),
    ]);
    assert.equal(first.length + second.length, 1);

    const third = await alertService.recordProximityRiskAlerts(userPos, zones);
    assert.equal(third.length, 0);
  });
});
