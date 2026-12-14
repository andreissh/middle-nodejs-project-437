import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import createApp from '../src/app.js';

const missingStaticRoot = fileURLToPath(new URL('../test-fixtures/missing-public', import.meta.url));

describe('GET /api/health', () => {
  it('returns 200 with exactly {"status":"ok"}', async (t) => {
    const app = createApp({ query: async () => {} }, { logger: false });
    t.after(() => app.close());

    const response = await app.inject({ method: 'GET', url: '/api/health' });

    assert.equal(response.statusCode, 200);
    assert.match(response.headers['content-type'], /^application\/json/);
    assert.equal(response.payload, '{"status":"ok"}');
  });

  it('does not query the database', async (t) => {
    let queryCalled = false;
    const pool = {
      query: async () => {
        queryCalled = true;
        throw new Error('The health route must not query the database');
      },
    };
    const app = createApp(pool, { logger: false });
    t.after(() => app.close());

    const response = await app.inject({ method: 'GET', url: '/api/health' });

    assert.equal(response.statusCode, 200);
    assert.equal(queryCalled, false);
  });

  it('works when the built frontend is missing', async (t) => {
    const app = createApp(
      { query: async () => {} },
      { logger: false, staticRoot: missingStaticRoot },
    );
    t.after(() => app.close());

    const response = await app.inject({ method: 'GET', url: '/api/health' });

    assert.equal(response.statusCode, 200);
    assert.equal(response.payload, '{"status":"ok"}');
  });
});
