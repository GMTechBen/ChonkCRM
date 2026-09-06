-- +goose Up
-- +goose StatementBegin
-- Per-member portal dashboard layout: an ordered list of widget keys the member
-- has chosen to stack, plus a chosen accent color. A missing row renders the
-- built-in default layout. Keyed by contact_id to match the community domain.
CREATE TABLE constituent_dashboards (
    contact_id uuid PRIMARY KEY REFERENCES contacts(id) ON DELETE CASCADE,
    widgets    jsonb NOT NULL DEFAULT '[]'::jsonb,   -- ["level","hours","badges",...]
    accent     text  NOT NULL DEFAULT 'evergreen',
    updated_at timestamptz NOT NULL DEFAULT now()
);
-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
DROP TABLE IF EXISTS constituent_dashboards;
-- +goose StatementEnd
