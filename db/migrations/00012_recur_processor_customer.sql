-- +goose Up
-- Preserve the full processor linkage when adopting existing subscriptions on
-- cutover: we already keep processor_subscription_id + payment_token; add the
-- customer id so a migrated Stripe plan is fully wired to the live subscription
-- (subscription + customer + payment method) and is never recreated.
-- +goose StatementBegin
ALTER TABLE recurring_plans ADD COLUMN IF NOT EXISTS processor_customer_id text;
-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
ALTER TABLE recurring_plans DROP COLUMN IF EXISTS processor_customer_id;
-- +goose StatementEnd
