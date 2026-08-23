-- +goose Up

-- Membership types (Basic / Builder / Team Epic ...).
-- +goose StatementBegin
CREATE TABLE membership_types (
    id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name             text NOT NULL,
    tier             text,
    description      text,
    price_cents      bigint NOT NULL DEFAULT 0,
    currency         text NOT NULL DEFAULT 'USD',
    duration_unit    text NOT NULL DEFAULT 'year' CHECK (duration_unit IN ('month','year','lifetime')),
    duration_interval integer NOT NULL DEFAULT 1,
    auto_renew_default boolean NOT NULL DEFAULT false,
    grace_days       integer NOT NULL DEFAULT 30,
    chapter_id       uuid REFERENCES chapters(id) ON DELETE SET NULL,
    default_fund_id  uuid REFERENCES funds(id) ON DELETE SET NULL,
    benefits         jsonb NOT NULL DEFAULT '[]'::jsonb,
    is_active        boolean NOT NULL DEFAULT true,
    weight           integer NOT NULL DEFAULT 0,
    legacy_civi_id   bigint,
    legacy_table     text,
    created_at       timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX membership_types_legacy_idx ON membership_types (legacy_table, legacy_civi_id) WHERE legacy_civi_id IS NOT NULL;
-- +goose StatementEnd

-- Memberships. Status is computed from dates + grace (see the domain layer); we
-- store the dates rather than a status so it can never drift.
-- +goose StatementBegin
CREATE TABLE memberships (
    id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    contact_id         uuid NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
    type_id            uuid NOT NULL REFERENCES membership_types(id) ON DELETE RESTRICT,
    join_date          date NOT NULL DEFAULT current_date,
    start_date         date NOT NULL DEFAULT current_date,
    end_date           date,                    -- NULL for lifetime
    auto_renew         boolean NOT NULL DEFAULT false,
    recurring_plan_id  uuid REFERENCES recurring_plans(id) ON DELETE SET NULL,
    owner_membership_id uuid REFERENCES memberships(id) ON DELETE CASCADE,  -- household/related
    source             text,
    status_override    text,                    -- optional manual override
    legacy_civi_id     bigint,
    legacy_table       text,
    created_at         timestamptz NOT NULL DEFAULT now(),
    updated_at         timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX memberships_contact_idx ON memberships (contact_id);
CREATE INDEX memberships_type_idx ON memberships (type_id);
CREATE INDEX memberships_end_idx ON memberships (end_date);
CREATE UNIQUE INDEX memberships_legacy_idx ON memberships (legacy_table, legacy_civi_id) WHERE legacy_civi_id IS NOT NULL;
-- +goose StatementEnd

-- Membership line items can reference the membership row.
-- (order_items.entity_type='membership', entity_id=memberships.id)

-- +goose Down
-- +goose StatementBegin
DROP TABLE IF EXISTS memberships;
DROP TABLE IF EXISTS membership_types;
-- +goose StatementEnd
