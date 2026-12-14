const PRODUCT_COLUMNS = `
  p.id,
  p.slug,
  p.name,
  p.description,
  p.price_amount,
  p.category_id,
  p.image_url,
  p.available
`;

const MAX_BIGINT = 9223372036854775807n;
const integerPattern = /^-?\d+$/;
const productIdPattern = /^[1-9]\d*$/;

export function toProduct(row) {
  const product = {
    id: String(row.id),
    slug: row.slug,
    name: row.name,
    description: row.description,
    price: {
      amount: Number(row.price_amount),
      currency: 'RUB',
    },
    categoryId: String(row.category_id),
    available: row.available,
  };

  if (row.image_url !== null) {
    product.imageUrl = row.image_url;
  }

  return product;
}

export async function listCategories(db) {
  const result = await db.query('SELECT id, slug, name FROM categories ORDER BY id');

  return result.rows.map((row) => ({
    id: String(row.id),
    slug: row.slug,
    name: row.name,
  }));
}

const parseOptionalFilterString = (value) => {
  if (value === undefined || value === '') {
    return undefined;
  }

  return typeof value === 'string' ? value : null;
};

const parseInteger = (value) => {
  if (typeof value !== 'string' || !integerPattern.test(value)) {
    return null;
  }

  const parsed = Number(value);

  return Number.isSafeInteger(parsed) ? parsed : null;
};

const parsePaginationValue = (value, { defaultValue, min = -Infinity, max = Infinity }) => {
  if (value === undefined) {
    return defaultValue;
  }

  const parsed = parseInteger(value);

  if (parsed === null || parsed < min || parsed > max) {
    return null;
  }

  return parsed;
};

const parsePriceFilter = (value) => {
  if (value === undefined || value === '') {
    return undefined;
  }

  return parseInteger(value);
};

const parseOptionalBoolean = (value) => {
  if (value === undefined || value === '') {
    return undefined;
  }

  if (value === 'true') {
    return true;
  }

  if (value === 'false') {
    return false;
  }

  return null;
};

export function parseProductListQuery(query = {}) {
  const page = parsePaginationValue(query.page, { defaultValue: 1, min: 1 });
  const perPage = parsePaginationValue(query.perPage, {
    defaultValue: 6,
    min: 1,
    max: 48,
  });
  const category = parseOptionalFilterString(query.category);
  const q = parseOptionalFilterString(query.q);
  const priceMin = parsePriceFilter(query.priceMin);
  const priceMax = parsePriceFilter(query.priceMax);
  const available = parseOptionalBoolean(query.available);

  if ([page, perPage, category, q, priceMin, priceMax, available].includes(null)) {
    return null;
  }

  return {
    page,
    perPage,
    category,
    q,
    priceMin,
    priceMax,
    available,
  };
}

const escapeLikePattern = (value) => value.replace(/[!%_]/g, '!$&');

export async function listProducts(db, query) {
  const params = [];
  const conditions = [];

  if (query.category !== undefined) {
    params.push(query.category);
    conditions.push(`c.slug = $${params.length}`);
  }

  if (query.q !== undefined) {
    params.push(`%${escapeLikePattern(query.q)}%`);
    conditions.push(`p.name ILIKE $${params.length} ESCAPE '!'`);
  }

  if (query.priceMin !== undefined) {
    params.push(query.priceMin);
    conditions.push(`p.price_amount >= $${params.length}::bigint`);
  }

  if (query.priceMax !== undefined) {
    params.push(query.priceMax);
    conditions.push(`p.price_amount <= $${params.length}::bigint`);
  }

  if (query.available !== undefined) {
    params.push(query.available);
    conditions.push(`p.available = $${params.length}::boolean`);
  }

  const from = 'FROM products p JOIN categories c ON c.id = p.category_id';
  const where = conditions.length === 0 ? '' : `WHERE ${conditions.join(' AND ')}`;

  const totalResult = await db.query(
    `SELECT COUNT(*)::int AS total ${from} ${where}`,
    params,
  );
  const total = totalResult.rows[0].total;

  const offset = ((BigInt(query.page) - 1n) * BigInt(query.perPage)).toString();
  const limitPlaceholder = `$${params.length + 1}`;
  const offsetPlaceholder = `$${params.length + 2}`;

  const itemsResult = await db.query(
    `
      SELECT ${PRODUCT_COLUMNS}
      ${from}
      ${where}
      ORDER BY p.id ASC
      LIMIT ${limitPlaceholder}::int
      OFFSET ${offsetPlaceholder}::bigint
    `,
    [...params, query.perPage, offset],
  );

  return {
    items: itemsResult.rows.map(toProduct),
    meta: {
      page: query.page,
      perPage: query.perPage,
      total,
      totalPages: Math.ceil(total / query.perPage),
    },
  };
}

export async function findProductById(db, rawId) {
  if (
    typeof rawId !== 'string'
    || !productIdPattern.test(rawId)
    || BigInt(rawId) > MAX_BIGINT
  ) {
    return null;
  }

  const result = await db.query(
    `
      SELECT ${PRODUCT_COLUMNS}
      FROM products p
      WHERE p.id = $1::bigint
    `,
    [rawId],
  );

  return result.rowCount === 0 ? null : toProduct(result.rows[0]);
}

export async function listPromos(db) {
  const result = await db.query(`
    SELECT
      pr.id AS promo_id,
      pr.title,
      pr.text,
      ${PRODUCT_COLUMNS}
    FROM promos pr
    JOIN products p ON p.id = pr.product_id
    WHERE p.available = TRUE
    ORDER BY pr.id
  `);

  return result.rows.map((row) => ({
    id: String(row.promo_id),
    title: row.title,
    text: row.text,
    product: toProduct(row),
  }));
}
