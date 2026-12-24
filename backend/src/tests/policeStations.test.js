// Police station importer (phone clean-up, page reading) and the SOS call log.
const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const jwt = require('jsonwebtoken');

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-jwt-secret-for-unit-tests';

const { normalisePhone, parseStation, translate } = require('../../scripts/importPoliceStations');
const dataStore = require('../store/dataStore');
const { invokeApp } = require('./_testClient');

test('phone numbers become dialable, and incomplete ones are left out', () => {
  assert.equal(normalisePhone('२६६८२७५६'), '02226682756');
  assert.equal(normalisePhone('022-2668 2756'), '02226682756');
  assert.equal(normalisePhone('८९७६९५२४२५'), '8976952425');
  for (const bad of ['224370641', '022025500506', '0', '', '100']) assert.equal(normalisePhone(bad), '', bad);
  assert.equal(translate('पो उप आ उत्तर परिमंडळ-३'), 'North Zone-3');
});

test('station page: reads its own number, and refuses a page that is another station', () => {
  const html = `<h1 title="Aarey Sub" style="x">वरळी
      Police Station</h1><p title=" static.Tel_no"><span>Telephone Nos :</span> <span class="v"><a href="">२४९३९३५२</a>,<a href=""> </a></span></p>
    <p title=" static.ACP_Tel_no"><span>ACP</span> <span><a>२४९५५६२६</a></span></p>`;
  const names = new Map([[94, { name_marathi: 'वरळी', name_english: 'Worli', type: 'local' }]]);
  const s = parseStation(html, 94, names);
  assert.equal(s.station_name, 'Worli Police Station');
  assert.equal(s.phone_1, '02224939352');
  assert.equal(s.phone_2, ''); // the ACP office number is not the station's
  assert.throws(() => parseStation(html.replace('वरळी', 'दादर'), 94, names), /station_names/);
  assert.equal(parseStation('<html></html>', 1, names), null);
});

test('call log is saved in the right SOS record, once', async t => {
  const user = { id: `usr-test-call-${Date.now()}`, name: 'Call User', email: 'call@guardianx.test', role: 'user' };
  dataStore.push('users', user);
  t.after(() => {
    dataStore.delete('sosSessions', s => s.userId === user.id);
    dataStore.delete('users', u => u.id === user.id);
  });
  const token = jwt.sign({ id: user.id, email: user.email, role: user.role }, process.env.JWT_SECRET);
  const app = express();
  app.use(express.json());
  app.use('/sos', require('../routes/sosRoutes'));
  const now = Date.now();
  const call = { id: 'CALL-1', target: 'police', label: 'Worli Police Station', time: now, result: 'call started', testMode: true };
  const send = body => invokeApp(app, '/sos/call-log', { method: 'POST', token, body });

  assert.equal((await send(call)).json.saved, false, 'no SOS on the server yet');
  dataStore.push('sosSessions', { id: 'SOS-test-old', userId: user.id, status: 'resolved', triggeredAt: new Date(now - 30 * 60 * 1000).toISOString() });
  dataStore.push('sosSessions', { id: 'SOS-test-new', userId: user.id, status: 'active', triggeredAt: new Date(now - 10 * 1000).toISOString() });
  assert.equal((await send(call)).json.saved, true);
  await send(call);
  const get = id => dataStore.find('sosSessions', s => s.id === id);
  assert.equal(get('SOS-test-new').calls.length, 1);
  assert.equal(get('SOS-test-new').calls[0].testMode, true);
  assert.equal(get('SOS-test-old').calls, undefined);
  assert.equal((await send({ id: 'x' })).status, 400);
  assert.equal((await invokeApp(app, '/sos/call-log', { method: 'POST', body: call })).status, 401);
});
