import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createPool } from '../src/db.js';
import { runMigrations } from '../src/migrations.js';

describe('test database', () => {
  it('is available through the production pool factory', async () => {
    const testDatabaseUrl = process.env.TEST_DATABASE_URL;

    assert.ok(testDatabaseUrl, 'TEST_DATABASE_URL must be set for the test suite');

    const pool = createPool(testDatabaseUrl);

    try {
      const result = await pool.query('SELECT current_database() AS name');
      const expectedName = decodeURIComponent(new URL(testDatabaseUrl).pathname.slice(1));

      assert.equal(result.rows[0].name, expectedName);
    } finally {
      await pool.end();
    }
  });

  it('does not reapply migrations that are already applied', async () => {
    const testDatabaseUrl = process.env.TEST_DATABASE_URL;

    assert.ok(testDatabaseUrl, 'TEST_DATABASE_URL must be set for the test suite');

    const pool = createPool(testDatabaseUrl);

    try {
      const applied = await runMigrations(pool);

      assert.deepEqual(applied, []);
    } finally {
      await pool.end();
    }
  });
});
