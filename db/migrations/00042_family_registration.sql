-- +goose Up

-- Family / household registration: a member can register family members (e.g. a
-- parent booking a child into a youth camp) and pay for them. The attendee stays
-- registrations.contact_id (keeps capacity/waitlist/check-in correct); the member
-- who made the booking is recorded in registered_by_contact_id. For
-- self-registration the two are equal.
-- +goose StatementBegin
ALTER TABLE registrations
    ADD COLUMN IF NOT EXISTS registered_by_contact_id uuid REFERENCES contacts(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS registrations_registered_by_idx ON registrations (registered_by_contact_id);
-- +goose StatementEnd

-- Seed the family relationship types used by the member portal. relationship_types
-- has no unique constraint on name_a_b, so guard each insert with NOT EXISTS to stay
-- idempotent across re-runs / existing data.
-- +goose StatementBegin
INSERT INTO relationship_types (name_a_b, name_b_a)
SELECT 'Parent of', 'Child of'
WHERE NOT EXISTS (SELECT 1 FROM relationship_types WHERE name_a_b = 'Parent of');

INSERT INTO relationship_types (name_a_b, name_b_a)
SELECT 'Guardian of', 'Dependent of'
WHERE NOT EXISTS (SELECT 1 FROM relationship_types WHERE name_a_b = 'Guardian of');

INSERT INTO relationship_types (name_a_b, name_b_a)
SELECT 'Spouse of', 'Spouse of'
WHERE NOT EXISTS (SELECT 1 FROM relationship_types WHERE name_a_b = 'Spouse of');
-- +goose StatementEnd

-- +goose Down
-- Drop only the column + index. The seeded relationship_types are intentionally
-- LEFT IN PLACE on down-migration: other data (contact_relationships) may reference
-- them and they are harmless reference rows.
-- +goose StatementBegin
DROP INDEX IF EXISTS registrations_registered_by_idx;
ALTER TABLE registrations DROP COLUMN IF EXISTS registered_by_contact_id;
-- +goose StatementEnd
