-- +goose Up
-- Configurable list of event types, stored on the single org_settings row. The
-- events.event_type free-text column is validated against this list by the admin
-- UI; defaults cover the common nonprofit event kinds.
-- +goose StatementBegin
ALTER TABLE org_settings
    ADD COLUMN IF NOT EXISTS event_types text[] NOT NULL
    DEFAULT ARRAY['adoption','clinic','class','fundraiser','social','volunteer_day','event','other'];
-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
ALTER TABLE org_settings DROP COLUMN IF EXISTS event_types;
-- +goose StatementEnd
