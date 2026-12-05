const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const express = require('express');
const jwt = require('jsonwebtoken');

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-jwt-secret-for-unit-tests';

const dataStore = require('../store/dataStore');
const companionRoutes = require('../routes/companionRoutes');
const { invokeApp } = require('./_testClient');

const timersModule = require(path.resolve(__dirname, '../../../mobile/src/logic/trackingTimers.ts'));

function createJourneyTestApp() {
  const app = express();
  app.use(express.json());
  app.use('/api/v1/companion', companionRoutes);
  return app;
}

test('Phase 3 – Journey Monitoring end-to-end', async (t) => {
  const userA = {
    id: `usr-test-jrn-a-${Date.now()}`,
    name: 'Journey User A',
    email: `jrn_a_${Date.now()}@guardianx.test`,
    role: 'user',
    phone: '+919820000021',
  };
  const userB = {
    id: `usr-test-jrn-b-${Date.now()}`,
    name: 'Journey User B',
    email: `jrn_b_${Date.now()}@guardianx.test`,
    role: 'user',
    phone: '+919820000022',
  };

  dataStore.push('users', userA);
  dataStore.push('users', userB);

  const tokenA = jwt.sign({ id: userA.id, email: userA.email, role: userA.role }, process.env.JWT_SECRET);
  const tokenB = jwt.sign({ id: userB.id, email: userB.email, role: userB.role }, process.env.JWT_SECRET);
  const app = createJourneyTestApp();

  t.after(() => {
    dataStore.delete('companionJourneys', j => j.userId === userA.id || j.userId === userB.id);
    dataStore.delete('users', u => u.id === userA.id || u.id === userB.id);
  });

  await t.test('starts journey without destination and omits destination in display info', async () => {
    const startRes = await invokeApp(app, '/api/v1/companion/start', {
      method: 'POST',
      token: tokenA,
      body: {
        startLocationName: 'Library Gate',
        durationMinutes: 25,
        latitude: 19.0734,
        longitude: 72.8631,
      },
    });
    assert.equal(startRes.status, 201);
    assert.equal(startRes.json.journey.status, 'active');
    assert.equal(startRes.json.journey.startLocationName, 'Library Gate');
    assert.equal(startRes.json.journey.destinationName, '');
    assert.equal(startRes.json.journey.durationMinutes, 25);

    const display = timersModule.getJourneyDisplayInfo(startRes.json.journey);
    assert.equal(display.statusLabel, 'Active');
    assert.equal(display.startLocation, 'Library Gate');
    assert.equal(display.destination, null);
  });

  await t.test('starts journey with destination, restores via /companion/status, and enforces ownership', async () => {
    const startRes = await invokeApp(app, '/api/v1/companion/start', {
      method: 'POST',
      token: tokenA,
      body: {
        startLocationName: 'Campus Main Gate',
        destinationName: 'Hostel 3',
        durationMinutes: 30,
        latitude: 19.0734,
        longitude: 72.8631,
      },
    });
    assert.equal(startRes.status, 201);
    const journey = startRes.json.journey;

    // Restoring active journey after reopening app
    const statusRes = await invokeApp(app, '/api/v1/companion/status', { token: tokenA });
    assert.equal(statusRes.status, 200);
    assert.equal(statusRes.json.hasActiveJourney, true);
    assert.equal(statusRes.json.journey.id, journey.id);
    assert.equal(statusRes.json.journey.destinationName, 'Hostel 3');

    const display = timersModule.getJourneyDisplayInfo(statusRes.json.journey);
    assert.equal(display.destination, 'Hostel 3');
    assert.equal(display.statusLabel, 'Active');

    // User B cannot complete User A's journey
    const hijackRes = await invokeApp(app, '/api/v1/companion/complete', {
      method: 'POST',
      token: tokenB,
      body: { journeyId: journey.id },
    });
    assert.equal(hijackRes.status, 404);
  });

  await t.test('extends journey timer and ends journey so completed journey is no longer active', async () => {
    const statusBefore = await invokeApp(app, '/api/v1/companion/status', { token: tokenA });
    const journeyId = statusBefore.json.journey.id;

    const extendRes = await invokeApp(app, '/api/v1/companion/check-in', {
      method: 'POST',
      token: tokenA,
      body: { journeyId, extendMinutes: 10 },
    });
    assert.equal(extendRes.status, 200);
    assert.equal(extendRes.json.journey.durationMinutes, 40);

    const endRes = await invokeApp(app, '/api/v1/companion/complete', {
      method: 'POST',
      token: tokenA,
      body: { journeyId },
    });
    assert.equal(endRes.status, 200);
    assert.equal(endRes.json.journey.status, 'completed');
    assert.ok(endRes.json.journey.completedAt);

    // Completed journey must not appear as active
    const statusAfter = await invokeApp(app, '/api/v1/companion/status', { token: tokenA });
    assert.equal(statusAfter.status, 200);
    assert.equal(statusAfter.json.hasActiveJourney, false);
    assert.equal(statusAfter.json.journey, null);

    // Banner helper returns null for completed journeys
    assert.equal(timersModule.getJourneyDisplayInfo(endRes.json.journey), null);

    // Re-completing returns 404
    const endAgain = await invokeApp(app, '/api/v1/companion/complete', {
      method: 'POST',
      token: tokenA,
      body: { journeyId },
    });
    assert.equal(endAgain.status, 404);
  });
});

