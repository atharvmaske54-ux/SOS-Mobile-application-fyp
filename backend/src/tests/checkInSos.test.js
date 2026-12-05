const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const express = require('express');
const jwt = require('jsonwebtoken');

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-jwt-secret-for-unit-tests';

const dataStore = require('../store/dataStore');
const sosRoutes = require('../routes/sosRoutes');
const { invokeApp } = require('./_testClient');

const timersModule = require(path.resolve(__dirname, '../../../mobile/src/logic/trackingTimers.ts'));

function createSosTestApp() {
  const app = express();
  app.use(express.json());
  app.use('/api/v1/sos', sosRoutes);
  return app;
}

test('Phase 2 – Safety Check-in Timer logic and SOS integration', async (t) => {
  const testUser = {
    id: `usr-test-ci-${Date.now()}`,
    name: 'CheckIn Test User',
    email: `ci_${Date.now()}@guardianx.test`,
    role: 'user',
    phone: '+919820000010',
  };
  dataStore.push('users', testUser);
  const token = jwt.sign({ id: testUser.id, email: testUser.email, role: testUser.role }, process.env.JWT_SECRET);
  const app = createSosTestApp();

  t.after(() => {
    dataStore.delete('sosSessions', s => s.userId === testUser.id);
    dataStore.delete('alerts', a => typeof a.desc === 'string' && a.desc.includes('Check-In Test Location'));
    dataStore.delete('users', u => u.id === testUser.id);
  });

  await t.test('retains check-in durations (5, 10, 15, 30 min) and formats countdown', () => {
    assert.deepEqual([...timersModule.CHECK_IN_DURATIONS], [5, 10, 15, 30]);
    assert.equal(timersModule.formatCountdown(5 * 60 * 1000), '5:00');
    assert.equal(timersModule.formatCountdown(30_000), '0:30');
    assert.equal(timersModule.formatCountdown(500), '0:01');
    assert.equal(timersModule.formatCountdown(0), '0:00');
  });

  await t.test('triggers 30-second warning once when remaining <= 30s', () => {
    const start = 1_700_000_000_000;
    const session = {
      id: 'CHK-warn-1',
      durationMinutes: 5,
      startedAt: start,
      endTime: start + 5 * 60 * 1000,
      sosTriggered: false,
    };
    const triggeredIds = new Set();

    // At 31s remaining -> no warning
    assert.equal(
      timersModule.evaluateCheckInTick(session, triggeredIds, false, session.endTime - 31_000).action,
      'none'
    );
    // At 30s remaining -> warning
    assert.equal(
      timersModule.evaluateCheckInTick(session, triggeredIds, false, session.endTime - 30_000).action,
      'warn'
    );
    // Subsequent tick at 29s with warningFired=true -> no duplicate warning
    assert.equal(
      timersModule.evaluateCheckInTick(session, triggeredIds, true, session.endTime - 29_000).action,
      'none'
    );
  });

  await t.test('stops countdown when confirmed or cancelled (null session never triggers SOS)', () => {
    const triggeredIds = new Set();
    assert.equal(timersModule.evaluateCheckInTick(null, triggeredIds, false, Date.now()).action, 'none');
  });

  await t.test('triggers SOS once at expiry and prevents duplicate triggers', () => {
    const start = 1_700_000_000_000;
    const session = {
      id: 'CHK-dup-1',
      durationMinutes: 5,
      startedAt: start,
      endTime: start + 5 * 60 * 1000,
      sosTriggered: false,
    };
    const triggeredIds = new Set();

    // First tick at expiry
    const first = timersModule.evaluateCheckInTick(session, triggeredIds, true, session.endTime);
    assert.equal(first.action, 'trigger_sos');

    // Simulate AppContext marking triggered synchronously
    session.sosTriggered = true;
    triggeredIds.add(session.id);

    // Second tick 1s later -> must not trigger again
    const second = timersModule.evaluateCheckInTick(session, triggeredIds, true, session.endTime + 1000);
    assert.equal(second.action, 'none');

    // Rehydrated copy with same ID -> still blocked by triggeredIds
    const copy = { ...session, sosTriggered: false };
    const third = timersModule.evaluateCheckInTick(copy, triggeredIds, true, session.endTime + 2000);
    assert.equal(third.action, 'none');
  });

  await t.test('dispatches SOS through existing /api/v1/sos/trigger endpoint with latest location', async () => {
    const res = await invokeApp(app, '/api/v1/sos/trigger', {
      method: 'POST',
      token,
      body: {
        mode: 'timer_expired',
        latitude: 19.1136,
        longitude: 72.8697,
        locationAddress: 'Check-In Test Location, Andheri East, Mumbai',
        automatedSms: true,
      },
    });

    assert.equal(res.status, 201);
    assert.equal(res.json.success, true);
    assert.equal(res.json.sosSession.userId, testUser.id);
    assert.equal(res.json.sosSession.mode, 'timer_expired');
    assert.equal(res.json.sosSession.latitude, 19.1136);
    assert.equal(res.json.sosSession.longitude, 72.8697);
    assert.equal(res.json.sosSession.locationAddress, 'Check-In Test Location, Andheri East, Mumbai');
    assert.equal(res.json.sosSession.status, 'active');

    const activeRes = await invokeApp(app, '/api/v1/sos/active', { token });
    assert.equal(activeRes.status, 200);
    assert.equal(activeRes.json.hasActiveSOS, true);
    assert.equal(activeRes.json.sosSession.id, res.json.sosSession.id);
  });
});

