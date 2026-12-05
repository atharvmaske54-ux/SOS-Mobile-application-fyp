const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const jwt = require('jsonwebtoken');
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-jwt-secret-for-unit-tests';

const mapRoutes = require('../routes/mapRoutes');
const dataStore = require('../store/dataStore');
const { invokeApp } = require('./_testClient');

test('Nearby emergency services – authentication, validation and distance ordering', async () => {
  const app = express();
  app.use(express.json());
  app.use('/api/v1/map', mapRoutes);
  const user = { id: 'nearby-test-user', email: 'nearby@guardianx.test', role: 'user', name: 'Nearby Test User' };
  dataStore.push('users', user);
  const token = jwt.sign({ id: user.id, email: user.email, role: user.role }, process.env.JWT_SECRET);

  const unauth = await invokeApp(app, '/api/v1/map/nearby?lat=19.07&lng=72.87');
  assert.equal(unauth.status, 401);

  const invalid = await invokeApp(app, '/api/v1/map/nearby?lat=999&lng=72.87', { token });
  assert.equal(invalid.status, 400);

  const originalFetch = global.fetch;
  global.fetch = async () => ({
    ok: true,
    json: async () => ({
      elements: [
        { type: 'node', id: 2, lat: 19.08, lon: 72.88, tags: { amenity: 'hospital', name: 'Test Hospital' } },
        { type: 'way', id: 3, center: { lat: 19.071, lon: 72.871 }, tags: { amenity: 'police', name: 'Test Police Station' } },
        { type: 'node', id: 4, lat: 19.09, lon: 72.89, tags: { amenity: 'school', name: 'Not an emergency service' } },
      ],
    }),
  });

  try {
    const response = await invokeApp(app, '/api/v1/map/nearby?lat=19.07&lng=72.87&radius=5000', { token });
    assert.equal(response.status, 200);
    assert.equal(response.json.success, true);
    assert.equal(response.json.places.length, 2);
    assert.equal(response.json.places[0].name, 'Test Police Station');
    assert.equal(response.json.places[0].type, 'police');
    assert.ok(response.json.places[0].distanceMeters < response.json.places[1].distanceMeters);

    // Out-of-range radius returns 400
    const badRadius = await invokeApp(app, '/api/v1/map/nearby?lat=19.07&lng=72.87&radius=25000', { token });
    assert.equal(badRadius.status, 400);

    // Uncached location when Overpass fails returns 502 cleanly
    global.fetch = async () => ({ ok: false, status: 503 });
    const upstreamFail = await invokeApp(app, '/api/v1/map/nearby?lat=19.12&lng=72.92&radius=5000', { token });
    assert.equal(upstreamFail.status, 502);
  } finally {
    global.fetch = originalFetch;
    dataStore.delete('users', item => item.id === user.id);
  }
});
