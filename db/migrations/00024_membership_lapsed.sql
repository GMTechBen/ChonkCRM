-- +goose Up
-- +goose StatementBegin
-- Track when a "membership lapsed" automation event has been emitted, so the
-- detector fires once per lapse (not every pass).
ALTER TABLE memberships ADD COLUMN lapsed_emitted_at timestamptz;
-- Backfill: stamp already-lapsed memberships so only future lapses trigger.
UPDATE memberships m SET lapsed_emitted_at = now()
FROM membership_types mt
WHERE mt.id = m.type_id
  AND m.end_date IS NOT NULL
  AND (m.end_date + (mt.grace_days || ' days')::interval) < current_date;
-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
ALTER TABLE memberships DROP COLUMN IF EXISTS lapsed_emitted_at;
-- +goose StatementEnd
