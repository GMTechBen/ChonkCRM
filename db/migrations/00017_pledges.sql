-- +goose Up
-- Pledges (CiviPledge successor): a commitment to give a total over scheduled
-- installments, distinct from an open-ended recurring plan.
-- +goose StatementBegin
CREATE TABLE pledges (
    id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    contact_id    uuid NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
    amount_cents  bigint NOT NULL DEFAULT 0,
    currency      text NOT NULL DEFAULT 'USD',
    installments  int NOT NULL DEFAULT 1,
    frequency     text NOT NULL DEFAULT 'month' CHECK (frequency = ANY (ARRAY['week','month','quarter','year'])),
    start_date    date NOT NULL DEFAULT current_date,
    status        text NOT NULL DEFAULT 'active' CHECK (status = ANY (ARRAY['planned','active','completed','cancelled'])),
    fund_id       uuid REFERENCES funds(id) ON DELETE SET NULL,
    campaign_id   uuid REFERENCES campaigns(id) ON DELETE SET NULL,
    notes         text NOT NULL DEFAULT '',
    legacy_civi_id bigint, legacy_table text,
    created_at    timestamptz NOT NULL DEFAULT now(),
    updated_at    timestamptz NOT NULL DEFAULT now(),
    UNIQUE (legacy_table, legacy_civi_id)
);
-- +goose StatementEnd
-- +goose StatementBegin
CREATE TABLE pledge_installments (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    pledge_id    uuid NOT NULL REFERENCES pledges(id) ON DELETE CASCADE,
    seq          int NOT NULL,
    due_date     date NOT NULL,
    amount_cents bigint NOT NULL,
    status       text NOT NULL DEFAULT 'pending' CHECK (status = ANY (ARRAY['pending','paid','skipped'])),
    paid_date    date,
    order_id     uuid REFERENCES orders(id) ON DELETE SET NULL,
    UNIQUE (pledge_id, seq)
);
-- +goose StatementEnd
-- +goose StatementBegin
CREATE INDEX pledge_inst_pledge_idx ON pledge_installments (pledge_id);
-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
DROP TABLE IF EXISTS pledge_installments;
DROP TABLE IF EXISTS pledges;
-- +goose StatementEnd
