-- +goose Up
-- +goose StatementBegin
-- Opt-in public community profile. A constituent can make their profile public and
-- choose which high-level achievements to show. The public endpoint NEVER exposes
-- PII, giving amounts, or contact details — only the toggled achievement summary.
CREATE TABLE community_profiles (
    contact_id   uuid PRIMARY KEY REFERENCES contacts(id) ON DELETE CASCADE,
    is_public    boolean NOT NULL DEFAULT false,
    public_slug  text UNIQUE,             -- set when made public; used in /public/profiles/{slug}
    display_name text NOT NULL DEFAULT '',-- optional public handle; falls back to contact display_name
    bio          text NOT NULL DEFAULT '',
    show_badges  boolean NOT NULL DEFAULT true,
    show_hours   boolean NOT NULL DEFAULT true,
    show_chapter boolean NOT NULL DEFAULT true,
    created_at   timestamptz NOT NULL DEFAULT now(),
    updated_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX community_profiles_public_idx ON community_profiles (is_public) WHERE is_public;
-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
DROP TABLE IF EXISTS community_profiles;
-- +goose StatementEnd
