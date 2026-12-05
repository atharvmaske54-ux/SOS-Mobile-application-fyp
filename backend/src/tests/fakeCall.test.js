const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const express = require('express');
const jwt = require('jsonwebtoken');

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-jwt-secret-for-unit-tests';

const dataStore = require('../store/dataStore');
const fakeCallRoutes = require('../routes/fakeCallRoutes');
const { invokeApp } = require('./_testClient');

const fakeCallLogic = require(path.resolve(__dirname, '../../../mobile/src/logic/fakeCall.ts'));

function createFakeCallTestApp() {
  const app = express();
  app.use(express.json());
  app.use('/api/v1/fake-call', fakeCallRoutes);
  app.use('/api/v1/fake-calls', fakeCallRoutes);
  return app;
}

test('Fake Call feature – logic, validation, auth, scheduling & cancellation', async (t) => {
  const suffix = Date.now();
  const studentUser = {
    id: `usr-test-fc-${suffix}`,
    name: 'FakeCall Student',
    email: `fc_${suffix}@guardianx.test`,
    role: 'user',
    phone: '+919820000021',
  };
  const authorityUser = {
    id: `usr-test-fc-auth-${suffix}`,
    name: 'College Authority',
    email: `fc_auth_${suffix}@guardianx.test`,
    role: 'college_authority',
    phone: '+919820000022',
  };
  const otherUser = {
    id: `usr-test-fc-other-${suffix}`,
    name: 'Other Student',
    email: `fc_other_${suffix}@guardianx.test`,
    role: 'user',
    phone: '+919820000023',
  };

  dataStore.push('users', studentUser);
  dataStore.push('users', authorityUser);
  dataStore.push('users', otherUser);

  const studentToken = jwt.sign({ id: studentUser.id, email: studentUser.email, role: studentUser.role }, process.env.JWT_SECRET);
  const authorityToken = jwt.sign({ id: authorityUser.id, email: authorityUser.email, role: authorityUser.role }, process.env.JWT_SECRET);
  const otherToken = jwt.sign({ id: otherUser.id, email: otherUser.email, role: otherUser.role }, process.env.JWT_SECRET);
  const app = createFakeCallTestApp();

  t.after(() => {
    dataStore.delete('fakeCalls', fc => [studentUser.id, authorityUser.id, otherUser.id].includes(fc.userId));
    dataStore.delete('users', u => [studentUser.id, authorityUser.id, otherUser.id].includes(u.id));
  });

  await t.test('pure helpers format durations, build initials, and enforce single-trigger guard', () => {
    assert.equal(fakeCallLogic.getCallerInitials('Campus Security Desk'), 'CS');
    assert.equal(fakeCallLogic.getCallerInitials('Mom'), 'MO');
    assert.equal(fakeCallLogic.formatCallDuration(65), '1:05');
    assert.equal(fakeCallLogic.formatScheduleCountdown(9_100), '0:10');

    const schedule = {
      sessionId: 'FC-UNIT-1',
      caller: fakeCallLogic.buildCustomCaller('Sister', 'Family'),
      delaySeconds: 10,
      scheduledAt: 1000,
      triggerAt: 11000,
      triggered: false,
    };
    const triggeredIds = new Set();

    assert.equal(fakeCallLogic.evaluateFakeCallSchedule(schedule, triggeredIds, 10_999), 'none');
    assert.equal(fakeCallLogic.evaluateFakeCallSchedule(schedule, triggeredIds, 11_000), 'trigger');

    triggeredIds.add(schedule.sessionId);
    assert.equal(fakeCallLogic.evaluateFakeCallSchedule(schedule, triggeredIds, 12_000), 'none');
  });

  await t.test('rejects unauthenticated requests and enforces schedule_fake_call permission', async () => {
    const unauth = await invokeApp(app, '/api/v1/fake-calls/presets');
    assert.equal(unauth.status, 401);

    const forbidden = await invokeApp(app, '/api/v1/fake-calls/schedule', {
      method: 'POST',
      token: authorityToken,
      body: { callerPresetId: 'preset-mom', delaySeconds: 10 },
    });
    assert.equal(forbidden.status, 403);
  });

  await t.test('GET /presets returns Family, Friend, and Campus Security profiles without fake phone numbers', async () => {
    const res = await invokeApp(app, '/api/v1/fake-calls/presets', { token: studentToken });
    assert.equal(res.status, 200);
    assert.equal(res.json.success, true);
    assert.ok(res.json.presets.length >= 3);

    const categories = new Set(res.json.presets.map(p => p.category));
    assert.ok(categories.has('Family'));
    assert.ok(categories.has('Friend'));
    assert.ok(categories.has('Campus Security'));

    for (const preset of res.json.presets) {
      assert.equal(preset.phone, undefined);
      assert.ok(!JSON.stringify(preset).includes('+91'));
    }
  });

  await t.test('POST /schedule validates input, schedules call, and supports ownership-checked cancellation', async () => {
    const invalidDelay = await invokeApp(app, '/api/v1/fake-calls/schedule', {
      method: 'POST',
      token: studentToken,
      body: { callerPresetId: 'preset-mom', delaySeconds: -5 },
    });
    assert.equal(invalidDelay.status, 400);

    const emptyName = await invokeApp(app, '/api/v1/fake-calls/schedule', {
      method: 'POST',
      token: studentToken,
      body: { customCallerName: '   ', delaySeconds: 10 },
    });
    assert.equal(emptyName.status, 400);

    const scheduledRes = await invokeApp(app, '/api/v1/fake-calls/schedule', {
      method: 'POST',
      token: studentToken,
      body: { customCallerName: 'Hostel Friend', category: 'Friend', delaySeconds: 60 },
    });
    assert.equal(scheduledRes.status, 200);
    assert.equal(scheduledRes.json.success, true);
    assert.equal(scheduledRes.json.fakeCallSession.status, 'scheduled');
    assert.equal(scheduledRes.json.fakeCallSession.caller.name, 'Hostel Friend');
    assert.equal(scheduledRes.json.fakeCallSession.caller.category, 'Friend');
    assert.equal(scheduledRes.json.fakeCallSession.isSimulated, true);

    const sessionId = scheduledRes.json.fakeCallSession.sessionId;

    // Owner sees active scheduled call via GET /scheduled; another user does not
    const ownerSched = await invokeApp(app, '/api/v1/fake-calls/scheduled', { token: studentToken });
    assert.equal(ownerSched.status, 200);
    assert.equal(ownerSched.json.scheduled.sessionId, sessionId);

    const otherSched = await invokeApp(app, '/api/v1/fake-calls/scheduled', { token: otherToken });
    assert.equal(otherSched.status, 200);
    assert.equal(otherSched.json.scheduled, null);

    const otherCancel = await invokeApp(app, '/api/v1/fake-calls/cancel', {
      method: 'POST',
      token: otherToken,
      body: { sessionId },
    });
    assert.equal(otherCancel.status, 404);

    const cancelRes = await invokeApp(app, '/api/v1/fake-calls/cancel', {
      method: 'POST',
      token: studentToken,
      body: { sessionId },
    });
    assert.equal(cancelRes.status, 200);
    assert.equal(cancelRes.json.fakeCallSession.status, 'cancelled');
  });

  await t.test('POST /fake-call/trigger remains compatible on singular route', async () => {
    const triggerRes = await invokeApp(app, '/api/v1/fake-call/trigger', {
      method: 'POST',
      token: studentToken,
      body: { callerPresetId: 'preset-security', delaySeconds: 0 },
    });
    assert.equal(triggerRes.status, 200);
    assert.equal(triggerRes.json.success, true);
    assert.equal(triggerRes.json.fakeCallSession.status, 'triggered');
    assert.equal(triggerRes.json.fakeCallSession.caller.category, 'Campus Security');
  });
});
