-- +goose Up
-- Attachments migrated from CiviCRM's civicrm_file + civicrm_entity_file. The
-- bytes live in the BlobStore (object storage); this table records the pointer
-- and what entity each file belongs to. Polymorphic (entity_type, entity_id)
-- matches the notes/taggables pattern used elsewhere.
-- +goose StatementBegin
CREATE TABLE attachments (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entity_type text NOT NULL,
    entity_id   uuid,
    blob_key    text NOT NULL,
    filename    text NOT NULL DEFAULT '',
    mime_type   text NOT NULL DEFAULT '',
    size_bytes  bigint NOT NULL DEFAULT 0,
    legacy_civi_id bigint,
    legacy_table   text,
    created_at  timestamptz NOT NULL DEFAULT now(),
    UNIQUE (legacy_table, legacy_civi_id)
);
-- +goose StatementEnd
-- +goose StatementBegin
CREATE INDEX attachments_entity_idx ON attachments (entity_type, entity_id);
-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
DROP TABLE IF EXISTS attachments;
-- +goose StatementEnd
