import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import createApp from '../src/app.js';

const staticRoot = fileURLToPath(new URL('../test-fixtures/static', import.meta.url));

const createTestApp = (t) => {
  const app = createApp({ query: async () => {} }, { logger: false, staticRoot });
  t.after(() => app.close());
  return app;
};

describe('framework error handling', () => {
  it('returns Problem Details for malformed JSON', async (t) => {
    const app = createTestApp(t);

    const response = await app.inject({
      method: 'POST',
      url: '/api/users',
      headers: { 'content-type': 'application/json' },
      payload: '{"email":',
    });

    assert.equal(response.statusCode, 400);
    assert.match(response.headers['content-type'], /^application\/json/);
    assert.equal(response.json().type, '/problems/validation-error');
    assert.equal(response.json().status, 400);
    assert.equal(typeof response.json().title, 'string');
  });

  it('returns Problem Details for an unsupported content type', async (t) => {
    const app = createTestApp(t);

    const response = await app.inject({
      method: 'POST',
      url: '/api/users',
      headers: { 'content-type': 'application/xml' },
      payload: '<user />',
    });

    assert.equal(response.statusCode, 415);
    assert.match(response.headers['content-type'], /^application\/json/);
    assert.equal(response.json().type, '/problems/validation-error');
    assert.equal(response.json().status, 415);
    assert.equal(typeof response.json().title, 'string');
  });

  it('returns internal-error for an unexpected exception', async (t) => {
    const app = createTestApp(t);

    app.get('/unexpected-test-error', async () => {
      throw new Error('unexpected test error');
    });

    const response = await app.inject({
      method: 'GET',
      url: '/unexpected-test-error',
    });

    assert.equal(response.statusCode, 500);
    assert.match(response.headers['content-type'], /^application\/json/);
    assert.deepEqual(response.json(), {
      type: '/problems/internal-error',
      title: 'Internal server error',
      status: 500,
    });
  });

  it('returns a Problem Details response for a body that is too large', async (t) => {
    const app = createTestApp(t);
    const response = await app.inject({
      method: 'POST',
      url: '/api/users',
      headers: { 'content-type': 'application/json' },
      payload: JSON.stringify({
        email: 'big@example.com',
        password: 'x'.repeat(2 * 1024 * 1024),
      }),
    });

    assert.equal(response.statusCode, 413);
    assert.match(response.headers['content-type'], /^application\/json/);
    assert.equal(response.json().type, '/problems/validation-error');
    assert.equal(response.json().status, 413);
    assert.equal(typeof response.json().title, 'string');
  });
});
