import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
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

const setCookies = (response) => {
  const value = response.headers['set-cookie'];

  if (!value) {
    return [];
  }

  return Array.isArray(value) ? value : [value];
};

const getSessionCookie = (response) => {
  const cookie = setCookies(response)
    .find((line) => line.startsWith('session_id='));

  return cookie ? cookie.split(';')[0] : null;
};

const getJson = async (url, cookie) => {
  const response = await app.inject({
    method: 'GET',
    url,
    headers: cookie ? { cookie } : {},
  });

  return { response, body: response.json() };
};

const postOrder = (cookie, payload) => app.inject({
  method: 'POST',
  url: '/api/orders',
  headers: cookie ? { cookie } : {},
  payload,
});

const registerUser = async (prefix) => {
  const response = await app.inject({
    method: 'POST',
    url: '/api/users',
    payload: {
      email: `${prefix}-${randomUUID()}@example.com`,
      password: 'secret1',
    },
  });

  assert.equal(response.statusCode, 201);

  const cookie = getSessionCookie(response);

  assert.ok(cookie, 'registration must open a session');

  return {
    cookie,
    user: response.json(),
  };
};

const getCatalog = async () => {
  const { response, body } = await getJson('/api/products?perPage=48');

  assert.equal(response.statusCode, 200);

  return body.items;
};

const pickupShipping = {
  method: 'pickup',
  recipientName: 'Иван',
  phone: '+70000000000',
};

const deliveryShipping = {
  method: 'delivery',
  recipientName: 'Иван',
  phone: '+70000000000',
  address: 'ул. Тестовая, 1',
};

const expectUnauthorized = (response) => {
  assert.equal(response.statusCode, 401);
  assert.match(response.headers['content-type'], /^application\/json/);
  assert.equal(response.json().type, '/problems/unauthorized');
  assert.equal(response.json().status, 401);
};

describe('orders API', () => {
  it('requires authentication for all order operations', async () => {
    expectUnauthorized(await postOrder(null, {}));
    expectUnauthorized((await getJson('/api/orders')).response);
    expectUnauthorized((await getJson('/api/orders/1')).response);
  });

  it('returns validation-error for malformed order bodies', async () => {
    const { cookie } = await registerUser('order-validation');
    const products = await getCatalog();
    const product = products.find((item) => item.available);
    const invalidPayloads = [
      { shipping: deliveryShipping },
      { items: [], shipping: deliveryShipping },
      {
        items: [{ productId: product.id, quantity: 100 }],
        shipping: deliveryShipping,
      },
      {
        items: [{ productId: product.id, quantity: 0 }],
        shipping: deliveryShipping,
      },
      {
        items: [{ productId: product.id, quantity: 1.5 }],
        shipping: deliveryShipping,
      },
      {
        items: [{ productId: product.id, quantity: '1' }],
        shipping: deliveryShipping,
      },
      {
        items: [{ quantity: 1 }],
        shipping: deliveryShipping,
      },
      {
        items: [{ productId: product.id, quantity: 1 }],
        shipping: { ...deliveryShipping, recipientName: '   ' },
      },
      {
        items: [{ productId: product.id, quantity: 1 }],
        shipping: { ...deliveryShipping, phone: '   ' },
      },
      {
        items: [{ productId: product.id, quantity: 1 }],
        shipping: { ...deliveryShipping, method: 'courier' },
      },
    ];

    for (const payload of invalidPayloads) {
      const response = await postOrder(cookie, payload);

      assert.equal(response.statusCode, 400);
      assert.match(response.headers['content-type'], /^application\/json/);
      assert.equal(response.json().type, '/problems/validation-error');
      assert.equal(response.json().status, 400);
    }

    const orders = await getJson('/api/orders', cookie);

    assert.equal(orders.response.statusCode, 200);
    assert.deepEqual(orders.body, []);
  });

  it('reports address-required only after the rest of the form is valid', async () => {
    const { cookie } = await registerUser('order-address');
    const products = await getCatalog();
    const product = products.find((item) => item.available);
    const items = [{ productId: product.id, quantity: 1 }];
    const shippingWithoutAddress = {
      method: 'delivery',
      recipientName: 'Иван',
      phone: '+70000000000',
    };

    const missingAddress = await postOrder(cookie, {
      items,
      shipping: shippingWithoutAddress,
    });
    const spacesAddress = await postOrder(cookie, {
      items,
      shipping: { ...shippingWithoutAddress, address: '   ' },
    });
    const missingNameAndAddress = await postOrder(cookie, {
      items,
      shipping: {
        ...shippingWithoutAddress,
        recipientName: '   ',
      },
    });
    const emptyItemsAndNoAddress = await postOrder(cookie, {
      items: [],
      shipping: shippingWithoutAddress,
    });

    for (const response of [missingAddress, spacesAddress]) {
      assert.equal(response.statusCode, 400);
      assert.equal(response.json().type, '/problems/address-required');
      assert.equal(response.json().status, 400);
    }

    for (const response of [missingNameAndAddress, emptyItemsAndNoAddress]) {
      assert.equal(response.statusCode, 400);
      assert.equal(response.json().type, '/problems/validation-error');
      assert.equal(response.json().status, 400);
    }
  });

  it('rejects the whole order and lists every unavailable product', async () => {
    const { cookie } = await registerUser('order-unavailable');
    const products = await getCatalog();
    const availableProduct = products.find((item) => item.available);
    const unavailableProduct = products.find((item) => !item.available);
    const response = await postOrder(cookie, {
      items: [
        { productId: availableProduct.id, quantity: 1 },
        { productId: unavailableProduct.id, quantity: 2 },
        { productId: '999999999', quantity: 1 },
        { productId: 'not-a-product-id', quantity: 1 },
      ],
      shipping: pickupShipping,
    });

    assert.equal(response.statusCode, 400);
    assert.match(response.headers['content-type'], /^application\/json/);

    const body = response.json();

    assert.equal(body.type, '/problems/unavailable-items');
    assert.equal(body.status, 400);
    assert.equal(typeof body.title, 'string');
    assert.deepEqual(
      [...body.unavailableProductIds].sort(),
      [unavailableProduct.id, '999999999', 'not-a-product-id'].sort(),
    );
    assert.equal(body.unavailableProductIds.includes(availableProduct.id), false);

    const orders = await getJson('/api/orders', cookie);

    assert.equal(orders.response.statusCode, 200);
    assert.deepEqual(orders.body, []);
  });

  it('creates a delivery order with server-side total and snapshots', async () => {
    const { cookie, user } = await registerUser('order-delivery');
    const products = await getCatalog();
    const [first, second] = products.filter((item) => item.available);
    const payload = {
      items: [
        { productId: first.id, quantity: 2, priceAtPurchase: { amount: 1, currency: 'RUB' } },
        { productId: second.id, quantity: 1 },
      ],
      shipping: {
        ...deliveryShipping,
        recipientName: '  Иван  ',
        phone: '  +70000000000  ',
        address: '  ул. Тестовая, 1  ',
      },
      total: { amount: 1, currency: 'RUB' },
      userId: user.id,
    };
    const response = await postOrder(cookie, payload);

    assert.equal(response.statusCode, 201);
    assert.match(response.headers['content-type'], /^application\/json/);

    const order = response.json();
    const expectedTotal = first.price.amount * 2 + second.price.amount;

    assert.match(order.id, /^\d+$/);
    assert.deepEqual(Object.keys(order).sort(), [
      'createdAt',
      'id',
      'items',
      'shipping',
      'status',
      'total',
    ]);
    assert.equal(order.status, 'paid');
    assert.deepEqual(order.items, [
      {
        productId: first.id,
        productName: first.name,
        priceAtPurchase: { amount: first.price.amount, currency: 'RUB' },
        quantity: 2,
      },
      {
        productId: second.id,
        productName: second.name,
        priceAtPurchase: { amount: second.price.amount, currency: 'RUB' },
        quantity: 1,
      },
    ]);
    assert.deepEqual(order.shipping, deliveryShipping);
    assert.deepEqual(order.total, { amount: expectedTotal, currency: 'RUB' });
    assert.equal(Number.isInteger(order.total.amount), true);
    assert.equal(Number.isNaN(Date.parse(order.createdAt)), false);
    assert.match(order.createdAt, /Z$/);

    const list = await getJson('/api/orders', cookie);
    const detail = await getJson(`/api/orders/${order.id}`, cookie);

    assert.equal(list.response.statusCode, 200);
    assert.deepEqual(list.body, [order]);
    assert.equal(detail.response.statusCode, 200);
    assert.deepEqual(detail.body, order);
  });

  it('creates a pickup order without an address', async () => {
    const { cookie } = await registerUser('order-pickup');
    const products = await getCatalog();
    const product = products.find((item) => item.available);
    const response = await postOrder(cookie, {
      items: [{ productId: product.id, quantity: 1 }],
      shipping: pickupShipping,
    });

    assert.equal(response.statusCode, 201);

    const order = response.json();

    assert.deepEqual(order.shipping, pickupShipping);
    assert.equal('address' in order.shipping, false);
  });

  it('keeps repeated product ids as separate order positions', async () => {
    const { cookie } = await registerUser('order-duplicates');
    const products = await getCatalog();
    const product = products.find((item) => item.available);
    const response = await postOrder(cookie, {
      items: [
        { productId: product.id, quantity: 1 },
        { productId: product.id, quantity: 2 },
      ],
      shipping: pickupShipping,
    });

    assert.equal(response.statusCode, 201);

    const order = response.json();

    assert.equal(order.items.length, 2);
    assert.deepEqual(order.items.map((item) => item.productId), [product.id, product.id]);
    assert.deepEqual(order.items.map((item) => item.quantity), [1, 2]);
    assert.deepEqual(order.total, {
      amount: product.price.amount * 3,
      currency: 'RUB',
    });
  });

  it('returns only the current user orders, newest first, and hides foreign orders', async () => {
    const owner = await registerUser('order-owner');
    const other = await registerUser('order-other');
    const products = await getCatalog();
    const product = products.find((item) => item.available);
    const payload = {
      items: [{ productId: product.id, quantity: 1 }],
      shipping: pickupShipping,
    };
    const firstResponse = await postOrder(owner.cookie, payload);
    const secondResponse = await postOrder(owner.cookie, payload);

    assert.equal(firstResponse.statusCode, 201);
    assert.equal(secondResponse.statusCode, 201);

    const first = firstResponse.json();
    const second = secondResponse.json();
    const ownerOrders = await getJson('/api/orders', owner.cookie);
    const otherOrders = await getJson('/api/orders', other.cookie);

    assert.equal(ownerOrders.response.statusCode, 200);
    assert.deepEqual(ownerOrders.body.map((order) => order.id), [second.id, first.id]);
    assert.equal(otherOrders.response.statusCode, 200);
    assert.deepEqual(otherOrders.body, []);

    for (const id of [first.id, second.id]) {
      const foreignOrder = await getJson(`/api/orders/${id}`, other.cookie);

      assert.equal(foreignOrder.response.statusCode, 404);
      assert.equal(foreignOrder.body.type, '/problems/not-found');
    }

    const ownOrder = await getJson(`/api/orders/${second.id}`, owner.cookie);

    assert.equal(ownOrder.response.statusCode, 200);
    assert.deepEqual(ownOrder.body, second);

    for (const id of ['not-a-number', '0', '999999999', '999999999999999999999999']) {
      const response = await getJson(`/api/orders/${id}`, owner.cookie);

      assert.equal(response.response.statusCode, 404, id);
      assert.equal(response.body.type, '/problems/not-found');
    }
  });
});
