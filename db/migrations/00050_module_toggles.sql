-- +goose Up
-- Per-org feature/module toggles for the Functionality Map. A sparse JSONB map of
-- module-id -> bool stored on the single org_settings row; an absent key means the
-- module is enabled (default-on). Disabling only hides the module in the UI and
-- gates its routes — it is never destructive to existing data.
-- +goose StatementBegin
ALTER TABLE org_settings
    ADD COLUMN IF NOT EXISTS modules jsonb NOT NULL DEFAULT '{}'::jsonb;
-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
ALTER TABLE org_settings DROP COLUMN IF EXISTS modules;
-- +goose StatementEnd
