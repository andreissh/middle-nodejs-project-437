CREATE TABLE categories (
  id BIGSERIAL PRIMARY KEY,
  slug TEXT NOT NULL,
  name TEXT NOT NULL,
  CONSTRAINT categories_slug_unique UNIQUE (slug)
);

CREATE TABLE products (
  id BIGSERIAL PRIMARY KEY,
  slug TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  price_amount INTEGER NOT NULL CHECK (price_amount >= 0),
  category_id BIGINT NOT NULL REFERENCES categories (id) ON DELETE RESTRICT,
  image_url TEXT CHECK (image_url IS NULL OR btrim(image_url) <> ''),
  available BOOLEAN NOT NULL DEFAULT TRUE,
  CONSTRAINT products_slug_unique UNIQUE (slug)
);

CREATE INDEX products_category_id_idx ON products (category_id);
CREATE INDEX products_price_amount_idx ON products (price_amount);
CREATE INDEX products_available_idx ON products (available);

CREATE TABLE promos (
  id BIGSERIAL PRIMARY KEY,
  title TEXT NOT NULL,
  text TEXT NOT NULL,
  product_id BIGINT NOT NULL REFERENCES products (id) ON DELETE CASCADE,
  CONSTRAINT promos_product_id_unique UNIQUE (product_id)
);

CREATE TABLE users (
  id BIGSERIAL PRIMARY KEY,
  email TEXT NOT NULL CHECK (btrim(email) <> ''),
  password_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Email uniqueness is case-insensitive and is compared after trimming in the API.
CREATE UNIQUE INDEX users_email_lower_unique_idx ON users (lower(email));

CREATE TABLE orders (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  status TEXT NOT NULL DEFAULT 'paid',
  shipping_method TEXT NOT NULL,
  recipient_name TEXT NOT NULL,
  phone TEXT NOT NULL,
  address TEXT,
  total_amount INTEGER NOT NULL CHECK (total_amount >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT orders_status_paid CHECK (status = 'paid'),
  CONSTRAINT orders_shipping_method_valid CHECK (shipping_method IN ('delivery', 'pickup')),
  CONSTRAINT orders_recipient_name_not_empty CHECK (btrim(recipient_name) <> ''),
  CONSTRAINT orders_phone_not_empty CHECK (btrim(phone) <> ''),
  CONSTRAINT orders_delivery_address_required CHECK (
    shipping_method = 'pickup'
    OR (address IS NOT NULL AND btrim(address) <> '')
  )
);

CREATE INDEX orders_user_id_created_at_idx ON orders (user_id, created_at DESC);

CREATE TABLE order_items (
  id BIGSERIAL PRIMARY KEY,
  order_id BIGINT NOT NULL REFERENCES orders (id) ON DELETE CASCADE,
  -- No foreign key to products on purpose: this row is a historical snapshot.
  product_id BIGINT NOT NULL,
  product_name TEXT NOT NULL,
  price_at_purchase INTEGER NOT NULL CHECK (price_at_purchase >= 0),
  quantity INTEGER NOT NULL CHECK (quantity BETWEEN 1 AND 99)
);

CREATE INDEX order_items_order_id_idx ON order_items (order_id);
