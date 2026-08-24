-- +goose Up
-- +goose StatementBegin
CREATE EXTENSION IF NOT EXISTS vector;
-- +goose StatementEnd

-- Embeddings for semantic search / RAG. The column is unspecified-dimension so it
-- works with any model (OpenAI 1536-dim, local small-dim, etc.); all rows use the
-- same configured model, so KNN comparisons are consistent.
-- +goose StatementBegin
CREATE TABLE embeddings (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entity_type text NOT NULL,
    entity_id   uuid NOT NULL,
    content     text NOT NULL DEFAULT '',
    embedding   vector,
    updated_at  timestamptz NOT NULL DEFAULT now(),
    UNIQUE (entity_type, entity_id)
);
-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
DROP TABLE IF EXISTS embeddings;
-- +goose StatementEnd
