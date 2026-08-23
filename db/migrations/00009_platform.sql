-- +goose Up

-- Teams: a user joins a team and inherits the team's roles (optionally chapter-scoped).
-- +goose StatementBegin
CREATE TABLE teams (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name        text NOT NULL UNIQUE,
    description text,
    chapter_id  uuid REFERENCES chapters(id) ON DELETE SET NULL,
    created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE team_roles (
    team_id uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
    role_id uuid NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
    PRIMARY KEY (team_id, role_id)
);
CREATE TABLE team_members (
    team_id    uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
    user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (team_id, user_id)
);
CREATE INDEX team_members_user_idx ON team_members (user_id);
-- +goose StatementEnd

-- API keys (scoped machine credentials; the secret is stored only as a hash).
-- +goose StatementBegin
CREATE TABLE api_keys (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name        text NOT NULL,
    prefix      text NOT NULL,          -- first chars, shown in UI to identify the key
    key_hash    text NOT NULL,          -- sha256 of the full secret
    permissions text[] NOT NULL DEFAULT '{}',
    chapter_id  uuid REFERENCES chapters(id) ON DELETE SET NULL,
    created_by  uuid REFERENCES users(id) ON DELETE SET NULL,
    last_used_at timestamptz,
    revoked_at  timestamptz,
    created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX api_keys_hash_idx ON api_keys (key_hash);
-- +goose StatementEnd

-- Outbound webhooks + delivery log.
-- +goose StatementBegin
CREATE TABLE webhooks (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    url         text NOT NULL,
    events      text[] NOT NULL DEFAULT '{}',   -- subscribed event names ('*' = all)
    secret      text NOT NULL,                  -- HMAC signing secret
    is_active   boolean NOT NULL DEFAULT true,
    created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE webhook_deliveries (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    webhook_id  uuid NOT NULL REFERENCES webhooks(id) ON DELETE CASCADE,
    event       text NOT NULL,
    payload     jsonb NOT NULL,
    status      text NOT NULL DEFAULT 'pending',  -- pending|delivered|failed
    attempts    integer NOT NULL DEFAULT 0,
    response_code integer,
    last_error  text,
    created_at  timestamptz NOT NULL DEFAULT now(),
    delivered_at timestamptz
);
CREATE INDEX webhook_deliveries_webhook_idx ON webhook_deliveries (webhook_id, created_at);
-- +goose StatementEnd

-- Automation rules (event-driven; CiviRules successor).
-- +goose StatementBegin
CREATE TABLE automation_rules (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name        text NOT NULL,
    trigger     text NOT NULL,                  -- event name, e.g. 'donation.completed'
    conditions  jsonb NOT NULL DEFAULT '[]'::jsonb,
    actions     jsonb NOT NULL DEFAULT '[]'::jsonb,
    is_active   boolean NOT NULL DEFAULT true,
    created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX automation_rules_trigger_idx ON automation_rules (trigger) WHERE is_active;
CREATE TABLE rule_runs (
    id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    rule_id    uuid NOT NULL REFERENCES automation_rules(id) ON DELETE CASCADE,
    event      text NOT NULL,
    matched    boolean NOT NULL,
    detail     text,
    at         timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX rule_runs_rule_idx ON rule_runs (rule_id, at);
-- +goose StatementEnd

-- Connectors (pluggable integrations) + run log.
-- +goose StatementBegin
CREATE TABLE connectors (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name        text NOT NULL,
    kind        text NOT NULL,                  -- 'csv_export' | 'webhook' | ...
    config      jsonb NOT NULL DEFAULT '{}'::jsonb,
    is_active   boolean NOT NULL DEFAULT true,
    created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE connector_runs (
    id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    connector_id uuid NOT NULL REFERENCES connectors(id) ON DELETE CASCADE,
    status       text NOT NULL,
    detail       text,
    at           timestamptz NOT NULL DEFAULT now()
);
-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
DROP TABLE IF EXISTS connector_runs;
DROP TABLE IF EXISTS connectors;
DROP TABLE IF EXISTS rule_runs;
DROP TABLE IF EXISTS automation_rules;
DROP TABLE IF EXISTS webhook_deliveries;
DROP TABLE IF EXISTS webhooks;
DROP TABLE IF EXISTS api_keys;
DROP TABLE IF EXISTS team_members;
DROP TABLE IF EXISTS team_roles;
DROP TABLE IF EXISTS teams;
-- +goose StatementEnd
