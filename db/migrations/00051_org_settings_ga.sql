-- +goose Up
-- GA4 measurement ID for marketing analytics, stored on the single org_settings
-- row. Surfaced to browsers via GET /public/config and loaded ONLY on public,
-- unauthenticated pages (never the authenticated admin/portal). Empty = disabled.
-- The ID is not a secret (it ships to browsers) but lives here so it is
-- configurable in the Settings UI / at seed without a code change or redeploy.
-- +goose StatementBegin
ALTER TABLE org_settings
    ADD COLUMN IF NOT EXISTS ga_measurement_id text NOT NULL DEFAULT '';
-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
ALTER TABLE org_settings DROP COLUMN IF EXISTS ga_measurement_id;
-- +goose StatementEnd
