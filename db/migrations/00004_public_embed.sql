-- +goose Up

-- Public donation pages/forms embedded on the Hugo site. Config is JSONB so the
-- form builder can evolve without migrations.
-- +goose StatementBegin
CREATE TABLE donation_pages (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    slug         text NOT NULL UNIQUE,
    title        text NOT NULL,
    intro        text,
    is_active    boolean NOT NULL DEFAULT true,
    campaign_id  uuid REFERENCES campaigns(id) ON DELETE SET NULL,
    default_fund_id uuid REFERENCES funds(id) ON DELETE SET NULL,
    allow_recurring boolean NOT NULL DEFAULT true,
    allow_chapter_designation boolean NOT NULL DEFAULT true,
    -- config: { preset_amounts:[..], min_amount_cents, currency, branding:{...}, custom_fields:[..] }
    config       jsonb NOT NULL DEFAULT '{}'::jsonb,
    legacy_civi_id bigint,
    legacy_table text,
    created_at   timestamptz NOT NULL DEFAULT now(),
    updated_at   timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX donation_pages_legacy_idx ON donation_pages (legacy_table, legacy_civi_id) WHERE legacy_civi_id IS NOT NULL;
-- +goose StatementEnd

-- Constituent portal identity (donors/members/volunteers), distinct from staff users.
-- +goose StatementBegin
CREATE TABLE constituents (
    id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    contact_id    uuid NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
    email         text NOT NULL UNIQUE,
    password_hash text,
    verified_at   timestamptz,
    is_active     boolean NOT NULL DEFAULT true,
    created_at    timestamptz NOT NULL DEFAULT now(),
    updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX constituents_contact_idx ON constituents (contact_id);

CREATE TABLE constituent_identities (
    id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    constituent_id uuid NOT NULL REFERENCES constituents(id) ON DELETE CASCADE,
    provider       text NOT NULL,   -- 'google','facebook'
    subject        text NOT NULL,
    created_at     timestamptz NOT NULL DEFAULT now(),
    UNIQUE (provider, subject)
);
-- +goose StatementEnd

-- Peer-to-peer fundraising pages + teams.
-- +goose StatementBegin
CREATE TABLE p2p_teams (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name         text NOT NULL,
    campaign_id  uuid REFERENCES campaigns(id) ON DELETE SET NULL,
    goal_cents   bigint NOT NULL DEFAULT 0,
    slug         text NOT NULL UNIQUE,
    created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE p2p_pages (
    id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    slug          text NOT NULL UNIQUE,
    title         text NOT NULL,
    story         text,
    owner_contact_id uuid REFERENCES contacts(id) ON DELETE SET NULL,
    campaign_id   uuid REFERENCES campaigns(id) ON DELETE SET NULL,
    team_id       uuid REFERENCES p2p_teams(id) ON DELETE SET NULL,
    goal_cents    bigint NOT NULL DEFAULT 0,
    currency      text NOT NULL DEFAULT 'USD',
    is_active     boolean NOT NULL DEFAULT true,
    legacy_civi_id bigint,
    legacy_table  text,
    created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX p2p_pages_legacy_idx ON p2p_pages (legacy_table, legacy_civi_id) WHERE legacy_civi_id IS NOT NULL;
-- +goose StatementEnd

-- Link an order to the donation page / p2p page it came through (for attribution).
-- +goose StatementBegin
ALTER TABLE orders ADD COLUMN donation_page_id uuid REFERENCES donation_pages(id) ON DELETE SET NULL;
ALTER TABLE orders ADD COLUMN p2p_page_id uuid REFERENCES p2p_pages(id) ON DELETE SET NULL;
CREATE INDEX orders_p2p_idx ON orders (p2p_page_id) WHERE p2p_page_id IS NOT NULL;
-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
ALTER TABLE orders DROP COLUMN IF EXISTS p2p_page_id;
ALTER TABLE orders DROP COLUMN IF EXISTS donation_page_id;
DROP TABLE IF EXISTS p2p_pages;
DROP TABLE IF EXISTS p2p_teams;
DROP TABLE IF EXISTS constituent_identities;
DROP TABLE IF EXISTS constituents;
DROP TABLE IF EXISTS donation_pages;
-- +goose StatementEnd
