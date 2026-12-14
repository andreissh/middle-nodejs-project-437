export async function listCategories(db) {
  const result = await db.query('SELECT id, slug, name FROM categories ORDER BY id');

  return result.rows.map((row) => ({
    id: String(row.id),
    slug: row.slug,
    name: row.name,
  }));
}
