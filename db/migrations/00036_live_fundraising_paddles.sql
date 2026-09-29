-- +goose Up
-- +goose StatementBegin
-- Text-to-give keyword for a moment (donor texts e.g. "GALA 100"). Case-insensitive
-- uniqueness is enforced on lower(text_keyword).
ALTER TABLE fundraising_moments ADD COLUMN text_keyword text;
CREATE UNIQUE INDEX fundraising_moments_keyword_idx ON fundraising_moments (lower(text_keyword)) WHERE text_keyword IS NOT NULL;

-- Auction/gala paddle numbers: map a paddle number to a contact within a moment so
-- the auctioneer can record "paddle 42 gives $1,000".
CREATE TABLE paddles (
    id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    moment_id     uuid NOT NULL REFERENCES fundraising_moments(id) ON DELETE CASCADE,
    paddle_number integer NOT NULL,
    contact_id    uuid NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
    created_at    timestamptz NOT NULL DEFAULT now(),
    UNIQUE (moment_id, paddle_number)
);
CREATE INDEX paddles_contact_idx ON paddles(contact_id);
-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
DROP TABLE IF EXISTS paddles;
DROP INDEX IF EXISTS fundraising_moments_keyword_idx;
ALTER TABLE fundraising_moments DROP COLUMN IF EXISTS text_keyword;
-- +goose StatementEnd
