import { catalogSeed } from './catalog-seed-data.js';

export async function seedCatalog(pool) {
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    const categoryIds = new Map();

    for (const category of catalogSeed.categories) {
      const result = await client.query(
        `
          INSERT INTO categories (slug, name)
          VALUES ($1, $2)
          ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name
          RETURNING id
        `,
        [category.slug, category.name],
      );

      categoryIds.set(category.slug, result.rows[0].id);
    }

    const productIds = new Map();

    for (const product of catalogSeed.products) {
      const categoryId = categoryIds.get(product.categorySlug);

      if (!categoryId) {
        throw new Error(`Unknown category slug in seed: ${product.categorySlug}`);
      }

      const result = await client.query(
        `
          INSERT INTO products (
            slug, name, description, price_amount, category_id, image_url, available
          )
          VALUES ($1, $2, $3, $4, $5, $6, $7)
          ON CONFLICT (slug) DO UPDATE SET
            name = EXCLUDED.name,
            description = EXCLUDED.description,
            price_amount = EXCLUDED.price_amount,
            category_id = EXCLUDED.category_id,
            image_url = EXCLUDED.image_url,
            available = EXCLUDED.available
          RETURNING id
        `,
        [
          product.slug,
          product.name,
          product.description,
          product.priceAmount,
          categoryId,
          product.imageUrl,
          product.available,
        ],
      );

      productIds.set(product.slug, result.rows[0].id);
    }

    for (const promo of catalogSeed.promos) {
      const productId = productIds.get(promo.productSlug);

      if (!productId) {
        throw new Error(`Unknown product slug in seed: ${promo.productSlug}`);
      }

      await client.query(
        `
          INSERT INTO promos (title, text, product_id)
          VALUES ($1, $2, $3)
          ON CONFLICT (product_id) DO UPDATE SET
            title = EXCLUDED.title,
            text = EXCLUDED.text
        `,
        [promo.title, promo.text, productId],
      );
    }

    await client.query('COMMIT');

    return {
      categories: catalogSeed.categories.length,
      products: catalogSeed.products.length,
      promos: catalogSeed.promos.length,
    };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}
