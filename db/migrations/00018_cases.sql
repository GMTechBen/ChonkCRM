-- +goose Up
-- Cases (CiviCase successor): a tracked matter tied to a contact with a type,
-- status workflow, priority, and assignee.
-- +goose StatementBegin
CREATE TABLE case_types (
    id        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name      text NOT NULL UNIQUE,
    is_active boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now()
);
-- +goose StatementEnd
-- +goose StatementBegin
INSERT INTO case_types (name) VALUES ('General'), ('Volunteer onboarding'), ('Grievance'), ('Scholarship request');
-- +goose StatementEnd
-- +goose StatementBegin
CREATE TABLE cases (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    contact_id   uuid NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
    case_type_id uuid REFERENCES case_types(id) ON DELETE SET NULL,
    subject      text NOT NULL,
    status       text NOT NULL DEFAULT 'open' CHECK (status = ANY (ARRAY['open','resolved','closed'])),
    priority     text NOT NULL DEFAULT 'normal' CHECK (priority = ANY (ARRAY['low','normal','high'])),
    assignee_id  uuid REFERENCES users(id) ON DELETE SET NULL,
    opened_date  date NOT NULL DEFAULT current_date,
    closed_date  date,
    details      text NOT NULL DEFAULT '',
    legacy_civi_id bigint, legacy_table text,
    created_at   timestamptz NOT NULL DEFAULT now(),
    updated_at   timestamptz NOT NULL DEFAULT now(),
    UNIQUE (legacy_table, legacy_civi_id)
);
-- +goose StatementEnd
-- +goose StatementBegin
CREATE INDEX cases_contact_idx ON cases (contact_id);
CREATE INDEX cases_status_idx ON cases (status);
-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
DROP TABLE IF EXISTS cases;
DROP TABLE IF EXISTS case_types;
-- +goose StatementEnd
