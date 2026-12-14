import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import createApp from '../src/app.js';

const staticRoot = fileURLToPath(new URL('../test-fixtures/static', import.meta.url));

const createTestApp = (t) => {
  const app = createApp({ query: async () => {} }, { logger: false, staticRoot });
  t.after(() => app.close());
  return app;
};

describe('catalog stubs', () => {
  it('returns a non-empty list of categories', async (t) => {
    const app = createTestApp(t);

    const response = await app.inject({ method: 'GET', url: '/api/categories' });

    assert.equal(response.statusCode, 200);
    const body = response.json();
    assert.ok(Array.isArray(body));
    assert.ok(body.length >= 2);
    for (const category of body) {
      assert.equal(typeof category.id, 'string');
      assert.equal(typeof category.slug, 'string');
      assert.equal(typeof category.name, 'string');
    }
  });

  it('returns a product page with items and meta', async (t) => {
    const app = createTestApp(t);

    const response = await app.inject({ method: 'GET', url: '/api/products' });

    assert.equal(response.statusCode, 200);
    const body = response.json();
    assert.ok(Array.isArray(body.items));
    assert.ok(body.items.length >= 2);
    assert.deepEqual(Object.keys(body.meta).sort(), [
      'page',
      'perPage',
      'total',
      'totalPages',
    ]);
    assert.equal(body.meta.page, 1);
    assert.equal(body.meta.perPage, 6);
    assert.equal(body.meta.total, body.items.length);
    assert.equal(body.meta.totalPages, 1);

    for (const product of body.items) {
      assert.equal(typeof product.id, 'string');
      assert.equal(typeof product.slug, 'string');
      assert.equal(typeof product.name, 'string');
      assert.equal(typeof product.description, 'string');
      assert.equal(typeof product.categoryId, 'string');
      assert.equal(typeof product.available, 'boolean');
      assert.equal(Number.isInteger(product.price.amount), true);
      assert.equal(product.price.currency, 'RUB');
      assert.equal(typeof product.imageUrl, 'string');
    }
  });

  it('nests a complete product into every promo', async (t) => {
    const app = createTestApp(t);
    const productsResponse = await app.inject({ method: 'GET', url: '/api/products' });
    const products = productsResponse.json().items;
    const productsById = new Map(products.map((product) => [product.id, product]));

    const response = await app.inject({ method: 'GET', url: '/api/promos' });

    assert.equal(response.statusCode, 200);
    const promos = response.json();
    assert.ok(Array.isArray(promos));
    assert.ok(promos.length >= 2);
    for (const promo of promos) {
      assert.equal(typeof promo.id, 'string');
      assert.equal(typeof promo.title, 'string');
      assert.equal(typeof promo.text, 'string');
      assert.deepEqual(promo.product, productsById.get(promo.product.id));
    }
  });

  it('returns a product by id and 404 for an unknown id', async (t) => {
    const app = createTestApp(t);
    const productsResponse = await app.inject({ method: 'GET', url: '/api/products' });
    const [product] = productsResponse.json().items;

    const found = await app.inject({ method: 'GET', url: `/api/products/${product.id}` });
    const missing = await app.inject({ method: 'GET', url: '/api/products/does-not-exist' });

    assert.equal(found.statusCode, 200);
    assert.deepEqual(found.json(), product);
    assert.equal(missing.statusCode, 404);
    assert.deepEqual(missing.json(), {
      type: '/problems/not-found',
      title: 'Resource not found',
      status: 404,
    });
  });

  it('returns 401 unauthorized for /api/me while auth is not implemented', async (t) => {
    const app = createTestApp(t);

    const response = await app.inject({ method: 'GET', url: '/api/me' });

    assert.equal(response.statusCode, 401);
    assert.match(response.headers['content-type'], /^application\/json/);
    assert.deepEqual(response.json(), {
      type: '/problems/unauthorized',
      title: 'Unauthorized',
      status: 401,
    });
  });
});
