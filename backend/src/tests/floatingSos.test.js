// Floating SOS bubble: an SOS made offline is uploaded later and must keep its real time.
const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const jwt = require('jsonwebtoken');

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-jwt-secret-for-unit-tests';

const dataStore = require('../store/dataStore');
const sosRoutes = require('../routes/sosRoutes');
const { invokeApp } = require('./_testClient');

test('Late SOS upload keeps a sensible triggeredAt and ignores bad ones', async t => {
  const user = { id: `usr-test-bubble-${Date.now()}`, name: 'Bubble User', email: 'bubble@guardianx.test', role: 'user' };
  dataStore.push('users', user);
  t.after(() => {
    dataStore.delete('sosSessions', s => s.userId === user.id);
    dataStore.delete('alerts', a => a.userId === user.id);
    dataStore.delete('users', u => u.id === user.id);
  });
  const token = jwt.sign({ id: user.id, email: user.email, role: user.role }, process.env.JWT_SECRET);
  const app = express();
  app.use(express.json());
  app.use('/sos', sosRoutes);

  const trigger = async triggeredAt => {
    const res = await invokeApp(app, '/sos/trigger', { method: 'POST', token, body: { mode: 'instant', latitude: 19.07, longitude: 72.87, triggeredAt } });
    assert.equal(res.status, 201);
    dataStore.delete('sosSessions', s => s.userId === user.id); // only one active SOS is allowed
    return Date.parse(res.json.sosSession.triggeredAt);
  };
  const isNow = time => Math.abs(Date.now() - time) < 5000;

  const twoHoursAgo = Date.now() - 2 * 60 * 60 * 1000;
  assert.equal(await trigger(new Date(twoHoursAgo).toISOString()), twoHoursAgo);
  assert.ok(isNow(await trigger(undefined)), 'missing time means now');
  assert.ok(isNow(await trigger('not a date')), 'invalid time means now');
  assert.ok(isNow(await trigger(new Date(Date.now() + 60 * 60 * 1000).toISOString())), 'future time means now');
  assert.ok(isNow(await trigger(new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString())), 'very old time means now');
});
