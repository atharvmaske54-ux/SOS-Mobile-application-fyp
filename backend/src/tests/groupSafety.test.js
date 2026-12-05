const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const express = require('express');
const jwt = require('jsonwebtoken');

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-jwt-secret-for-unit-tests';

const dataStore = require('../store/dataStore');
const locationShareRoutes = require('../routes/locationShareRoutes');
const { invokeApp } = require('./_testClient');
const group = require(path.resolve(__dirname, '../../../mobile/src/logic/groupSafety.ts'));

const TOKEN = 'a1b2c3d4e5f6a1b2c3d4e5f6';

test('Group Safety – members on map via Live Location Sharing links', async (t) => {
  await t.test('extracts the share token from links, share messages and bare tokens', () => {
    assert.equal(group.extractShareToken(`https://guardianx.onrender.com/track/${TOKEN}`), TOKEN);
    assert.equal(group.extractShareToken(`http://x/api/v1/live-share/track/${TOKEN.toUpperCase()}`), TOKEN);
    assert.equal(group.extractShareToken(`Track my live location for the next 15 minutes: https://h/track/${TOKEN}`), TOKEN);
    assert.equal(group.extractShareToken(`  ${TOKEN}  `), TOKEN);
    assert.equal(group.extractShareToken('https://maps.google.com/?q=19,72'), null);
    assert.equal(group.extractShareToken(`https://h/track/${TOKEN}ff`), null);
    assert.equal(group.extractShareToken(''), null);
  });

  await t.test('validates new members: name, link, duplicates and group size', () => {
    assert.equal(group.validateNewMember('', TOKEN, []).ok, false);
    assert.equal(group.validateNewMember('Priya', 'not a link', []).ok, false);
    const ok = group.validateNewMember(' Priya ', TOKEN, []);
    assert.deepEqual(ok, { ok: true, token: TOKEN, name: 'Priya' });
    const existing = [{ id: '1', name: 'A', shareToken: TOKEN, addedAt: '' }];
    assert.equal(group.validateNewMember('Priya', TOKEN, existing).ok, false);
    const full = Array.from({ length: group.MAX_GROUP_MEMBERS }, (_, i) => ({ id: `${i}`, name: 'x', shareToken: `${i}`, addedAt: '' }));
    assert.equal(group.validateNewMember('Priya', TOKEN, full).ok, false);
  });

  await t.test('maps backend answers to live / stale / ended / unreachable', () => {
    const now = Date.parse('2026-12-05T10:00:00Z');
    const body = (updatedAt) => ({ active: true, session: { userName: 'P', lastLocation: { latitude: 19.1, longitude: 72.9, updatedAt } } });
    assert.equal(group.toMemberLocation(200, body('2026-12-05T09:59:30Z'), now).status, 'live');
    assert.equal(group.toMemberLocation(200, body('2026-12-05T09:50:00Z'), now).status, 'stale');
    assert.equal(group.toMemberLocation(410, null, now).status, 'ended');
    assert.equal(group.toMemberLocation(404, null, now).status, 'ended');
    assert.equal(group.toMemberLocation(null, null, now).status, 'unreachable');
    assert.equal(group.toMemberLocation(500, null, now).status, 'unreachable');
    assert.equal(group.canShowOnMap(group.toMemberLocation(200, body('2026-12-05T09:59:30Z'), now)), true);
    assert.equal(group.canShowOnMap(group.toMemberLocation(410, null, now)), false);
    assert.equal(group.formatLastSeen('2026-12-05T09:57:00Z', now), '3 min ago');
  });

  await t.test('a member’s shared link shows their live position, then ends when they stop', async () => {
    const app = express();
    app.use(express.json());
    app.use('/api/v1/live-share', locationShareRoutes);

    const member = { id: `usr-test-group-${Date.now()}`, name: 'Group Member', email: `grp_${Date.now()}@guardianx.test`, role: 'user' };
    dataStore.push('users', member);
    const token = jwt.sign({ id: member.id, email: member.email, role: 'user' }, process.env.JWT_SECRET);

    try {
      const started = await invokeApp(app, '/api/v1/live-share/start', { method: 'POST', token, body: { durationMinutes: 15, latitude: 19.07, longitude: 72.87 } });
      assert.equal(started.status, 201);
      const link = started.json.session.trackingUrl;
      const shareToken = group.extractShareToken(link);
      assert.equal(shareToken, started.json.session.shareToken);

      const tracked = await invokeApp(app, `/api/v1/live-share/track/${shareToken}`);
      const loc = group.toMemberLocation(tracked.status, tracked.json);
      assert.equal(loc.status, 'live');
      assert.equal(loc.latitude, 19.07);

      await invokeApp(app, '/api/v1/live-share/stop', { method: 'POST', token, body: {} });
      const after = await invokeApp(app, `/api/v1/live-share/track/${shareToken}`);
      assert.equal(group.toMemberLocation(after.status, after.json).status, 'ended');
    } finally {
      dataStore.delete('liveShares', s => s.userId === member.id);
      dataStore.delete('users', u => u.id === member.id);
    }
  });
});
