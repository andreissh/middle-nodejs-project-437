import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import createApp from '../src/app.js';
import { createPool } from '../src/db.js';

const staticRoot = fileURLToPath(new URL('../test-fixtures/static', import.meta.url));
const testDatabaseUrl = process.env.TEST_DATABASE_URL;

describe('GET /api/categories', () => {
  it('returns categories from PostgreSQL with string identifiers', async (t) => {
    assert.ok(testDatabaseUrl, 'TEST_DATABASE_URL must be set for the test suite');

    const pool = createPool(testDatabaseUrl);
    const app = createApp(pool, { logger: false, staticRoot });

    t.after(async () => {
      await app.close();
      await pool.end();
    });

    const response = await app.inject({ method: 'GET', url: '/api/categories' });

    assert.equal(response.statusCode, 200);
    assert.match(response.headers['content-type'], /^application\/json/);

    const categories = response.json();

    assert.ok(Array.isArray(categories));
    assert.ok(categories.length >= 3);
    assert.deepEqual(
      categories.map((category) => category.slug).sort(),
      ['materinskie-platy', 'processory', 'videokarty'],
    );

    for (const category of categories) {
      assert.deepEqual(Object.keys(category).sort(), ['id', 'name', 'slug']);
      assert.equal(typeof category.id, 'string');
      assert.match(category.id, /^\d+$/);
      assert.equal(typeof category.slug, 'string');
      assert.equal(typeof category.name, 'string');
    }
  });
});
