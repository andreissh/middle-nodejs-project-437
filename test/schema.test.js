import assert from 'node:assert/strict';
import { after, describe, it } from 'node:test';
import { createPool } from '../src/db.js';

const testDatabaseUrl = process.env.TEST_DATABASE_URL;

assert.ok(testDatabaseUrl, 'TEST_DATABASE_URL must be set for the test suite');

const pool = createPool(testDatabaseUrl);

after(() => pool.end());

const withRollback = async (callback) => {
  const client = await pool.connect();

  try {
    await client.query('BEGIN');
    await callback(client);
  } finally {
    await client.query('ROLLBACK');
    client.release();
  }
};

describe('database schema constraints', () => {
  it('rejects a duplicate product slug', async () => {
    await withRollback(async (client) => {
      await assert.rejects(
        client.query(`
          INSERT INTO products (slug, name, description, price_amount, category_id)
          SELECT slug, name, description, price_amount, category_id
          FROM products
          LIMIT 1
        `),
        (error) => error.code === '23505' && error.constraint === 'products_slug_unique',
      );
    });
  });

  it('rejects the same email in a different case', async () => {
    await withRollback(async (client) => {
      await client.query(`
        INSERT INTO users (email, password_hash)
        VALUES ('schema-test@example.com', 'hash')
      `);

      await assert.rejects(
        client.query(`
          INSERT INTO users (email, password_hash)
          VALUES ('Schema-Test@Example.com', 'hash')
        `),
        (error) => error.code === '23505' && error.constraint === 'users_email_lower_unique_idx',
      );
    });
  });

  it('keeps an order item snapshot without requiring a product foreign key', async () => {
    await withRollback(async (client) => {
      const userResult = await client.query(`
        INSERT INTO users (email, password_hash)
        VALUES ('order-snapshot@example.com', 'hash')
        RETURNING id
      `);
      const orderResult = await client.query(
        `
          INSERT INTO orders (
            user_id, shipping_method, recipient_name, phone, total_amount
          )
          VALUES ($1, 'pickup', 'Тест', '+70000000000', 100)
          RETURNING id
        `,
        [userResult.rows[0].id],
      );

      await client.query(
        `
          INSERT INTO order_items (
            order_id, product_id, product_name, price_at_purchase, quantity
          )
          VALUES ($1, 999999999, 'Удалённый товар', 100, 1)
        `,
        [orderResult.rows[0].id],
      );

      const itemResult = await client.query(
        `
          SELECT product_id, product_name, price_at_purchase
          FROM order_items
          WHERE order_id = $1
        `,
        [orderResult.rows[0].id],
      );

      assert.deepEqual(itemResult.rows[0], {
        product_id: '999999999',
        product_name: 'Удалённый товар',
        price_at_purchase: 100,
      });
    });
  });
});
