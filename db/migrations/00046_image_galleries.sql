-- +goose Up
-- Image galleries for events and products. `images` is an ordered array of URLs
-- (each either an absolute URL or a blob-relative path like /public/blobs/<key>
-- produced by POST /uploads). images[0] is the COVER and is kept in sync with the
-- existing scalar image_url column, so single-cover rendering keeps working while
-- the array is the source of truth for the gallery.
ALTER TABLE events   ADD COLUMN IF NOT EXISTS images text[] NOT NULL DEFAULT '{}';
ALTER TABLE products ADD COLUMN IF NOT EXISTS images text[] NOT NULL DEFAULT '{}';

-- Backfill: seed the gallery from the existing single cover so no data is lost.
UPDATE events   SET images = ARRAY[image_url] WHERE image_url IS NOT NULL AND image_url <> '' AND cardinality(images)=0;
UPDATE products SET images = ARRAY[image_url] WHERE image_url IS NOT NULL AND image_url <> '' AND cardinality(images)=0;

-- +goose Down
ALTER TABLE events   DROP COLUMN IF EXISTS images;
ALTER TABLE products DROP COLUMN IF EXISTS images;
