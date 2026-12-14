import { createPool } from '../src/db.js';
import { runMigrations } from '../src/migrations.js';

const databaseUrl = process.env.DATABASE_URL;

if (!databaseUrl) {
  throw new Error('DATABASE_URL is required to run migrations');
}

const pool = createPool(databaseUrl);

try {
  const applied = await runMigrations(pool);
  console.log(`Applied migrations: ${applied.length}`);
} finally {
  await pool.end();
}
