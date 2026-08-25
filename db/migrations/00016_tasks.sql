-- +goose Up
-- Tasks / reminders — assignable to-dos with due dates, optionally tied to a
-- contact. The gift-officer workflow backbone (Virtuous-style "my tasks").
-- +goose StatementBegin
CREATE TABLE tasks (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    title        text NOT NULL,
    notes        text NOT NULL DEFAULT '',
    status       text NOT NULL DEFAULT 'open' CHECK (status = ANY (ARRAY['open','done','cancelled'])),
    priority     text NOT NULL DEFAULT 'normal' CHECK (priority = ANY (ARRAY['low','normal','high'])),
    due_date     date,
    assignee_id  uuid REFERENCES users(id) ON DELETE SET NULL,
    contact_id   uuid REFERENCES contacts(id) ON DELETE CASCADE,
    created_by   uuid REFERENCES users(id) ON DELETE SET NULL,
    completed_at timestamptz,
    created_at   timestamptz NOT NULL DEFAULT now(),
    updated_at   timestamptz NOT NULL DEFAULT now()
);
-- +goose StatementEnd
-- +goose StatementBegin
CREATE INDEX tasks_assignee_status_idx ON tasks (assignee_id, status, due_date);
-- +goose StatementEnd
-- +goose StatementBegin
CREATE INDEX tasks_contact_idx ON tasks (contact_id);
-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
DROP TABLE IF EXISTS tasks;
-- +goose StatementEnd
