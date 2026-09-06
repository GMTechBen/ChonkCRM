-- +goose Up
-- +goose StatementBegin
-- Revocable refresh tokens for constituent (portal + mobile) sessions. Only the
-- SHA-256 hash of the opaque token is stored; the raw value lives only on the
-- client. Rotated on each refresh (old row revoked, new row issued).
CREATE TABLE constituent_refresh_tokens (
    id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    constituent_id uuid NOT NULL REFERENCES constituents(id) ON DELETE CASCADE,
    token_hash     text NOT NULL UNIQUE,
    expires_at     timestamptz NOT NULL,
    revoked_at     timestamptz,
    created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX constituent_refresh_tokens_cid_idx ON constituent_refresh_tokens (constituent_id);
-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
DROP TABLE IF EXISTS constituent_refresh_tokens;
-- +goose StatementEnd
