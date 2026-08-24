-- +goose Up
-- Grants pipeline (the intentionally-deferred CiviCRM Grants successor). Tracks
-- foundation/government grants from prospect → applied → awarded → reporting →
-- closed, with requested/awarded amounts, designation fund, and key dates
-- (submitted, decision, report due) for deadline tracking.
-- +goose StatementBegin
CREATE TABLE grants (
    id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name                  text NOT NULL,
    grantor               text NOT NULL DEFAULT '',
    program               text NOT NULL DEFAULT '',
    status                text NOT NULL DEFAULT 'prospect'
        CHECK (status = ANY (ARRAY['prospect','applied','awarded','declined','reporting','closed'])),
    amount_requested_cents bigint NOT NULL DEFAULT 0,
    amount_awarded_cents   bigint NOT NULL DEFAULT 0,
    currency              text NOT NULL DEFAULT 'USD',
    fund_id               uuid REFERENCES funds(id) ON DELETE SET NULL,
    contact_id            uuid REFERENCES contacts(id) ON DELETE SET NULL,
    submitted_date        date,
    decision_date         date,
    report_due_date       date,
    notes                 text NOT NULL DEFAULT '',
    legacy_civi_id        bigint,
    legacy_table          text,
    created_at            timestamptz NOT NULL DEFAULT now(),
    updated_at            timestamptz NOT NULL DEFAULT now(),
    UNIQUE (legacy_table, legacy_civi_id)
);
-- +goose StatementEnd
-- +goose StatementBegin
CREATE INDEX grants_status_idx ON grants (status);
-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
DROP TABLE IF EXISTS grants;
-- +goose StatementEnd
