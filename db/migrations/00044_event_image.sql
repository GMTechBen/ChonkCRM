-- +goose Up
-- Optional hero/cover image for an event. Stores a URL (either an absolute URL
-- or a blob-relative path like /public/blobs/<key> produced by POST /uploads).
ALTER TABLE events ADD COLUMN IF NOT EXISTS image_url text;

-- +goose Down
ALTER TABLE events DROP COLUMN IF EXISTS image_url;
