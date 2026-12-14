import assert from 'node:assert/strict';
import { after, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import createApp from '../src/app.js';
import { createPool } from '../src/db.js';

const staticRoot = fileURLToPath(new URL('../test-fixtures/static', import.meta.url));
const testDatabaseUrl = process.env.TEST_DATABASE_URL;

assert.ok(testDatabaseUrl, 'TEST_DATABASE_URL must be set for the test suite');

const pool = createPool(testDatabaseUrl);
const app = createApp(pool, { logger: false, staticRoot });

after(async () => {
  await app.close();
  await pool.end();
});

const getJson = async (url) => {
  const response = await app.inject({ method: 'GET', url });

  return { response, body: response.json() };
};

describe('GET /api/promos', () => {
  it('returns promo blocks with complete products from PostgreSQL', async () => {
    const { response, body } = await getJson('/api/promos');

    assert.equal(response.statusCode, 200);
    assert.match(response.headers['content-type'], /^application\/json/);
    assert.ok(Array.isArray(body));
    assert.ok(body.length >= 2);

    for (const promo of body) {
      assert.equal(typeof promo.id, 'string');
      assert.equal(typeof promo.title, 'string');
      assert.equal(typeof promo.text, 'string');
      assert.equal(typeof promo.product, 'object');
      assert.equal(typeof promo.product.id, 'string');
      assert.equal(Number.isInteger(promo.product.price.amount), true);
      assert.equal(promo.product.price.currency, 'RUB');
      assert.equal(promo.product.available, true);

      const productResponse = await getJson(`/api/products/${promo.product.id}`);

      assert.equal(productResponse.response.statusCode, 200);
      assert.deepEqual(promo.product, productResponse.body);
    }
  });
});
