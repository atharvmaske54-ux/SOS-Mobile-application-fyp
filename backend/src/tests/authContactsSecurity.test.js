const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const fs = require('node:fs');
const path = require('node:path');

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-jwt-secret-for-unit-tests';

const dataStore = require('../store/dataStore');
const authRoutes = require('../routes/authRoutes');
const sosRoutes = require('../routes/sosRoutes');
const fakeCallRoutes = require('../routes/fakeCallRoutes');
const alertRoutes = require('../routes/alertRoutes');
const incidentRoutes = require('../routes/incidentRoutes');
const { invokeApp } = require('./_testClient');

function createFullTestApp() {
  const app = express();
  app.use(express.json());
  app.use('/api/v1/auth', authRoutes);
  app.use('/api/v1/sos', sosRoutes);
  app.use('/api/v1/fake-calls', fakeCallRoutes);
  app.use('/api/v1/alerts', alertRoutes);
  app.use('/api/v1/incidents', incidentRoutes);
  return app;
}

test('Auth, Contacts, Persistence, and Multi-User Security Isolation', async (t) => {
  const app = createFullTestApp();
  const suffix = Date.now();
  const emailA = `sec_a_${suffix}@guardianx.test`;
  const emailB = `sec_b_${suffix}@guardianx.test`;
  let userAId = null;
  let userBId = null;
  let tokenA = '';
  let tokenB = '';

  t.after(() => {
    const ids = [userAId, userBId].filter(Boolean);
    dataStore.delete('contacts', c => ids.includes(c.userId));
    dataStore.delete('sosSessions', s => ids.includes(s.userId));
    dataStore.delete('fakeCalls', f => ids.includes(f.userId));
    dataStore.delete('alerts', a => ids.includes(a.userId));
    dataStore.delete('incidents', i => ids.includes(i.reporterId));
    dataStore.delete('users', u => ids.includes(u.id));
  });

  await t.test('registers user securely, hashes password, blocks role escalation, and rejects duplicates', async () => {
    const badReg = await invokeApp(app, '/api/v1/auth/register', {
      method: 'POST',
      body: { name: 'A', email: 'bad-email', phone: '123', password: 'short' },
    });
    assert.equal(badReg.status, 400);

    const regRes = await invokeApp(app, '/api/v1/auth/register', {
      method: 'POST',
      body: {
        name: 'Alice Security',
        email: emailA,
        phone: '+919820011223',
        address: 'Fort Campus, Mumbai',
        password: 'Password123',
        role: 'super_admin', // Attempted privilege escalation
      },
    });
    assert.equal(regRes.status, 201);
    assert.equal(regRes.json.success, true);
    assert.ok(regRes.json.token);
    assert.equal(regRes.json.user.role, 'user');
    assert.equal(regRes.json.user.passwordHash, undefined);
    assert.equal(regRes.json.user.password, undefined);

    userAId = regRes.json.user.id;
    tokenA = regRes.json.token;

    const dupRes = await invokeApp(app, '/api/v1/auth/register', {
      method: 'POST',
      body: {
        name: 'Alice Duplicate',
        email: emailA,
        phone: '+919820011224',
        address: 'Fort',
        password: 'Password123',
      },
    });
    assert.equal(dupRes.status, 409);

    const regB = await invokeApp(app, '/api/v1/auth/register', {
      method: 'POST',
      body: {
        name: 'Bob Other',
        email: emailB,
        phone: '+919820099887',
        address: 'Powai, Mumbai',
        password: 'Password123',
      },
    });
    assert.equal(regB.status, 201);
    userBId = regB.json.user.id;
    tokenB = regB.json.token;
  });

  await t.test('login verifies password and rejects invalid credentials & tampered tokens', async () => {
    const wrongPass = await invokeApp(app, '/api/v1/auth/login', {
      method: 'POST',
      body: { email: emailA, password: 'WrongPassword1' },
    });
    assert.equal(wrongPass.status, 401);

    const unknownUser = await invokeApp(app, '/api/v1/auth/login', {
      method: 'POST',
      body: { email: 'nonexistent@guardianx.test', password: 'Password123' },
    });
    assert.equal(unknownUser.status, 401);
    assert.equal(wrongPass.json.message, unknownUser.json.message);

    const loginOk = await invokeApp(app, '/api/v1/auth/login', {
      method: 'POST',
      body: { email: emailA, password: 'Password123' },
    });
    assert.equal(loginOk.status, 200);
    assert.ok(loginOk.json.token);

    const unauth = await invokeApp(app, '/api/v1/auth/profile');
    assert.equal(unauth.status, 401);

    const badJwt = await invokeApp(app, '/api/v1/auth/profile', { token: 'invalid.jwt.token' });
    assert.equal(badJwt.status, 401);
  });

  await t.test('profile update enforces one-time location lock', async () => {
    const firstLoc = await invokeApp(app, '/api/v1/auth/profile', {
      method: 'PUT',
      token: tokenA,
      body: { name: 'Alice Updated', address: 'Kalina Campus, Mumbai', location: { latitude: 19.0734, longitude: 72.8631 } },
    });
    assert.equal(firstLoc.status, 200);
    assert.equal(firstLoc.json.user.name, 'Alice Updated');
    assert.equal(firstLoc.json.user.location.isEditedOnce, true);

    const secondLoc = await invokeApp(app, '/api/v1/auth/profile', {
      method: 'PUT',
      token: tokenA,
      body: { address: 'Another Place' },
    });
    assert.equal(secondLoc.status, 400);
  });

  await t.test('emergency contacts CRUD enforces validation, primary ordering, and user isolation', async () => {
    const add1 = await invokeApp(app, '/api/v1/auth/contacts', {
      method: 'POST',
      token: tokenA,
      body: { name: 'Mom', phone: '9820111222', relation: 'Mother' },
    });
    assert.equal(add1.status, 201);
    assert.equal(add1.json.contacts.length, 1);
    assert.equal(add1.json.contacts[0].isPrimary, true);
    assert.equal(add1.json.contacts[0].phone, '+919820111222');

    const dupPhone = await invokeApp(app, '/api/v1/auth/contacts', {
      method: 'POST',
      token: tokenA,
      body: { name: 'Mom Copy', phone: '+919820111222', relation: 'Mother' },
    });
    assert.equal(dupPhone.status, 409);

    const add2 = await invokeApp(app, '/api/v1/auth/contacts', {
      method: 'POST',
      token: tokenA,
      body: { name: 'Sister', phone: '9820222333', relation: 'Sibling', isPrimary: true },
    });
    assert.equal(add2.status, 201);
    assert.equal(add2.json.contacts.length, 2);
    assert.equal(add2.json.contacts[0].name, 'Sister');
    assert.equal(add2.json.contacts[0].isPrimary, true);

    const contactId = add2.json.contacts[0].id;

    // User B cannot view, update, or delete User A's contacts
    const listB = await invokeApp(app, '/api/v1/auth/contacts', { token: tokenB });
    assert.equal(listB.status, 200);
    assert.equal(listB.json.count, 0);

    const updateB = await invokeApp(app, `/api/v1/auth/contacts/${contactId}`, {
      method: 'PUT',
      token: tokenB,
      body: { name: 'Hijacked', phone: '9820999888' },
    });
    assert.equal(updateB.status, 404);

    const delB = await invokeApp(app, `/api/v1/auth/contacts/${contactId}`, {
      method: 'DELETE',
      token: tokenB,
    });
    assert.equal(delB.status, 404);

    const delA = await invokeApp(app, `/api/v1/auth/contacts/${contactId}`, {
      method: 'DELETE',
      token: tokenA,
    });
    assert.equal(delA.status, 200);
    assert.equal(delA.json.contacts.length, 1);
    assert.equal(delA.json.contacts[0].isPrimary, true);
  });

  await t.test('isolates private SOS alerts, SOS sessions, and incidents between users', async () => {
    const sosA = await invokeApp(app, '/api/v1/sos/trigger', {
      method: 'POST',
      token: tokenA,
      body: { mode: 'instant', latitude: 19.076, longitude: 72.8777, locationAddress: 'Private Location A' },
    });
    assert.equal(sosA.status, 201);
    assert.equal(sosA.json.sosSession.contactsNotified.length, 1);

    // User B must not see User A's private SOS distress alert in /alerts
    const alertsB = await invokeApp(app, '/api/v1/alerts', { token: tokenB });
    assert.equal(alertsB.status, 200);
    assert.ok(!alertsB.json.alerts.some(a => a.userId === userAId));

    // User B cannot view User A's SOS history
    const histB = await invokeApp(app, '/api/v1/sos/history', { token: tokenB });
    assert.equal(histB.status, 200);
    assert.equal(histB.json.count, 0);

    // User A creates an incident and User B cannot read it
    const badInc = await invokeApp(app, '/api/v1/incidents', {
      method: 'POST',
      token: tokenA,
      body: { type: 'Poor Lighting', description: '   ', location: 'Gate 2' },
    });
    assert.equal(badInc.status, 400);

    const incA = await invokeApp(app, '/api/v1/incidents', {
      method: 'POST',
      token: tokenA,
      body: { type: 'Poor Lighting', description: 'Dark alley', location: 'Gate 2', isAnonymous: true },
    });
    assert.equal(incA.status, 201);
    assert.equal(incA.json.data.latitude, null);
    assert.equal(incA.json.data.longitude, null);
    const incId = incA.json.data.id;

    const incGetB = await invokeApp(app, `/api/v1/incidents/${incId}`, { token: tokenB });
    assert.equal(incGetB.status, 403);

    const myReportsB = await invokeApp(app, '/api/v1/incidents/my-reports', { token: tokenB });
    assert.equal(myReportsB.status, 200);
    assert.equal(myReportsB.json.count, 0);
  });

  await t.test('persists user, contacts, and SOS session to local store file for reload recovery', async () => {
    const storePath = process.env.DATA_STORE_FILE || path.join(__dirname, '../database/db_store.json');
    assert.equal(fs.existsSync(storePath), true);
    const reloaded = JSON.parse(fs.readFileSync(storePath, 'utf8'));
    assert.ok(reloaded.users.some(u => u.id === userAId));
    assert.ok(reloaded.contacts.some(c => c.userId === userAId));
    assert.ok(reloaded.sosSessions.some(s => s.userId === userAId));
  });

  await t.test('server.js mounts /api/v1/health (storageMode) and /api/v1/incidents', async () => {
    const serverApp = require('../server');
    const healthRes = await invokeApp(serverApp, '/api/v1/health');
    assert.equal(healthRes.status, 200);
    assert.equal(healthRes.json.storageMode, 'json_fallback');

    const incList = await invokeApp(serverApp, '/api/v1/incidents/my-reports', { token: tokenA });
    assert.equal(incList.status, 200);
    assert.equal(incList.json.count, 1);
  });
});
