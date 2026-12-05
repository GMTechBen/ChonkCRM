-- +goose Up
-- +goose StatementBegin
-- Capture the destination address on the fulfillment at checkout time. Shipments
-- keep their own address column for actual ship events; this is where the order
-- should be shipped (collected from the public checkout).
ALTER TABLE fulfillments ADD COLUMN IF NOT EXISTS shipping_address jsonb;
-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
ALTER TABLE fulfillments DROP COLUMN IF EXISTS shipping_address;
-- +goose StatementEnd
