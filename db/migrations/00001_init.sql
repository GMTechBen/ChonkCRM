-- +goose Up
-- +goose StatementBegin
CREATE EXTENSION IF NOT EXISTS pgcrypto;
-- +goose StatementEnd

-- Regional chapters (Chonk has ~11). Carries the Slack community channel id.
-- +goose StatementBegin
CREATE TABLE chapters (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name            text NOT NULL,
    slug            text NOT NULL UNIQUE,
    region          text,
    slack_channel_id text,
    is_active       boolean NOT NULL DEFAULT true,
    created_at      timestamptz NOT NULL DEFAULT now(),
    updated_at      timestamptz NOT NULL DEFAULT now()
);
-- +goose StatementEnd

-- Unified contact: person | organization | household.
-- Custom fields live in `custom` (JSONB) driven by custom_field_defs — this
-- replaces CiviCRM's per-group value tables. legacy_* enable idempotent import.
-- +goose StatementBegin
CREATE TABLE contacts (
    id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    kind             text NOT NULL DEFAULT 'person'
                       CHECK (kind IN ('person','organization','household')),
    first_name       text,
    last_name        text,
    org_name         text,
    display_name     text NOT NULL DEFAULT '',
    lifecycle_stage  text,
    source           text,
    birth_date       date,
    is_minor         boolean NOT NULL DEFAULT false,
    do_not_email     boolean NOT NULL DEFAULT false,
    do_not_phone     boolean NOT NULL DEFAULT false,
    do_not_sms       boolean NOT NULL DEFAULT false,
    is_deceased      boolean NOT NULL DEFAULT false,
    preferred_channel text,
    primary_chapter_id uuid REFERENCES chapters(id) ON DELETE SET NULL,
    custom           jsonb NOT NULL DEFAULT '{}'::jsonb,
    legacy_civi_id   bigint,
    legacy_table     text,
    created_at       timestamptz NOT NULL DEFAULT now(),
    updated_at       timestamptz NOT NULL DEFAULT now(),
    deleted_at       timestamptz
);
CREATE INDEX contacts_display_name_idx ON contacts (lower(display_name));
CREATE INDEX contacts_custom_gin_idx ON contacts USING gin (custom);
CREATE UNIQUE INDEX contacts_legacy_idx ON contacts (legacy_table, legacy_civi_id)
    WHERE legacy_civi_id IS NOT NULL;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE TABLE emails (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    contact_id  uuid NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
    address     text NOT NULL,
    type        text,
    is_primary  boolean NOT NULL DEFAULT false,
    is_bulk_ok  boolean NOT NULL DEFAULT true,
    on_hold     boolean NOT NULL DEFAULT false,
    verified_at timestamptz,
    created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX emails_contact_idx ON emails (contact_id);
CREATE INDEX emails_address_idx ON emails (lower(address));
-- +goose StatementEnd

-- +goose StatementBegin
CREATE TABLE phones (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    contact_id  uuid NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
    number_e164 text NOT NULL,
    type        text,
    is_primary  boolean NOT NULL DEFAULT false,
    sms_ok      boolean NOT NULL DEFAULT false,
    created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX phones_contact_idx ON phones (contact_id);
-- +goose StatementEnd

-- +goose StatementBegin
CREATE TABLE addresses (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    contact_id   uuid NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
    type         text,
    line1        text,
    line2        text,
    city         text,
    region       text,
    postal_code  text,
    country      text NOT NULL DEFAULT 'US',
    latitude     double precision,
    longitude    double precision,
    is_primary   boolean NOT NULL DEFAULT false,
    created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX addresses_contact_idx ON addresses (contact_id);
-- +goose StatementEnd

-- Registry that drives custom fields for any entity (UI, validation, indexing).
-- +goose StatementBegin
CREATE TABLE custom_field_defs (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entity_type  text NOT NULL,               -- 'contact','donation','event',...
    field_group  text,
    key          text NOT NULL,               -- JSONB key in the entity's custom column
    label        text NOT NULL,
    data_type    text NOT NULL,               -- 'string','int','float','money','date','bool','select','multiselect'
    options      jsonb NOT NULL DEFAULT '[]'::jsonb,
    validation   jsonb NOT NULL DEFAULT '{}'::jsonb,
    is_required  boolean NOT NULL DEFAULT false,
    weight       integer NOT NULL DEFAULT 0,
    is_active    boolean NOT NULL DEFAULT true,
    created_at   timestamptz NOT NULL DEFAULT now(),
    UNIQUE (entity_type, key)
);
-- +goose StatementEnd

-- Staff auth + RBAC skeleton (deep permissions hardened in Phase 9).
-- +goose StatementBegin
CREATE TABLE users (
    id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    email         text NOT NULL UNIQUE,
    display_name  text NOT NULL DEFAULT '',
    password_hash text,
    mfa_secret    text,
    mfa_enabled   boolean NOT NULL DEFAULT false,
    is_active     boolean NOT NULL DEFAULT true,
    created_at    timestamptz NOT NULL DEFAULT now(),
    updated_at    timestamptz NOT NULL DEFAULT now()
);
-- +goose StatementEnd

-- Social/OIDC identities linked to a user (Google, Facebook, generic OIDC).
-- +goose StatementBegin
CREATE TABLE identities (
    id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    provider   text NOT NULL,     -- 'google','facebook','oidc'
    subject    text NOT NULL,     -- provider's stable subject id
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (provider, subject)
);
-- +goose StatementEnd

-- Roles act as permission templates (bundles of grants).
-- +goose StatementBegin
CREATE TABLE roles (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name        text NOT NULL UNIQUE,
    description text,
    is_system   boolean NOT NULL DEFAULT false,
    created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE permissions (
    id   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    key  text NOT NULL UNIQUE       -- e.g. 'contacts.read','donations.write'
);
CREATE TABLE role_permissions (
    role_id       uuid NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
    permission_id uuid NOT NULL REFERENCES permissions(id) ON DELETE CASCADE,
    PRIMARY KEY (role_id, permission_id)
);
-- role assignment, optionally scoped to a chapter (chapter-scoped access).
CREATE TABLE role_assignments (
    id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role_id    uuid NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
    chapter_id uuid REFERENCES chapters(id) ON DELETE CASCADE,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (user_id, role_id, chapter_id)
);
-- +goose StatementEnd

-- Append-only audit trail for every mutation.
-- +goose StatementBegin
CREATE TABLE audit_log (
    id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    actor_id    uuid,
    actor_kind  text,
    action      text NOT NULL,       -- 'create','update','delete'
    entity_type text NOT NULL,
    entity_id   text NOT NULL,
    changes     jsonb,
    at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_entity_idx ON audit_log (entity_type, entity_id);
CREATE INDEX audit_at_idx ON audit_log (at);
-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
DROP TABLE IF EXISTS audit_log;
DROP TABLE IF EXISTS role_assignments;
DROP TABLE IF EXISTS role_permissions;
DROP TABLE IF EXISTS permissions;
DROP TABLE IF EXISTS roles;
DROP TABLE IF EXISTS identities;
DROP TABLE IF EXISTS users;
DROP TABLE IF EXISTS custom_field_defs;
DROP TABLE IF EXISTS addresses;
DROP TABLE IF EXISTS phones;
DROP TABLE IF EXISTS emails;
DROP TABLE IF EXISTS contacts;
DROP TABLE IF EXISTS chapters;
-- +goose StatementEnd
