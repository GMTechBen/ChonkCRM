-- +goose Up
-- Money is stored as integer cents (bigint) throughout to avoid float drift.

-- Funds / designations (where money is allocated).
-- +goose StatementBegin
CREATE TABLE funds (
    id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name          text NOT NULL,
    code          text UNIQUE,
    gl_code       text,
    chapter_id    uuid REFERENCES chapters(id) ON DELETE SET NULL,
    is_deductible boolean NOT NULL DEFAULT true,
    is_active     boolean NOT NULL DEFAULT true,
    legacy_civi_id bigint,
    legacy_table  text,
    created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX funds_legacy_idx ON funds (legacy_table, legacy_civi_id) WHERE legacy_civi_id IS NOT NULL;
-- +goose StatementEnd

-- Campaigns (appeals). Self-nesting via parent_id.
-- +goose StatementBegin
CREATE TABLE campaigns (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name         text NOT NULL,
    description  text,
    goal_cents   bigint NOT NULL DEFAULT 0,
    currency     text NOT NULL DEFAULT 'USD',
    status       text NOT NULL DEFAULT 'active',
    start_date   date,
    end_date     date,
    chapter_id   uuid REFERENCES chapters(id) ON DELETE SET NULL,
    parent_id    uuid REFERENCES campaigns(id) ON DELETE SET NULL,
    legacy_civi_id bigint,
    legacy_table text,
    created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX campaigns_legacy_idx ON campaigns (legacy_table, legacy_civi_id) WHERE legacy_civi_id IS NOT NULL;
-- +goose StatementEnd

-- Recurring giving plans.
-- +goose StatementBegin
CREATE TABLE recurring_plans (
    id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    contact_id     uuid NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
    amount_cents   bigint NOT NULL,
    currency       text NOT NULL DEFAULT 'USD',
    frequency      text NOT NULL DEFAULT 'month' CHECK (frequency IN ('day','week','month','year')),
    interval_count integer NOT NULL DEFAULT 1,
    fund_id        uuid REFERENCES funds(id) ON DELETE SET NULL,
    campaign_id    uuid REFERENCES campaigns(id) ON DELETE SET NULL,
    processor      text NOT NULL DEFAULT 'manual',
    processor_subscription_id text,
    payment_token  text,
    status         text NOT NULL DEFAULT 'active' CHECK (status IN ('active','paused','cancelled','failed','completed')),
    next_run_at    timestamptz,
    installments_total integer NOT NULL DEFAULT 0,   -- 0 = open-ended
    installments_done  integer NOT NULL DEFAULT 0,
    failure_count  integer NOT NULL DEFAULT 0,
    created_at     timestamptz NOT NULL DEFAULT now(),
    updated_at     timestamptz NOT NULL DEFAULT now(),
    legacy_civi_id bigint,
    legacy_table   text
);
CREATE INDEX recurring_due_idx ON recurring_plans (next_run_at) WHERE status='active';
CREATE UNIQUE INDEX recurring_legacy_idx ON recurring_plans (legacy_table, legacy_civi_id) WHERE legacy_civi_id IS NOT NULL;
-- +goose StatementEnd

-- Orders: a checkout container that can mix donation/event/membership/product.
-- +goose StatementBegin
CREATE TABLE orders (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    contact_id   uuid NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
    status       text NOT NULL DEFAULT 'pending'
                   CHECK (status IN ('pending','completed','failed','cancelled','refunded','partially_refunded')),
    currency     text NOT NULL DEFAULT 'USD',
    total_cents  bigint NOT NULL DEFAULT 0,
    source       text,
    campaign_id  uuid REFERENCES campaigns(id) ON DELETE SET NULL,
    chapter_id   uuid REFERENCES chapters(id) ON DELETE SET NULL,
    recurring_plan_id uuid REFERENCES recurring_plans(id) ON DELETE SET NULL,
    created_at   timestamptz NOT NULL DEFAULT now(),
    updated_at   timestamptz NOT NULL DEFAULT now(),
    legacy_civi_id bigint,
    legacy_table text
);
CREATE INDEX orders_contact_idx ON orders (contact_id);
CREATE INDEX orders_created_idx ON orders (created_at);
CREATE UNIQUE INDEX orders_legacy_idx ON orders (legacy_table, legacy_civi_id) WHERE legacy_civi_id IS NOT NULL;
-- +goose StatementEnd

-- Order line items.
-- +goose StatementBegin
CREATE TABLE order_items (
    id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id      uuid NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    kind          text NOT NULL CHECK (kind IN ('donation','event_registration','membership','product')),
    label         text,
    amount_cents  bigint NOT NULL,
    quantity      integer NOT NULL DEFAULT 1,
    fund_id       uuid REFERENCES funds(id) ON DELETE SET NULL,
    non_deductible_cents bigint NOT NULL DEFAULT 0,
    tax_cents     bigint NOT NULL DEFAULT 0,
    entity_type   text,   -- optional link to event/membership/product row
    entity_id     uuid,
    created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX order_items_order_idx ON order_items (order_id);
CREATE INDEX order_items_fund_idx ON order_items (fund_id);
-- +goose StatementEnd

-- Payments against orders.
-- +goose StatementBegin
CREATE TABLE payments (
    id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id      uuid NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    contact_id    uuid NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
    amount_cents  bigint NOT NULL,
    currency      text NOT NULL DEFAULT 'USD',
    method        text NOT NULL DEFAULT 'cash',   -- cash|check|card|ach|other
    processor     text NOT NULL DEFAULT 'manual',
    processor_txn_id text,
    status        text NOT NULL DEFAULT 'completed'
                    CHECK (status IN ('pending','completed','failed','refunded','partially_refunded')),
    fee_cents     bigint NOT NULL DEFAULT 0,
    net_cents     bigint NOT NULL DEFAULT 0,
    check_number  text,
    received_at   timestamptz NOT NULL DEFAULT now(),
    created_at    timestamptz NOT NULL DEFAULT now(),
    legacy_civi_id bigint,
    legacy_table  text
);
CREATE INDEX payments_order_idx ON payments (order_id);
CREATE INDEX payments_contact_idx ON payments (contact_id);
CREATE INDEX payments_received_idx ON payments (received_at);
CREATE UNIQUE INDEX payments_legacy_idx ON payments (legacy_table, legacy_civi_id) WHERE legacy_civi_id IS NOT NULL;
-- +goose StatementEnd

-- Refunds against payments.
-- +goose StatementBegin
CREATE TABLE refunds (
    id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    payment_id    uuid NOT NULL REFERENCES payments(id) ON DELETE CASCADE,
    amount_cents  bigint NOT NULL,
    reason        text,
    processor_refund_id text,
    created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX refunds_payment_idx ON refunds (payment_id);
-- +goose StatementEnd

-- Soft credits (credit a gift to a secondary contact).
-- +goose StatementBegin
CREATE TABLE soft_credits (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    payment_id   uuid NOT NULL REFERENCES payments(id) ON DELETE CASCADE,
    contact_id   uuid NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
    amount_cents bigint NOT NULL,
    type         text NOT NULL DEFAULT 'solicited',
    created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX soft_credits_contact_idx ON soft_credits (contact_id);
-- +goose StatementEnd

-- Tax receipts / year-end statements.
-- +goose StatementBegin
CREATE TABLE receipts (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    contact_id      uuid NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
    order_id        uuid REFERENCES orders(id) ON DELETE SET NULL,
    kind            text NOT NULL DEFAULT 'gift' CHECK (kind IN ('gift','annual')),
    deductible_cents bigint NOT NULL DEFAULT 0,
    currency        text NOT NULL DEFAULT 'USD',
    period_year     integer,
    pdf_key         text,   -- BlobStore key when generated
    issued_at       timestamptz,
    created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX receipts_contact_idx ON receipts (contact_id);
-- +goose StatementEnd

-- Employer matching gifts.
-- +goose StatementBegin
CREATE TABLE matching_gifts (
    id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    payment_id         uuid NOT NULL REFERENCES payments(id) ON DELETE CASCADE,
    employer_contact_id uuid REFERENCES contacts(id) ON DELETE SET NULL,
    amount_cents       bigint NOT NULL DEFAULT 0,
    status             text NOT NULL DEFAULT 'pending',
    created_at         timestamptz NOT NULL DEFAULT now()
);
-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
DROP TABLE IF EXISTS matching_gifts;
DROP TABLE IF EXISTS receipts;
DROP TABLE IF EXISTS soft_credits;
DROP TABLE IF EXISTS refunds;
DROP TABLE IF EXISTS payments;
DROP TABLE IF EXISTS order_items;
DROP TABLE IF EXISTS orders;
DROP TABLE IF EXISTS recurring_plans;
DROP TABLE IF EXISTS campaigns;
DROP TABLE IF EXISTS funds;
-- +goose StatementEnd
