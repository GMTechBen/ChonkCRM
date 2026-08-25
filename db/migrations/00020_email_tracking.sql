-- +goose Up
-- +goose StatementBegin
-- Per-send opaque token used in tracking-pixel and click-through URLs so opens
-- and clicks can be attributed without exposing internal IDs.
ALTER TABLE email_sends ADD COLUMN track_token uuid NOT NULL DEFAULT gen_random_uuid();
CREATE UNIQUE INDEX email_sends_track_token_idx ON email_sends (track_token);
-- Record which link was clicked (for top-links analytics).
ALTER TABLE email_events ADD COLUMN url text;
-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
ALTER TABLE email_events DROP COLUMN IF EXISTS url;
DROP INDEX IF EXISTS email_sends_track_token_idx;
ALTER TABLE email_sends DROP COLUMN IF EXISTS track_token;
-- +goose StatementEnd
