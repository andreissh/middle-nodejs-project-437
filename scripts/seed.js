import { createPool } from '../src/db.js';
import { seedCatalog } from '../src/seed.js';

const databaseUrl = process.env.DATABASE_URL;

if (!databaseUrl) {
  throw new Error('DATABASE_URL is required to seed the catalog');
}

const pool = createPool(databaseUrl);

try {
  const seeded = await seedCatalog(pool);
  console.log(
    `Catalog seed complete: ${seeded.categories} categories, `
    + `${seeded.products} products, ${seeded.promos} promos`,
  );
} finally {
  await pool.end();
}
