-- +goose Up

-- +goose StatementBegin
CREATE TABLE events (
    id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    slug          text NOT NULL UNIQUE,
    title         text NOT NULL,
    event_type    text,                    -- 'class','ride','trail_day','camp','education',...
    description   text,
    chapter_id    uuid REFERENCES chapters(id) ON DELETE SET NULL,
    campaign_id   uuid REFERENCES campaigns(id) ON DELETE SET NULL,
    status        text NOT NULL DEFAULT 'active' CHECK (status IN ('draft','active','cancelled','completed')),
    is_public     boolean NOT NULL DEFAULT true,
    is_online_reg boolean NOT NULL DEFAULT true,
    capacity      integer NOT NULL DEFAULT 0,   -- 0 = unlimited
    has_waitlist  boolean NOT NULL DEFAULT true,
    start_at      timestamptz,
    end_at        timestamptz,
    location      text,
    config        jsonb NOT NULL DEFAULT '{}'::jsonb,
    legacy_civi_id bigint,
    legacy_table  text,
    created_at    timestamptz NOT NULL DEFAULT now(),
    updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX events_legacy_idx ON events (legacy_table, legacy_civi_id) WHERE legacy_civi_id IS NOT NULL;
-- +goose StatementEnd

-- Multi-date series (camps, class series). A single-date event may have none.
-- +goose StatementBegin
CREATE TABLE event_occurrences (
    id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    event_id   uuid NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    start_at   timestamptz NOT NULL,
    end_at     timestamptz,
    capacity   integer NOT NULL DEFAULT 0,
    location   text,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX event_occurrences_event_idx ON event_occurrences (event_id, start_at);
-- +goose StatementEnd

-- Price options (fee levels) for an event.
-- +goose StatementBegin
CREATE TABLE event_prices (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    event_id     uuid NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    label        text NOT NULL,
    amount_cents bigint NOT NULL DEFAULT 0,
    currency     text NOT NULL DEFAULT 'USD',
    is_active    boolean NOT NULL DEFAULT true,
    weight       integer NOT NULL DEFAULT 0,
    created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX event_prices_event_idx ON event_prices (event_id);
-- +goose StatementEnd

-- Promo / discount codes (CiviDiscount successor).
-- +goose StatementBegin
CREATE TABLE promo_codes (
    id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    code          text NOT NULL UNIQUE,
    description   text,
    discount_type text NOT NULL DEFAULT 'percent' CHECK (discount_type IN ('percent','amount')),
    discount_value bigint NOT NULL DEFAULT 0,     -- percent: 0-100; amount: cents
    max_uses      integer NOT NULL DEFAULT 0,     -- 0 = unlimited
    used_count    integer NOT NULL DEFAULT 0,
    active_from   date,
    active_to     date,
    is_active     boolean NOT NULL DEFAULT true,
    legacy_civi_id bigint,
    legacy_table  text,
    created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX promo_codes_legacy_idx ON promo_codes (legacy_table, legacy_civi_id) WHERE legacy_civi_id IS NOT NULL;
-- +goose StatementEnd

-- Event registrations (participants).
-- +goose StatementBegin
CREATE TABLE registrations (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    event_id     uuid NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    occurrence_id uuid REFERENCES event_occurrences(id) ON DELETE SET NULL,
    contact_id   uuid NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
    status       text NOT NULL DEFAULT 'registered'
                   CHECK (status IN ('registered','attended','cancelled','waitlisted','no_show')),
    role         text NOT NULL DEFAULT 'attendee',
    price_id     uuid REFERENCES event_prices(id) ON DELETE SET NULL,
    amount_cents bigint NOT NULL DEFAULT 0,
    order_id     uuid REFERENCES orders(id) ON DELETE SET NULL,
    promo_code_id uuid REFERENCES promo_codes(id) ON DELETE SET NULL,
    checked_in_at timestamptz,
    source       text,
    legacy_civi_id bigint,
    legacy_table text,
    created_at   timestamptz NOT NULL DEFAULT now(),
    updated_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX registrations_event_idx ON registrations (event_id);
CREATE INDEX registrations_contact_idx ON registrations (contact_id);
CREATE UNIQUE INDEX registrations_legacy_idx ON registrations (legacy_table, legacy_civi_id) WHERE legacy_civi_id IS NOT NULL;
-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
DROP TABLE IF EXISTS registrations;
DROP TABLE IF EXISTS promo_codes;
DROP TABLE IF EXISTS event_prices;
DROP TABLE IF EXISTS event_occurrences;
DROP TABLE IF EXISTS events;
-- +goose StatementEnd
