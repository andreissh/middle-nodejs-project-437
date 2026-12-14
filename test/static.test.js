import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import createApp from '../src/app.js';

describe('static files', () => {
  it('serves the placeholder page at / on the same server', async (t) => {
    const app = createApp({ query: async () => {} }, { logger: false });
    t.after(() => app.close());

    const response = await app.inject({ method: 'GET', url: '/' });

    assert.equal(response.statusCode, 200);
    assert.match(response.headers['content-type'], /^text\/html/);
    assert.match(response.payload, /API магазина запущено/);
  });
});
