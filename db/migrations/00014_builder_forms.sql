-- +goose Up
-- Re-editable block layout for the visual email builder (body still holds the
-- rendered HTML; design holds the block tree so the builder can round-trip).
-- +goose StatementBegin
ALTER TABLE message_templates ADD COLUMN IF NOT EXISTS design jsonb NOT NULL DEFAULT '{}'::jsonb;
-- +goose StatementEnd

-- Membership signup forms — the embeddable, drag-drop-built counterpart to
-- donation_pages, for the membership-join widget. config holds the element tree.
-- +goose StatementBegin
CREATE TABLE membership_forms (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    slug        text NOT NULL UNIQUE,
    title       text NOT NULL DEFAULT '',
    intro       text NOT NULL DEFAULT '',
    is_active   boolean NOT NULL DEFAULT true,
    type_ids    uuid[] NOT NULL DEFAULT '{}',
    config      jsonb NOT NULL DEFAULT '{}'::jsonb,
    created_at  timestamptz NOT NULL DEFAULT now(),
    updated_at  timestamptz NOT NULL DEFAULT now()
);
-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
DROP TABLE IF EXISTS membership_forms;
ALTER TABLE message_templates DROP COLUMN IF EXISTS design;
-- +goose StatementEnd
