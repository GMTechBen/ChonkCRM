-- +goose Up
-- +goose StatementBegin
-- Stored-value gift cards. `scope` + `scope_ids` control what a card may be spent
-- on: 'any' (universal) or a domain ('store','donations','events','memberships')
-- optionally narrowed to specific entity ids (empty array = whole domain).
CREATE TABLE gift_cards (
    id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    code                 text NOT NULL UNIQUE,
    initial_cents        bigint NOT NULL,
    balance_cents        bigint NOT NULL,
    currency             text NOT NULL DEFAULT 'USD',
    status               text NOT NULL DEFAULT 'active' CHECK (status IN ('active','void','expired')),
    scope                text NOT NULL DEFAULT 'any' CHECK (scope IN ('any','store','donations','events','memberships')),
    scope_ids            uuid[] NOT NULL DEFAULT '{}',
    purchaser_contact_id uuid REFERENCES contacts(id) ON DELETE SET NULL,
    recipient_contact_id uuid REFERENCES contacts(id) ON DELETE SET NULL,
    recipient_email      text,
    recipient_name       text,
    message              text,
    issued_at            timestamptz NOT NULL DEFAULT now(),
    expires_at           timestamptz,
    created_by           uuid,
    created_at           timestamptz NOT NULL DEFAULT now(),
    updated_at           timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX gift_cards_recipient_idx ON gift_cards(recipient_contact_id);

-- Append-only ledger of every balance change (issue/redeem/adjust/void/refund).
CREATE TABLE gift_card_transactions (
    id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    gift_card_id        uuid NOT NULL REFERENCES gift_cards(id) ON DELETE CASCADE,
    kind                text NOT NULL CHECK (kind IN ('issue','redeem','adjust','void','refund')),
    amount_cents        bigint NOT NULL,   -- signed: +issue/refund, -redeem
    balance_after_cents bigint NOT NULL,
    order_id            uuid REFERENCES orders(id) ON DELETE SET NULL,
    payment_id          uuid REFERENCES payments(id) ON DELETE SET NULL,
    note                text,
    created_by          uuid,
    created_at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX gc_txn_card_idx ON gift_card_transactions(gift_card_id, created_at DESC);
-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
DROP TABLE IF EXISTS gift_card_transactions;
DROP TABLE IF EXISTS gift_cards;
-- +goose StatementEnd
