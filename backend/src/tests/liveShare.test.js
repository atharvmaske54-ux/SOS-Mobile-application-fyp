const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const jwt = require('jsonwebtoken');

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-jwt-secret-for-unit-tests';

const dataStore = require('../store/dataStore');
const locationShareRoutes = require('../routes/locationShareRoutes');
const locationShareController = require('../controllers/locationShareController');
const { invokeApp } = require('./_testClient');

function createTestApp() {
  const app = express();
  app.use(express.json());
  app.use('/api/v1/live-share', locationShareRoutes);
  app.get('/track/:token', locationShareController.renderTrackingPage);
  return app;
}

test('Phase 1 – Live Location Sharing end-to-end', async (t) => {
  const testUserA = {
    id: `usr-test-ls-a-${Date.now()}`,
    name: 'Test User A',
    email: `ls_a_${Date.now()}@guardianx.test`,
    role: 'user',
    phone: '+919820000001',
  };
  const testUserB = {
    id: `usr-test-ls-b-${Date.now()}`,
    name: 'Test User B',
    email: `ls_b_${Date.now()}@guardianx.test`,
    role: 'user',
    phone: '+919820000002',
  };

  dataStore.push('users', testUserA);
  dataStore.push('users', testUserB);

  const tokenA = jwt.sign({ id: testUserA.id, email: testUserA.email, role: testUserA.role }, process.env.JWT_SECRET);
  const tokenB = jwt.sign({ id: testUserB.id, email: testUserB.email, role: testUserB.role }, process.env.JWT_SECRET);

  const app = createTestApp();

  t.after(() => {
    dataStore.delete('liveShares', s => s.userId === testUserA.id || s.userId === testUserB.id);
    dataStore.delete('users', u => u.id === testUserA.id || u.id === testUserB.id);
  });

  await t.test('rejects unauthenticated requests', async () => {
    const res = await invokeApp(app, '/api/v1/live-share/start', {
      method: 'POST',
      body: { durationMinutes: 15, latitude: 19.076, longitude: 72.8777 },
    });
    assert.equal(res.status, 401);
  });

  await t.test('rejects invalid durations and missing/invalid GPS coordinates', async () => {
    const badDur = await invokeApp(app, '/api/v1/live-share/start', {
      method: 'POST',
      token: tokenA,
      body: { durationMinutes: 480, latitude: 19.076, longitude: 72.8777 },
    });
    assert.equal(badDur.status, 400);

    const badCoords = await invokeApp(app, '/api/v1/live-share/start', {
      method: 'POST',
      token: tokenA,
      body: { durationMinutes: 15 },
    });
    assert.equal(badCoords.status, 400);
  });

  await t.test('supports all three durations (15, 30, 60 min) and associates session with user', async () => {
    for (const duration of [15, 30, 60]) {
      const res = await invokeApp(app, '/api/v1/live-share/start', {
        method: 'POST',
        token: tokenA,
        body: { durationMinutes: duration, latitude: 19.076, longitude: 72.8777, accuracy: 8.5 },
      });
      assert.equal(res.status, 201);
      assert.equal(res.json.success, true);
      assert.equal(res.json.session.userId, testUserA.id);
      assert.equal(res.json.session.durationMinutes, duration);
      assert.equal(res.json.session.status, 'active');
      assert.ok(res.json.session.trackingUrl.includes('/track/'));

      const deltaMs = new Date(res.json.session.expiresAt).getTime() - new Date(res.json.session.startedAt).getTime();
      assert.equal(deltaMs, duration * 60 * 1000);
    }

    // User B should not see User A's active session
    const activeB = await invokeApp(app, '/api/v1/live-share/active', { token: tokenB });
    assert.equal(activeB.status, 200);
    assert.equal(activeB.json.hasActiveSession, false);
  });

  await t.test('updates actual GPS coordinates and reflects them on public tracking link', async () => {
    const startRes = await invokeApp(app, '/api/v1/live-share/start', {
      method: 'POST',
      token: tokenA,
      body: { durationMinutes: 30, latitude: 19.076, longitude: 72.8777 },
    });
    const session = startRes.json.session;

    const updateRes = await invokeApp(app, '/api/v1/live-share/update', {
      method: 'POST',
      token: tokenA,
      body: { sessionId: session.id, latitude: 19.0825, longitude: 72.8812, accuracy: 5 },
    });
    assert.equal(updateRes.status, 200);
    assert.equal(updateRes.json.session.lastLocation.latitude, 19.0825);
    assert.equal(updateRes.json.session.lastLocation.longitude, 72.8812);
    assert.equal(updateRes.json.session.locationHistory.length, 2);

    const trackJson = await invokeApp(app, `/api/v1/live-share/track/${session.shareToken}`);
    assert.equal(trackJson.status, 200);
    assert.equal(trackJson.json.active, true);
    assert.equal(trackJson.json.session.lastLocation.latitude, 19.0825);
    assert.equal(trackJson.json.session.lastLocation.longitude, 72.8812);

    const trackHtml = await invokeApp(app, `/track/${session.shareToken}`);
    assert.equal(trackHtml.status, 200);
    assert.match(trackHtml.text, /19\.082500/);
  });

  await t.test('manual stop invalidates session and rejects further tracking or updates', async () => {
    const startRes = await invokeApp(app, '/api/v1/live-share/start', {
      method: 'POST',
      token: tokenA,
      body: { durationMinutes: 15, latitude: 19.076, longitude: 72.8777 },
    });
    const session = startRes.json.session;

    const stopRes = await invokeApp(app, '/api/v1/live-share/stop', {
      method: 'POST',
      token: tokenA,
      body: { sessionId: session.id },
    });
    assert.equal(stopRes.status, 200);
    assert.equal(stopRes.json.session.status, 'stopped');

    const activeAfter = await invokeApp(app, '/api/v1/live-share/active', { token: tokenA });
    assert.equal(activeAfter.json.hasActiveSession, false);

    const trackAfter = await invokeApp(app, `/api/v1/live-share/track/${session.shareToken}`);
    assert.equal(trackAfter.status, 410);
    assert.equal(trackAfter.json.active, false);

    const updateAfter = await invokeApp(app, '/api/v1/live-share/update', {
      method: 'POST',
      token: tokenA,
      body: { sessionId: session.id, latitude: 19.09, longitude: 72.89 },
    });
    assert.equal(updateAfter.status, 410);
  });

  await t.test('automatic expiry invalidates session and rejects updates/tracking', async () => {
    const startRes = await invokeApp(app, '/api/v1/live-share/start', {
      method: 'POST',
      token: tokenA,
      body: { durationMinutes: 60, latitude: 19.076, longitude: 72.8777 },
    });
    const session = startRes.json.session;

    // Simulate clock passing expiresAt
    dataStore.update(
      'liveShares',
      s => s.id === session.id,
      s => ({ ...s, expiresAt: new Date(Date.now() - 1000).toISOString() })
    );

    const activeRes = await invokeApp(app, '/api/v1/live-share/active', { token: tokenA });
    assert.equal(activeRes.status, 200);
    assert.equal(activeRes.json.hasActiveSession, false);

    const trackRes = await invokeApp(app, `/api/v1/live-share/track/${session.shareToken}`);
    assert.equal(trackRes.status, 410);
    assert.equal(trackRes.json.status, 'expired');

    const updateRes = await invokeApp(app, '/api/v1/live-share/update', {
      method: 'POST',
      token: tokenA,
      body: { sessionId: session.id, latitude: 19.09, longitude: 72.89 },
    });
    assert.equal(updateRes.status, 410);
  });
});
