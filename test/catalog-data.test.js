import assert from 'node:assert/strict';
import { after, describe, it } from 'node:test';
import { createPool } from '../src/db.js';
import { seedCatalog } from '../src/seed.js';

const testDatabaseUrl = process.env.TEST_DATABASE_URL;

assert.ok(testDatabaseUrl, 'TEST_DATABASE_URL must be set for the test suite');

const pool = createPool(testDatabaseUrl);

after(() => pool.end());

describe('catalog seed data', () => {
  it('satisfies the required catalog composition', async () => {
    const categoriesResult = await pool.query(`
      SELECT c.id, COUNT(p.id)::int AS product_count
      FROM categories c
      LEFT JOIN products p ON p.category_id = c.id
      GROUP BY c.id
    `);

    assert.ok(categoriesResult.rowCount >= 3, 'at least three categories');

    for (const category of categoriesResult.rows) {
      assert.ok(
        category.product_count >= 2,
        'every category must contain at least two products',
      );
    }

    const productsResult = await pool.query(`
      SELECT
        COUNT(*)::int AS product_count,
        COUNT(*) FILTER (WHERE NOT available)::int AS unavailable_count,
        COUNT(*) FILTER (WHERE image_url IS NULL)::int AS without_image_count,
        COUNT(DISTINCT price_amount)::int AS distinct_prices,
        MIN(price_amount)::int AS min_price,
        MAX(price_amount)::int AS max_price
      FROM products
    `);
    const products = productsResult.rows[0];

    assert.ok(products.product_count >= 12, 'at least twelve products');
    assert.ok(
      Math.ceil(products.product_count / 6) >= 2,
      'the catalog must have at least two pages at perPage=6',
    );
    assert.ok(products.unavailable_count >= 1, 'at least one unavailable product');
    assert.ok(products.without_image_count >= 1, 'at least one product without an image');
    assert.ok(products.distinct_prices >= 3, 'prices must differ');
    assert.ok(
      products.max_price / products.min_price >= 10,
      'prices must span at least an order of magnitude',
    );

    const imageUrls = await pool.query(`
      SELECT image_url
      FROM products
      WHERE image_url IS NOT NULL
    `);

    for (const row of imageUrls.rows) {
      assert.match(row.image_url, /^\/images\/.+\.svg$/);
    }
  });

  it('has promos only for distinct available products', async () => {
    const result = await pool.query(`
      SELECT pr.id, pr.product_id, p.available
      FROM promos pr
      JOIN products p ON p.id = pr.product_id
      ORDER BY pr.id
    `);

    assert.ok(result.rowCount >= 2, 'at least two promos');

    const productIds = new Set();

    for (const promo of result.rows) {
      assert.equal(promo.available, true, 'a promo must point to an available product');
      assert.equal(
        productIds.has(promo.product_id),
        false,
        'one product must not be used in two promos',
      );
      productIds.add(promo.product_id);
    }
  });

  it('can be applied again without creating duplicate catalog rows', async () => {
    const countsQuery = `
      SELECT
        (SELECT COUNT(*) FROM categories)::int AS categories,
        (SELECT COUNT(*) FROM products)::int AS products,
        (SELECT COUNT(*) FROM promos)::int AS promos
    `;

    const before = (await pool.query(countsQuery)).rows[0];

    await seedCatalog(pool);

    const afterCounts = (await pool.query(countsQuery)).rows[0];

    assert.deepEqual(afterCounts, before);
  });
});
