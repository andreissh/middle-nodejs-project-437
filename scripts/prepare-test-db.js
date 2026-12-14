import pg from 'pg';
import { createPool } from '../src/db.js';
import { runMigrations } from '../src/migrations.js';
import { seedCatalog } from '../src/seed.js';

const { Pool } = pg;

const testDatabaseUrl = process.env.TEST_DATABASE_URL;

if (!testDatabaseUrl) {
  throw new Error('TEST_DATABASE_URL is required to prepare the test database');
}

const testUrl = new URL(testDatabaseUrl);

if (!['postgres:', 'postgresql:'].includes(testUrl.protocol)) {
  throw new Error('TEST_DATABASE_URL must use postgres:// or postgresql://');
}

const testDatabaseName = decodeURIComponent(testUrl.pathname.slice(1));

if (!/^[A-Za-z_][A-Za-z0-9_]*_test$/.test(testDatabaseName)) {
  throw new Error('Test database name must end with _test');
}

if (process.env.DATABASE_URL) {
  let appUrl;

  try {
    appUrl = new URL(process.env.DATABASE_URL);
  } catch {
    throw new Error('DATABASE_URL must be a valid URL');
  }

  if (
    appUrl.hostname === testUrl.hostname
    && appUrl.port === testUrl.port
    && appUrl.pathname === testUrl.pathname
  ) {
    throw new Error('TEST_DATABASE_URL must point to a separate database from DATABASE_URL');
  }
}

const adminUrl = new URL(testDatabaseUrl);
adminUrl.pathname = '/postgres';

const adminPool = new Pool({
  connectionString: adminUrl.toString(),
  connectionTimeoutMillis: 5000,
});

try {
  const existing = await adminPool.query(
    'SELECT 1 FROM pg_database WHERE datname = $1',
    [testDatabaseName],
  );

  if (existing.rowCount === 0) {
    await adminPool.query(`CREATE DATABASE "${testDatabaseName}"`);
    console.log(`Created test database "${testDatabaseName}"`);
  }
} finally {
  await adminPool.end();
}

const pool = createPool(testDatabaseUrl);

try {
  await pool.query('DROP SCHEMA IF EXISTS public CASCADE');
  await pool.query('CREATE SCHEMA public');
  const applied = await runMigrations(pool);
  await seedCatalog(pool);
  console.log(`Test database "${testDatabaseName}" is ready`);
  console.log(`Migrations applied: ${applied.length}`);
} finally {
  await pool.end();
}
