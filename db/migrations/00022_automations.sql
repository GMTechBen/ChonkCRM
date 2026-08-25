-- +goose Up
-- +goose StatementBegin
-- Extend automation_rules into a Zapier-style engine: rules can be triggered by a
-- domain event (existing) OR by a contact entering a smart segment (segment_id).
ALTER TABLE automation_rules
    ADD COLUMN segment_id  uuid REFERENCES lists(id) ON DELETE CASCADE,
    ADD COLUMN description text NOT NULL DEFAULT '',
    ADD COLUMN backfill    boolean NOT NULL DEFAULT false,
    ADD COLUMN updated_at  timestamptz NOT NULL DEFAULT now();
CREATE INDEX automation_rules_segment_idx ON automation_rules (segment_id) WHERE segment_id IS NOT NULL AND is_active;

-- Tracks which contacts are already "in" a segment rule, so actions fire once on
-- entry (not every evaluation pass).
CREATE TABLE automation_segment_state (
    rule_id    uuid NOT NULL REFERENCES automation_rules(id) ON DELETE CASCADE,
    contact_id uuid NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
    entered_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (rule_id, contact_id)
);
-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
DROP TABLE IF EXISTS automation_segment_state;
DROP INDEX IF EXISTS automation_rules_segment_idx;
ALTER TABLE automation_rules
    DROP COLUMN IF EXISTS segment_id,
    DROP COLUMN IF EXISTS description,
    DROP COLUMN IF EXISTS backfill,
    DROP COLUMN IF EXISTS updated_at;
-- +goose StatementEnd
