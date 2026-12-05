const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const express = require('express');
const jwt = require('jsonwebtoken');

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-jwt-secret-for-unit-tests';

const dataStore = require('../store/dataStore');
const sosRoutes = require('../routes/sosRoutes');
const { invokeApp } = require('./_testClient');

const voiceSosLogic = require(path.resolve(__dirname, '../../../mobile/src/logic/voiceSos.ts'));

function createSosTestApp() {
  const app = express();
  app.use(express.json());
  app.use('/api/v1/sos', sosRoutes);
  return app;
}

test('Voice-Activated SOS – phrase matching, safeguards, and existing SOS endpoint integration', async (t) => {
  const suffix = Date.now();
  const userA = {
    id: `usr-test-vsos-a-${suffix}`,
    name: 'Voice SOS User A',
    email: `vsos_a_${suffix}@guardianx.test`,
    role: 'user',
    phone: '+919820000031',
  };
  const userB = {
    id: `usr-test-vsos-b-${suffix}`,
    name: 'Voice SOS User B',
    email: `vsos_b_${suffix}@guardianx.test`,
    role: 'user',
    phone: '+919820000032',
  };

  dataStore.push('users', userA);
  dataStore.push('users', userB);

  const tokenA = jwt.sign({ id: userA.id, email: userA.email, role: userA.role }, process.env.JWT_SECRET);
  const tokenB = jwt.sign({ id: userB.id, email: userB.email, role: userB.role }, process.env.JWT_SECRET);
  const app = createSosTestApp();

  t.after(() => {
    dataStore.delete('sosSessions', s => [userA.id, userB.id].includes(s.userId));
    dataStore.delete('alerts', a => typeof a.desc === 'string' && a.desc.includes('Voice SOS User'));
    dataStore.delete('users', u => [userA.id, userB.id].includes(u.id));
  });

  await t.test('phrase normalization, validation, and accurate word-boundary matching', () => {
    assert.equal(voiceSosLogic.validateVoicePhrase('hi'), 'Activation phrase must be at least 5 characters to avoid accidental triggers.');
    assert.equal(voiceSosLogic.validateVoicePhrase('Help Me Guardian!'), null);

    assert.equal(voiceSosLogic.matchesActivationPhrase('Help me guardian!', 'help me guardian'), true);
    assert.equal(voiceSosLogic.matchesActivationPhrase('Please help me guardian right now', 'help me guardian'), true);
    assert.equal(voiceSosLogic.matchesActivationPhrase('I am helping my guardian angel', 'help me guardian'), false);
    assert.equal(voiceSosLogic.matchesActivationPhrase('', 'help me guardian'), false);
  });

  await t.test('cooldown and duplicate-trigger locks block repeated events', () => {
    const t0 = 1_700_000_000_000;
    assert.equal(
      voiceSosLogic.shouldAcceptVoiceTrigger({
        now: t0,
        lastTriggeredAt: 0,
        inFlight: false,
        confirming: false,
        sosActive: false,
      }),
      true
    );

    // Within 15s cooldown -> blocked
    assert.equal(
      voiceSosLogic.shouldAcceptVoiceTrigger({
        now: t0 + 5_000,
        lastTriggeredAt: t0,
        inFlight: false,
        confirming: false,
        sosActive: false,
      }),
      false
    );

    // While confirmation countdown or active SOS is running -> blocked
    assert.equal(
      voiceSosLogic.shouldAcceptVoiceTrigger({
        now: t0 + 30_000,
        lastTriggeredAt: t0,
        inFlight: false,
        confirming: true,
        sosActive: false,
      }),
      false
    );
    assert.equal(
      voiceSosLogic.shouldAcceptVoiceTrigger({
        now: t0 + 30_000,
        lastTriggeredAt: t0,
        inFlight: false,
        confirming: false,
        sosActive: true,
      }),
      false
    );
  });

  await t.test('distinguishes foreground, background-paused, unavailable, and denied states', () => {
    assert.equal(voiceSosLogic.getListeningStatusMeta('listening_foreground').label, 'Foreground Listening Active');
    assert.equal(voiceSosLogic.getListeningStatusMeta('paused_background').label, 'Paused (App Backgrounded)');
    assert.equal(voiceSosLogic.getListeningStatusMeta('unavailable').label, 'Speech Service Unavailable');
    assert.equal(voiceSosLogic.getListeningStatusMeta('permission_denied').label, 'Microphone Permission Denied');
  });

  await t.test('triggers voice SOS via /api/v1/sos/trigger, rejects fake data, prevents duplicates, and resolves safely', async () => {
    const unauth = await invokeApp(app, '/api/v1/sos/trigger', {
      method: 'POST',
      body: { mode: 'voice' },
    });
    assert.equal(unauth.status, 401);

    // Trigger without GPS coordinates or contacts -> no fabricated coordinates or fake contacts
    const triggerRes = await invokeApp(app, '/api/v1/sos/trigger', {
      method: 'POST',
      token: tokenA,
      body: {
        mode: 'voice',
        locationAddress: 'Location unavailable',
        automatedSms: true,
      },
    });
    assert.equal(triggerRes.status, 201);
    assert.equal(triggerRes.json.success, true);
    assert.equal(triggerRes.json.sosSession.mode, 'voice');
    assert.equal(triggerRes.json.sosSession.latitude, null);
    assert.equal(triggerRes.json.sosSession.longitude, null);
    assert.equal(triggerRes.json.sosSession.locationAddress, 'Location unavailable');
    assert.deepEqual(triggerRes.json.sosSession.contactsNotified, []);

    const sosId = triggerRes.json.sosSession.id;

    // Duplicate simultaneous SOS trigger for the same user is rejected with 409
    const dupRes = await invokeApp(app, '/api/v1/sos/trigger', {
      method: 'POST',
      token: tokenA,
      body: { mode: 'voice', latitude: 19.076, longitude: 72.8777 },
    });
    assert.equal(dupRes.status, 409);
    assert.equal(dupRes.json.success, false);
    assert.equal(dupRes.json.sosSession.id, sosId);

    // Another user cannot cancel User A's SOS session
    const otherCancel = await invokeApp(app, '/api/v1/sos/cancel', {
      method: 'POST',
      token: tokenB,
      body: { sosId, reason: 'Unauthorized attempt' },
    });
    assert.equal(otherCancel.status, 404);

    // User A resolves their active SOS session
    const cancelRes = await invokeApp(app, '/api/v1/sos/cancel', {
      method: 'POST',
      token: tokenA,
      body: { sosId, reason: 'User confirmed safe' },
    });
    assert.equal(cancelRes.status, 200);
    assert.equal(cancelRes.json.sosSession.status, 'resolved');

    // Active status is now false
    const activeRes = await invokeApp(app, '/api/v1/sos/active', { token: tokenA });
    assert.equal(activeRes.status, 200);
    assert.equal(activeRes.json.hasActiveSOS, false);
  });
});
