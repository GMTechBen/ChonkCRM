-- +goose Up
-- +goose StatementBegin
-- Silent/live auction items belonging to a fundraising moment. A "sold" item
-- records a paid gift against the moment (so winning bids count on the thermometer).
CREATE TABLE auction_items (
    id                      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    moment_id               uuid NOT NULL REFERENCES fundraising_moments(id) ON DELETE CASCADE,
    name                    text NOT NULL,
    description             text,
    category                text NOT NULL DEFAULT 'silent' CHECK (category IN ('silent','live')),
    fair_market_value_cents bigint NOT NULL DEFAULT 0,
    starting_bid_cents      bigint NOT NULL DEFAULT 0,
    min_increment_cents     bigint NOT NULL DEFAULT 500,
    image_url               text,
    status                  text NOT NULL DEFAULT 'open' CHECK (status IN ('open','closed','sold')),
    winner_contact_id       uuid REFERENCES contacts(id) ON DELETE SET NULL,
    sold_cents              bigint,
    sort                    integer NOT NULL DEFAULT 0,
    created_at              timestamptz NOT NULL DEFAULT now(),
    updated_at              timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX auction_items_moment_idx ON auction_items(moment_id, sort);

-- Every bid (online or from the floor). The current high bid is max(amount_cents).
CREATE TABLE auction_bids (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    item_id      uuid NOT NULL REFERENCES auction_items(id) ON DELETE CASCADE,
    contact_id   uuid NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
    amount_cents bigint NOT NULL,
    source       text NOT NULL DEFAULT 'online' CHECK (source IN ('online','floor')),
    created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX auction_bids_item_idx ON auction_bids(item_id, amount_cents DESC);
-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
DROP TABLE IF EXISTS auction_bids;
DROP TABLE IF EXISTS auction_items;
-- +goose StatementEnd
