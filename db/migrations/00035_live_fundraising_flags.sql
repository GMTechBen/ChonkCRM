-- +goose Up
-- +goose StatementBegin
-- Per-gift display flags for live fundraising moments:
--   gift_anonymous — show as "Anonymous" on the public display (CRM still knows who).
--   gift_hidden    — moderated off the on-screen ticker (still counts toward totals).
-- Only meaningful for rows tagged with a fundraising_moment_id.
ALTER TABLE orders  ADD COLUMN gift_anonymous boolean NOT NULL DEFAULT false;
ALTER TABLE orders  ADD COLUMN gift_hidden    boolean NOT NULL DEFAULT false;
ALTER TABLE pledges ADD COLUMN gift_anonymous boolean NOT NULL DEFAULT false;
ALTER TABLE pledges ADD COLUMN gift_hidden    boolean NOT NULL DEFAULT false;
-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
ALTER TABLE pledges DROP COLUMN IF EXISTS gift_hidden;
ALTER TABLE pledges DROP COLUMN IF EXISTS gift_anonymous;
ALTER TABLE orders  DROP COLUMN IF EXISTS gift_hidden;
ALTER TABLE orders  DROP COLUMN IF EXISTS gift_anonymous;
-- +goose StatementEnd
