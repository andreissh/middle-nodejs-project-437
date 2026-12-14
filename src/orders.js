import { parseBigIntId } from './ids.js';

const ORDER_COLUMNS = `
  id,
  status,
  shipping_method,
  recipient_name,
  phone,
  address,
  total_amount,
  created_at
`;

const isPlainObject = (value) => (
  value !== null && typeof value === 'object' && !Array.isArray(value)
);

const isNonEmptyString = (value) => typeof value === 'string' && value.trim() !== '';

export function parseOrderRequest(body) {
  if (!isPlainObject(body) || !Array.isArray(body.items) || body.items.length === 0) {
    return { error: 'validation-error' };
  }

  const items = [];

  for (const item of body.items) {
    if (!isPlainObject(item) || typeof item.productId !== 'string') {
      return { error: 'validation-error' };
    }

    if (
      !Number.isInteger(item.quantity)
      || item.quantity < 1
      || item.quantity > 99
    ) {
      return { error: 'validation-error' };
    }

    items.push({
      productId: item.productId,
      quantity: item.quantity,
    });
  }

  const { shipping } = body;

  if (
    !isPlainObject(shipping)
    || (shipping.method !== 'delivery' && shipping.method !== 'pickup')
    || !isNonEmptyString(shipping.recipientName)
    || !isNonEmptyString(shipping.phone)
  ) {
    return { error: 'validation-error' };
  }

  if (shipping.address !== undefined && typeof shipping.address !== 'string') {
    return { error: 'validation-error' };
  }

  const address = typeof shipping.address === 'string' ? shipping.address.trim() : null;

  if (shipping.method === 'delivery' && !address) {
    return { error: 'address-required' };
  }

  return {
    items,
    shipping: {
      method: shipping.method,
      recipientName: shipping.recipientName.trim(),
      phone: shipping.phone.trim(),
      address: address || null,
    },
  };
}

const toOrderItem = ({
  productId,
  productName,
  priceAmount,
  quantity,
}) => ({
  productId: String(productId),
  productName,
  priceAtPurchase: {
    amount: Number(priceAmount),
    currency: 'RUB',
  },
  quantity: Number(quantity),
});

const mapOrderItemRow = (row) => toOrderItem({
  productId: row.product_id,
  productName: row.product_name,
  priceAmount: row.price_at_purchase,
  quantity: row.quantity,
});

const toOrder = (order, items) => ({
  id: String(order.id),
  status: order.status,
  items,
  shipping: {
    method: order.shipping_method,
    recipientName: order.recipient_name,
    phone: order.phone,
    ...(order.address ? { address: order.address } : {}),
  },
  total: {
    amount: Number(order.total_amount),
    currency: 'RUB',
  },
  createdAt: new Date(order.created_at).toISOString(),
});

export async function createOrder(pool, userId, input) {
  const productIds = [
    ...new Set(
      input.items
        .map((item) => parseBigIntId(item.productId))
        .filter((id) => id !== null),
    ),
  ];
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    const productsById = new Map();

    if (productIds.length > 0) {
      const productsResult = await client.query(
        `
          SELECT id, name, price_amount, available
          FROM products
          WHERE id = ANY($1::bigint[])
        `,
        [productIds],
      );

      for (const product of productsResult.rows) {
        productsById.set(String(product.id), product);
      }
    }

    const unavailableProductIds = [];
    const seenUnavailable = new Set();

    for (const item of input.items) {
      const product = productsById.get(item.productId);

      if (!product || !product.available) {
        if (!seenUnavailable.has(item.productId)) {
          seenUnavailable.add(item.productId);
          unavailableProductIds.push(item.productId);
        }
      }
    }

    if (unavailableProductIds.length > 0) {
      await client.query('ROLLBACK');
      return {
        status: 'unavailable',
        unavailableProductIds,
      };
    }

    const orderItems = input.items.map((item) => {
      const product = productsById.get(item.productId);

      return toOrderItem({
        productId: product.id,
        productName: product.name,
        priceAmount: product.price_amount,
        quantity: item.quantity,
      });
    });
    const totalAmount = orderItems.reduce(
      (total, item) => total + item.priceAtPurchase.amount * item.quantity,
      0,
    );
    const orderResult = await client.query(
      `
        INSERT INTO orders (
          user_id, status, shipping_method, recipient_name, phone, address, total_amount
        )
        VALUES ($1, 'paid', $2, $3, $4, $5, $6)
        RETURNING ${ORDER_COLUMNS}
      `,
      [
        userId,
        input.shipping.method,
        input.shipping.recipientName,
        input.shipping.phone,
        input.shipping.address,
        totalAmount,
      ],
    );
    const order = orderResult.rows[0];

    for (const item of orderItems) {
      await client.query(
        `
          INSERT INTO order_items (
            order_id, product_id, product_name, price_at_purchase, quantity
          )
          VALUES ($1, $2, $3, $4, $5)
        `,
        [
          order.id,
          item.productId,
          item.productName,
          item.priceAtPurchase.amount,
          item.quantity,
        ],
      );
    }

    await client.query('COMMIT');

    return {
      status: 'created',
      order: toOrder(order, orderItems),
    };
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

export async function listOrders(pool, userId) {
  const ordersResult = await pool.query(
    `
      SELECT ${ORDER_COLUMNS}
      FROM orders
      WHERE user_id = $1::bigint
      ORDER BY created_at DESC, id DESC
    `,
    [userId],
  );

  if (ordersResult.rowCount === 0) {
    return [];
  }

  const orderIds = ordersResult.rows.map((row) => String(row.id));
  const itemsResult = await pool.query(
    `
      SELECT order_id, product_id, product_name, price_at_purchase, quantity
      FROM order_items
      WHERE order_id = ANY($1::bigint[])
      ORDER BY id ASC
    `,
    [orderIds],
  );
  const itemsByOrderId = new Map();

  for (const row of itemsResult.rows) {
    const orderId = String(row.order_id);

    if (!itemsByOrderId.has(orderId)) {
      itemsByOrderId.set(orderId, []);
    }

    itemsByOrderId.get(orderId).push(mapOrderItemRow(row));
  }

  return ordersResult.rows.map((row) => toOrder(
    row,
    itemsByOrderId.get(String(row.id)) ?? [],
  ));
}

export async function getOrder(pool, userId, rawOrderId) {
  const orderId = parseBigIntId(rawOrderId);

  if (!orderId) {
    return null;
  }

  const orderResult = await pool.query(
    `
      SELECT ${ORDER_COLUMNS}
      FROM orders
      WHERE id = $1::bigint AND user_id = $2::bigint
    `,
    [orderId, userId],
  );

  if (orderResult.rowCount === 0) {
    return null;
  }

  const itemsResult = await pool.query(
    `
      SELECT product_id, product_name, price_at_purchase, quantity
      FROM order_items
      WHERE order_id = $1::bigint
      ORDER BY id ASC
    `,
    [orderId],
  );

  return toOrder(orderResult.rows[0], itemsResult.rows.map(mapOrderItemRow));
}
