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

const getProductCount = async (where = '', params = []) => {
  const result = await pool.query(
    `SELECT COUNT(*)::int AS count FROM products ${where}`,
    params,
  );

  return result.rows[0].count;
};

const assertProductShape = (product) => {
  for (const field of ['id', 'slug', 'name', 'description', 'price', 'categoryId', 'available']) {
    assert.ok(Object.hasOwn(product, field), `product.${field} is required`);
  }

  assert.equal(typeof product.id, 'string');
  assert.match(product.id, /^\d+$/);
  assert.equal(typeof product.slug, 'string');
  assert.equal(typeof product.name, 'string');
  assert.equal(typeof product.description, 'string');
  assert.equal(typeof product.categoryId, 'string');
  assert.equal(typeof product.available, 'boolean');
  assert.equal(Number.isInteger(product.price.amount), true);
  assert.equal(product.price.currency, 'RUB');

  if ('imageUrl' in product) {
    assert.equal(typeof product.imageUrl, 'string');
    assert.notEqual(product.imageUrl, '');
    assert.match(product.imageUrl, /^\/images\//);
  }
};

describe('catalog API', () => {
  it('returns the first page with default pagination and correct meta', async () => {
    const total = await getProductCount();
    const { response, body } = await getJson('/api/products');

    assert.equal(response.statusCode, 200);
    assert.match(response.headers['content-type'], /^application\/json/);
    assert.deepEqual(Object.keys(body).sort(), ['items', 'meta']);
    assert.deepEqual(Object.keys(body.meta).sort(), ['page', 'perPage', 'total', 'totalPages']);
    assert.equal(body.meta.page, 1);
    assert.equal(body.meta.perPage, 6);
    assert.equal(body.meta.total, total);
    assert.equal(body.meta.totalPages, Math.ceil(total / 6));
    assert.equal(body.items.length, Math.min(6, total));
    body.items.forEach(assertProductShape);
  });

  it('paginates without overlapping items and handles a page beyond the last', async () => {
    const total = await getProductCount();
    const first = await getJson('/api/products?page=1');
    const second = await getJson('/api/products?page=2');

    assert.ok(total >= 12, 'the seed must contain at least 12 products');
    assert.equal(first.body.items.length, 6);
    assert.equal(second.body.items.length, 6);
    assert.equal(second.body.meta.page, 2);
    assert.equal(second.body.meta.total, total);
    assert.equal(second.body.meta.totalPages, Math.ceil(total / 6));

    const firstIds = new Set(first.body.items.map((product) => product.id));

    assert.ok(second.body.items.every((product) => !firstIds.has(product.id)));

    const beyondPage = second.body.meta.totalPages + 1;
    const beyond = await getJson(`/api/products?page=${beyondPage}`);

    assert.equal(beyond.response.statusCode, 200);
    assert.deepEqual(beyond.body.items, []);
    assert.equal(beyond.body.meta.page, beyondPage);
    assert.equal(beyond.body.meta.total, total);
    assert.equal(beyond.body.meta.totalPages, Math.ceil(total / 6));
  });

  it('returns unavailable products and products without an image in the catalog', async () => {
    const { response, body } = await getJson('/api/products?perPage=48');

    assert.equal(response.statusCode, 200);
    assert.ok(body.items.some((product) => product.available === false));
    assert.ok(body.items.some((product) => !('imageUrl' in product)));
    assert.equal(body.items.length, body.meta.total);
  });

  it('filters by category and treats an empty category as no filter', async () => {
    const total = await getProductCount();
    const categoriesResponse = await getJson('/api/categories');
    const category = categoriesResponse.body[0];
    const expectedCount = await getProductCount(
      'WHERE category_id = $1::bigint',
      [category.id],
    );

    const filtered = await getJson(
      `/api/products?category=${encodeURIComponent(category.slug)}&perPage=48`,
    );

    assert.equal(filtered.response.statusCode, 200);
    assert.ok(filtered.body.meta.total > 0);
    assert.ok(filtered.body.meta.total < total);
    assert.equal(filtered.body.meta.total, expectedCount);
    assert.equal(filtered.body.items.length, expectedCount);
    assert.ok(filtered.body.items.every((product) => product.categoryId === category.id));

    const emptyFilter = await getJson('/api/products?category=');

    assert.equal(emptyFilter.response.statusCode, 200);
    assert.equal(emptyFilter.body.meta.total, total);
    assert.equal(emptyFilter.body.items.length, 6);
  });

  it('filters by price with inclusive bounds and returns an empty result for an inverted range', async () => {
    const total = await getProductCount();
    const maxPrice = 20000;
    const maxResult = await getJson(`/api/products?priceMax=${maxPrice}&perPage=48`);
    const expectedMaxCount = await getProductCount(
      'WHERE price_amount <= $1::bigint',
      [maxPrice],
    );

    assert.equal(maxResult.response.statusCode, 200);
    assert.ok(maxResult.body.meta.total > 0);
    assert.ok(maxResult.body.meta.total < total);
    assert.equal(maxResult.body.meta.total, expectedMaxCount);
    assert.ok(maxResult.body.items.every((product) => product.price.amount <= maxPrice));

    const minPrice = 100000;
    const minResult = await getJson(`/api/products?priceMin=${minPrice}&perPage=48`);
    const expectedMinCount = await getProductCount(
      'WHERE price_amount >= $1::bigint',
      [minPrice],
    );

    assert.equal(minResult.response.statusCode, 200);
    assert.ok(minResult.body.meta.total > 0);
    assert.ok(minResult.body.items.every((product) => product.price.amount >= minPrice));
    assert.equal(minResult.body.meta.total, expectedMinCount);

    const minPriceResult = await pool.query(
      'SELECT MIN(price_amount)::int AS price FROM products',
    );
    const exactPrice = minPriceResult.rows[0].price;
    const exactResult = await getJson(
      `/api/products?priceMin=${exactPrice}&priceMax=${exactPrice}&perPage=48`,
    );
    const expectedExactCount = await getProductCount(
      'WHERE price_amount = $1::bigint',
      [exactPrice],
    );

    assert.equal(exactResult.response.statusCode, 200);
    assert.ok(exactResult.body.meta.total > 0);
    assert.equal(exactResult.body.meta.total, expectedExactCount);
    assert.ok(exactResult.body.items.every((product) => product.price.amount === exactPrice));

    const inverted = await getJson('/api/products?priceMin=100000&priceMax=1000');

    assert.equal(inverted.response.statusCode, 200);
    assert.deepEqual(inverted.body.items, []);
    assert.equal(inverted.body.meta.total, 0);
    assert.equal(inverted.body.meta.totalPages, 0);
  });

  it('searches by a case-insensitive substring of the name', async () => {
    const total = await getProductCount();
    const lower = await getJson('/api/products?q=rtx&perPage=48');
    const upper = await getJson('/api/products?q=RTX&perPage=48');

    assert.equal(lower.response.statusCode, 200);
    assert.ok(lower.body.meta.total > 0);
    assert.ok(lower.body.meta.total < total);
    assert.equal(lower.body.meta.total, upper.body.meta.total);
    assert.deepEqual(
      lower.body.items.map((product) => product.id).sort(),
      upper.body.items.map((product) => product.id).sort(),
    );
    assert.ok(lower.body.items.every((product) => product.name.toLowerCase().includes('rtx')));

    const literalPercent = await getJson('/api/products?q=%25&perPage=48');

    assert.equal(literalPercent.response.statusCode, 200);
    assert.deepEqual(literalPercent.body.items, []);
    assert.equal(literalPercent.body.meta.total, 0);
  });

  it('filters by availability while keeping unavailable products without the filter', async () => {
    const total = await getProductCount();
    const available = await getJson('/api/products?available=true&perPage=48');
    const expectedAvailable = await getProductCount('WHERE available = TRUE');
    const all = await getJson('/api/products?perPage=48');

    assert.equal(available.response.statusCode, 200);
    assert.ok(available.body.meta.total > 0);
    assert.ok(available.body.meta.total < total);
    assert.equal(available.body.meta.total, expectedAvailable);
    assert.ok(available.body.items.every((product) => product.available === true));
    assert.ok(all.body.items.some((product) => product.available === false));
  });

  it('combines several filters in one request', async () => {
    const total = await getProductCount();
    const categoriesResponse = await getJson('/api/categories');
    const category = categoriesResponse.body.find((item) => item.slug === 'videokarty');
    const searchParams = new URLSearchParams({
      category: category.slug,
      q: 'rtx',
      priceMin: '30000',
      priceMax: '60000',
      available: 'true',
      perPage: '48',
    });

    const { response, body } = await getJson(`/api/products?${searchParams}`);

    assert.equal(response.statusCode, 200);
    assert.ok(body.meta.total > 0);
    assert.ok(body.meta.total < total);

    for (const product of body.items) {
      assert.equal(product.categoryId, category.id);
      assert.match(product.name, /rtx/i);
      assert.ok(product.price.amount >= 30000 && product.price.amount <= 60000);
      assert.equal(product.available, true);
    }
  });

  it('treats empty filter values as absent', async () => {
    const total = await getProductCount();
    const { response, body } = await getJson(
      '/api/products?category=&q=&priceMin=&priceMax=&available=',
    );

    assert.equal(response.statusCode, 200);
    assert.equal(body.meta.page, 1);
    assert.equal(body.meta.perPage, 6);
    assert.equal(body.meta.total, total);
    assert.equal(body.items.length, 6);
  });

  it('returns an empty catalog page for filters that match nothing', async () => {
    const urls = [
      '/api/products?category=no-such-category&perPage=48',
      '/api/products?q=no-such-product&perPage=48',
    ];

    for (const url of urls) {
      const { response, body } = await getJson(url);

      assert.equal(response.statusCode, 200);
      assert.deepEqual(body.items, []);
      assert.equal(body.meta.total, 0);
      assert.equal(body.meta.totalPages, 0);
    }
  });

  it('returns validation-error for invalid query parameters', async () => {
    const invalidUrls = [
      '/api/products?page=0',
      '/api/products?page=-1',
      '/api/products?page=abc',
      '/api/products?page=1.5',
      '/api/products?perPage=0',
      '/api/products?perPage=49',
      '/api/products?perPage=abc',
      '/api/products?priceMin=abc',
      '/api/products?priceMax=1.5',
      '/api/products?available=maybe',
    ];

    for (const url of invalidUrls) {
      const { response, body } = await getJson(url);

      assert.equal(response.statusCode, 400, url);
      assert.match(response.headers['content-type'], /^application\/json/);
      assert.equal(body.type, '/problems/validation-error');
      assert.equal(body.status, 400);
    }
  });

  it('returns a product by id and 404 for unknown or invalid ids', async () => {
    const all = await getJson('/api/products?perPage=48');
    const withImage = all.body.items.find((product) => 'imageUrl' in product);
    const withoutImage = all.body.items.find((product) => !('imageUrl' in product));

    for (const product of [withImage, withoutImage]) {
      const { response, body } = await getJson(`/api/products/${product.id}`);

      assert.equal(response.statusCode, 200);
      assert.deepEqual(body, product);
    }

    const invalidIds = [
      'not-a-number',
      '0',
      '999999999999999999999999999999',
      '999999999',
    ];

    for (const id of invalidIds) {
      const { response, body } = await getJson(`/api/products/${id}`);

      assert.equal(response.statusCode, 404, id);
      assert.match(response.headers['content-type'], /^application\/json/);
      assert.deepEqual(body, {
        type: '/problems/not-found',
        title: 'Resource not found',
        status: 404,
      });
    }
  });
});
