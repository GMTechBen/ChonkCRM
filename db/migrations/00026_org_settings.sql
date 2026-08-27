-- +goose Up
-- +goose StatementBegin
-- Organization-wide settings (a single row).
CREATE TABLE org_settings (
    id          boolean PRIMARY KEY DEFAULT true CHECK (id),
    org_name    text NOT NULL DEFAULT 'Chonk Cat Collective',
    brand_color text NOT NULL DEFAULT '#166534',
    currency    text NOT NULL DEFAULT 'USD',
    timezone    text NOT NULL DEFAULT 'America/Los_Angeles',
    address     jsonb NOT NULL DEFAULT '{}'::jsonb,
    require_mfa boolean NOT NULL DEFAULT false,
    updated_at  timestamptz NOT NULL DEFAULT now()
);
INSERT INTO org_settings (id) VALUES (true) ON CONFLICT DO NOTHING;
-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
DROP TABLE IF EXISTS org_settings;
-- +goose StatementEnd
