-- +goose Up
-- Optionally link a volunteer opportunity to an event ("this event needs
-- volunteers"). ON DELETE SET NULL so deleting an event never destroys the
-- opportunity's shifts, signups, or logged hours.
-- +goose StatementBegin
ALTER TABLE volunteer_opportunities
    ADD COLUMN IF NOT EXISTS event_id uuid REFERENCES events(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS vol_opp_event_idx ON volunteer_opportunities (event_id);
-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
DROP INDEX IF EXISTS vol_opp_event_idx;
ALTER TABLE volunteer_opportunities DROP COLUMN IF EXISTS event_id;
-- +goose StatementEnd
