-- +goose Up

-- +goose StatementBegin
CREATE TABLE products (
    id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    slug          text NOT NULL UNIQUE,
    name          text NOT NULL,
    description   text,
    kind          text NOT NULL DEFAULT 'physical' CHECK (kind IN ('physical','digital','ticket')),
    image_key     text,               -- BlobStore key
    chapter_id    uuid REFERENCES chapters(id) ON DELETE SET NULL,
    fund_id       uuid REFERENCES funds(id) ON DELETE SET NULL,
    tax_class     text,
    is_active     boolean NOT NULL DEFAULT true,
    legacy_civi_id bigint,
    legacy_table  text,
    created_at    timestamptz NOT NULL DEFAULT now(),
    updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX products_legacy_idx ON products (legacy_table, legacy_civi_id) WHERE legacy_civi_id IS NOT NULL;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE TABLE product_variants (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    product_id      uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    sku             text UNIQUE,
    name            text NOT NULL DEFAULT '',   -- e.g. "M / Blue"
    options         jsonb NOT NULL DEFAULT '{}'::jsonb,
    price_cents     bigint NOT NULL DEFAULT 0,
    compare_at_cents bigint,
    currency        text NOT NULL DEFAULT 'USD',
    is_active       boolean NOT NULL DEFAULT true,
    weight          integer NOT NULL DEFAULT 0,
    created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX product_variants_product_idx ON product_variants (product_id);
-- +goose StatementEnd

-- +goose StatementBegin
CREATE TABLE inventory (
    variant_id uuid PRIMARY KEY REFERENCES product_variants(id) ON DELETE CASCADE,
    on_hand    integer NOT NULL DEFAULT 0,
    reserved   integer NOT NULL DEFAULT 0,
    backorder  boolean NOT NULL DEFAULT false,
    updated_at timestamptz NOT NULL DEFAULT now()
);
-- +goose StatementEnd

-- +goose StatementBegin
CREATE TABLE carts (
    id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    contact_id uuid REFERENCES contacts(id) ON DELETE SET NULL,
    token      text NOT NULL UNIQUE,     -- opaque guest cart token
    status     text NOT NULL DEFAULT 'open' CHECK (status IN ('open','checked_out','abandoned')),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE cart_items (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    cart_id     uuid NOT NULL REFERENCES carts(id) ON DELETE CASCADE,
    variant_id  uuid NOT NULL REFERENCES product_variants(id) ON DELETE RESTRICT,
    quantity    integer NOT NULL DEFAULT 1,
    unit_price_cents bigint NOT NULL,
    created_at  timestamptz NOT NULL DEFAULT now(),
    UNIQUE (cart_id, variant_id)
);
-- +goose StatementEnd

-- +goose StatementBegin
CREATE TABLE fulfillments (
    id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id   uuid NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    status     text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','shipped','delivered','cancelled')),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE shipments (
    id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    fulfillment_id uuid NOT NULL REFERENCES fulfillments(id) ON DELETE CASCADE,
    carrier        text,
    tracking       text,
    address        jsonb NOT NULL DEFAULT '{}'::jsonb,
    shipped_at     timestamptz,
    created_at     timestamptz NOT NULL DEFAULT now()
);
-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
DROP TABLE IF EXISTS shipments;
DROP TABLE IF EXISTS fulfillments;
DROP TABLE IF EXISTS cart_items;
DROP TABLE IF EXISTS carts;
DROP TABLE IF EXISTS inventory;
DROP TABLE IF EXISTS product_variants;
DROP TABLE IF EXISTS products;
-- +goose StatementEnd
