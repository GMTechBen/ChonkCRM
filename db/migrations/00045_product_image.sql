-- +goose Up
-- Optional storefront image for a product. Stores a URL (either an absolute URL
-- or a blob-relative path like /public/blobs/<key> produced by POST /uploads).
ALTER TABLE products ADD COLUMN IF NOT EXISTS image_url text;

-- +goose Down
ALTER TABLE products DROP COLUMN IF EXISTS image_url;
