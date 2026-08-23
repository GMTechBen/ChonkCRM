-- +goose Up

-- Relationship types + directed relationships between contacts.
-- +goose StatementBegin
CREATE TABLE relationship_types (
    id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name_a_b   text NOT NULL,          -- e.g. "Parent of"
    name_b_a   text NOT NULL,          -- e.g. "Child of"
    description text,
    is_active  boolean NOT NULL DEFAULT true,
    legacy_civi_id bigint,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE contact_relationships (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    contact_a_id uuid NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
    contact_b_id uuid NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
    type_id     uuid NOT NULL REFERENCES relationship_types(id) ON DELETE RESTRICT,
    start_date  date,
    end_date    date,
    is_active   boolean NOT NULL DEFAULT true,
    description text,
    legacy_civi_id bigint,
    created_at  timestamptz NOT NULL DEFAULT now(),
    CHECK (contact_a_id <> contact_b_id)
);
CREATE INDEX rel_a_idx ON contact_relationships (contact_a_id);
CREATE INDEX rel_b_idx ON contact_relationships (contact_b_id);
-- +goose StatementEnd

-- Hierarchical tags + a polymorphic join.
-- +goose StatementBegin
CREATE TABLE tags (
    id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name       text NOT NULL UNIQUE,
    label      text NOT NULL,
    parent_id  uuid REFERENCES tags(id) ON DELETE SET NULL,
    color      text,
    used_for   text NOT NULL DEFAULT 'contact',
    is_active  boolean NOT NULL DEFAULT true,
    legacy_civi_id bigint,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE taggables (
    tag_id      uuid NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
    entity_type text NOT NULL,
    entity_id   uuid NOT NULL,
    created_at  timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (tag_id, entity_type, entity_id)
);
CREATE INDEX taggables_entity_idx ON taggables (entity_type, entity_id);
-- +goose StatementEnd

-- Lists: static membership OR smart segment (stored filter). CiviCRM groups map here.
-- +goose StatementBegin
CREATE TABLE lists (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name        text NOT NULL,
    description text,
    kind        text NOT NULL DEFAULT 'static' CHECK (kind IN ('static','smart')),
    filter      jsonb NOT NULL DEFAULT '{}'::jsonb,  -- for smart lists
    chapter_id  uuid REFERENCES chapters(id) ON DELETE SET NULL,
    legacy_civi_id bigint,
    created_at  timestamptz NOT NULL DEFAULT now(),
    updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX lists_legacy_idx ON lists (legacy_civi_id) WHERE legacy_civi_id IS NOT NULL;
CREATE TABLE list_members (
    list_id    uuid NOT NULL REFERENCES lists(id) ON DELETE CASCADE,
    contact_id uuid NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
    added_at   timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (list_id, contact_id)
);
CREATE INDEX list_members_contact_idx ON list_members (contact_id);
-- +goose StatementEnd

-- Polymorphic notes.
-- +goose StatementBegin
CREATE TABLE notes (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entity_type text NOT NULL,
    entity_id   uuid NOT NULL,
    subject     text,
    body        text NOT NULL DEFAULT '',
    author_id   uuid REFERENCES users(id) ON DELETE SET NULL,
    legacy_civi_id bigint,
    created_at  timestamptz NOT NULL DEFAULT now(),
    updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX notes_entity_idx ON notes (entity_type, entity_id);
-- +goose StatementEnd

-- Activity timeline (calls, meetings, emails, and auto-logged domain events).
-- +goose StatementBegin
CREATE TABLE activities (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    contact_id  uuid NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
    type        text NOT NULL,           -- 'call','meeting','email','note','donation','registration',...
    subject     text,
    body        text,
    direction   text,                    -- 'inbound','outbound', or NULL
    medium      text,
    occurred_at timestamptz NOT NULL DEFAULT now(),
    chapter_id  uuid REFERENCES chapters(id) ON DELETE SET NULL,
    created_by  uuid REFERENCES users(id) ON DELETE SET NULL,
    source_type text,                    -- optional polymorphic source (e.g. 'donation')
    source_id   uuid,
    legacy_civi_id bigint,
    created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX activities_contact_time_idx ON activities (contact_id, occurred_at DESC);
-- +goose StatementEnd

-- Full-text search over contact names + dedupe helper index.
-- +goose StatementBegin
ALTER TABLE contacts ADD COLUMN search_tsv tsvector
    GENERATED ALWAYS AS (
        to_tsvector('simple',
            coalesce(first_name,'') || ' ' ||
            coalesce(last_name,'')  || ' ' ||
            coalesce(org_name,'')   || ' ' ||
            coalesce(display_name,''))
    ) STORED;
CREATE INDEX contacts_search_idx ON contacts USING gin (search_tsv);
CREATE INDEX contacts_name_dedupe_idx ON contacts (lower(first_name), lower(last_name));
-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
DROP INDEX IF EXISTS contacts_name_dedupe_idx;
DROP INDEX IF EXISTS contacts_search_idx;
ALTER TABLE contacts DROP COLUMN IF EXISTS search_tsv;
DROP TABLE IF EXISTS activities;
DROP TABLE IF EXISTS notes;
DROP TABLE IF EXISTS list_members;
DROP TABLE IF EXISTS lists;
DROP TABLE IF EXISTS taggables;
DROP TABLE IF EXISTS tags;
DROP TABLE IF EXISTS contact_relationships;
DROP TABLE IF EXISTS relationship_types;
-- +goose StatementEnd
