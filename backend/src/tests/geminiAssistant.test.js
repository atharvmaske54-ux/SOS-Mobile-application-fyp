const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const jwt = require('jsonwebtoken');

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-jwt-secret-for-unit-tests';

const dataStore = require('../store/dataStore');
const riskRoutes = require('../routes/riskRoutes');
const { invokeApp } = require('./_testClient');

function createRiskTestApp() {
  const app = express();
  app.use(express.json());
  app.use('/api/v1/risk', riskRoutes);
  return app;
}

test('Gemini AI Safety Assistant – auth, validation, live Gemini path, rate limit & fallback transparency', async (t) => {
  const user = {
    id: `usr-gemini-${Date.now()}`,
    name: 'Gemini Test User',
    email: `gemini_${Date.now()}@guardianx.test`,
    role: 'user',
  };
  dataStore.push('users', user);
  const token = jwt.sign({ id: user.id, email: user.email, role: user.role }, process.env.JWT_SECRET);
  const app = createRiskTestApp();
  const prevKey = process.env.GEMINI_API_KEY;
  const prevFetch = global.fetch;

  t.after(() => {
    if (prevKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = prevKey;
    global.fetch = prevFetch;
    dataStore.delete('users', u => u.id === user.id);
  });

  await t.test('rejects unauthenticated and invalid empty chat requests', async () => {
    const unauth = await invokeApp(app, '/api/v1/risk/chat', {
      method: 'POST',
      body: { message: 'Is it safe?' },
    });
    assert.equal(unauth.status, 401);

    const empty = await invokeApp(app, '/api/v1/risk/chat', {
      method: 'POST',
      token,
      body: { message: '   ' },
    });
    assert.equal(empty.status, 400);
  });

  await t.test('explicitly flags fallback mode when GEMINI_API_KEY is unset', async () => {
    delete process.env.GEMINI_API_KEY;
    const res = await invokeApp(app, '/api/v1/risk/chat', {
      method: 'POST',
      token,
      body: { message: 'I feel unsafe, someone is following me' },
    });
    assert.equal(res.status, 200);
    assert.equal(res.json.success, true);
    assert.equal(res.json.aiProvider, 'fallback');
    assert.equal(res.json.isFallback, true);
    assert.equal(res.json.fallbackReason, 'missing_api_key');
    assert.ok(Array.isArray(res.json.actions) && res.json.actions.length > 0);
  });

  await t.test('calls Gemini API with x-goog-api-key and returns real Gemini response when configured', async () => {
    process.env.GEMINI_API_KEY = 'test-gemini-key-placeholder';
    let capturedHeaders = null;
    let capturedBody = null;

    global.fetch = async (_url, init) => {
      capturedHeaders = init.headers;
      capturedBody = JSON.parse(init.body);
      return {
        ok: true,
        status: 200,
        json: async () => ({
          candidates: [
            {
              content: {
                parts: [{ text: 'Stay in well-lit areas, share live location, and dial 112 if threatened.' }],
              },
            },
          ],
        }),
      };
    };

    const res = await invokeApp(app, '/api/v1/risk/chat', {
      method: 'POST',
      token,
      body: { message: 'Tips for walking home safely at night?', latitude: 19.076, longitude: 72.8777 },
    });

    assert.equal(res.status, 200);
    assert.equal(res.json.aiProvider, 'gemini');
    assert.equal(res.json.isFallback, false);
    assert.equal(res.json.source, 'Gemini AI');
    assert.match(res.json.reply, /well-lit/i);
    assert.equal(capturedHeaders['x-goog-api-key'], 'test-gemini-key-placeholder');
    assert.match(capturedBody.contents[0].parts[0].text, /19\.0760/);
  });

  await t.test('falls back safely on Gemini HTTP 429 rate limit or network failure', async () => {
    process.env.GEMINI_API_KEY = 'test-gemini-key-placeholder';

    global.fetch = async () => ({
      ok: false,
      status: 429,
      text: async () => 'Too Many Requests',
    });

    const rateRes = await invokeApp(app, '/api/v1/risk/chat', {
      method: 'POST',
      token,
      body: { message: 'Find nearby police station' },
    });
    assert.equal(rateRes.status, 200);
    assert.equal(rateRes.json.aiProvider, 'fallback');
    assert.equal(rateRes.json.isFallback, true);
    assert.equal(rateRes.json.fallbackReason, 'rate_limited');

    global.fetch = async () => {
      throw new Error('ECONNRESET');
    };

    const netRes = await invokeApp(app, '/api/v1/risk/chat', {
      method: 'POST',
      token,
      body: { message: 'General safety advice' },
    });
    assert.equal(netRes.status, 200);
    assert.equal(netRes.json.aiProvider, 'fallback');
    assert.equal(netRes.json.isFallback, true);
    assert.equal(netRes.json.fallbackReason, 'network_error');
  });
});
