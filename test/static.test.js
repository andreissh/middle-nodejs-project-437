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

describe('static files and SPA fallback', () => {
  it('serves index.html at /', async (t) => {
    const app = createTestApp(t);

    const response = await app.inject({ method: 'GET', url: '/' });

    assert.equal(response.statusCode, 200);
    assert.match(response.headers['content-type'], /^text\/html/);
    assert.match(response.payload, /test-index/);
  });

  it('serves index.html for SPA routes', async (t) => {
    const app = createTestApp(t);

    for (const url of ['/cart', '/account', '/products/1']) {
      const response = await app.inject({ method: 'GET', url });

      assert.equal(response.statusCode, 200);
      assert.match(response.headers['content-type'], /^text\/html/);
      assert.match(response.payload, /test-index/);
    }
  });

  it('serves an existing static file with its own content type', async (t) => {
    const app = createTestApp(t);

    const response = await app.inject({ method: 'GET', url: '/assets/app.js' });

    assert.equal(response.statusCode, 200);
    assert.match(response.headers['content-type'], /^(text|application)\/javascript/);
    assert.match(response.payload, /test static asset/);
    assert.doesNotMatch(response.payload, /test-index/);
  });

  it('returns a Problem Details JSON response for an unknown API path', async (t) => {
    const app = createTestApp(t);

    const response = await app.inject({ method: 'GET', url: '/api/nothing-here' });

    assert.equal(response.statusCode, 404);
    assert.match(response.headers['content-type'], /^application\/json/);
    assert.deepEqual(response.json(), {
      type: '/problems/not-found',
      title: 'Resource not found',
      status: 404,
    });
  });

  it('returns a Problem Details JSON response for the bare /api path', async (t) => {
    const app = createTestApp(t);
    const response = await app.inject({ method: 'GET', url: '/api' });

    assert.equal(response.statusCode, 404);
    assert.match(response.headers['content-type'], /^application\/json/);
    assert.equal(response.json().type, '/problems/not-found');
    assert.equal(response.json().status, 404);
  });

  it('returns a JSON 404 for any API path when the frontend is missing', async (t) => {
    const app = createApp(
      { query: async () => {} },
      {
        logger: false,
        staticRoot: fileURLToPath(new URL('../test-fixtures/missing-public', import.meta.url)),
      },
    );
    t.after(() => app.close());

    const response = await app.inject({ method: 'GET', url: '/api/nothing-here' });

    assert.equal(response.statusCode, 404);
    assert.deepEqual(response.json(), {
      type: '/problems/not-found',
      title: 'Resource not found',
      status: 404,
    });
  });
});
