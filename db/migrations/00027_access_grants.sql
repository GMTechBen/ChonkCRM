-- +goose Up
-- +goose StatementBegin
-- Explicit access grants: give a contact an ad-hoc entitlement independent of
-- membership (e.g. 'board', 'youth-camp', 'volunteer'). Content gating (and the
-- gate-worker) matches these against a content item's audience list. Membership-
-- and chapter-derived entitlements are computed on the fly and are NOT stored here.
CREATE TABLE access_grants (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    contact_id  uuid NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
    entitlement text NOT NULL,        -- the grant string, e.g. 'board' or 'youth-camp'
    source      text NOT NULL DEFAULT 'manual', -- manual | import | automation
    granted_by  uuid REFERENCES users(id) ON DELETE SET NULL,
    note        text,
    expires_at  timestamptz,          -- NULL = never expires
    created_at  timestamptz NOT NULL DEFAULT now(),
    UNIQUE (contact_id, entitlement)
);
CREATE INDEX access_grants_contact_idx ON access_grants (contact_id);
CREATE INDEX access_grants_entitlement_idx ON access_grants (entitlement);
-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
DROP TABLE IF EXISTS access_grants;
-- +goose StatementEnd
