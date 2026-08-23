-- +goose Up

-- Skills catalog + per-contact skills.
-- +goose StatementBegin
CREATE TABLE skills (
    id       uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name     text NOT NULL UNIQUE,
    category text,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE contact_skills (
    contact_id uuid NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
    skill_id   uuid NOT NULL REFERENCES skills(id) ON DELETE CASCADE,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (contact_id, skill_id)
);
CREATE INDEX contact_skills_skill_idx ON contact_skills (skill_id);
-- +goose StatementEnd

-- Certifications catalog + per-contact issuance (with optional expiry).
-- +goose StatementBegin
CREATE TABLE certifications (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name         text NOT NULL UNIQUE,
    description  text,
    valid_months integer NOT NULL DEFAULT 0,   -- 0 = never expires
    created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE contact_certifications (
    id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    contact_id       uuid NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
    certification_id uuid NOT NULL REFERENCES certifications(id) ON DELETE CASCADE,
    issued_at        date NOT NULL DEFAULT current_date,
    expires_at       date,
    source           text,       -- e.g. "training:<event_id>"
    verified_by      uuid REFERENCES users(id) ON DELETE SET NULL,
    created_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX contact_certs_contact_idx ON contact_certifications (contact_id);
CREATE INDEX contact_certs_cert_idx ON contact_certifications (certification_id);
-- +goose StatementEnd

-- Volunteer profile (one per contact).
-- +goose StatementBegin
CREATE TABLE volunteer_profiles (
    contact_id       uuid PRIMARY KEY REFERENCES contacts(id) ON DELETE CASCADE,
    interests        text,
    availability     jsonb NOT NULL DEFAULT '{}'::jsonb,
    waiver_signed_at timestamptz,
    emergency_contact jsonb NOT NULL DEFAULT '{}'::jsonb,
    created_at       timestamptz NOT NULL DEFAULT now(),
    updated_at       timestamptz NOT NULL DEFAULT now()
);
-- +goose StatementEnd

-- Volunteer role catalog (sawyer, ride leader, camp counselor, ...).
-- +goose StatementBegin
CREATE TABLE volunteer_roles (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name        text NOT NULL UNIQUE,
    description text,
    created_at  timestamptz NOT NULL DEFAULT now()
);
-- +goose StatementEnd

-- Opportunities (trail days, camps, education programs) + shifts + signups.
-- +goose StatementBegin
CREATE TABLE volunteer_opportunities (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    title        text NOT NULL,
    type         text NOT NULL DEFAULT 'trail_day'
                   CHECK (type IN ('trail_day','camp','education','event','other')),
    chapter_id   uuid REFERENCES chapters(id) ON DELETE SET NULL,
    location     text,
    description  text,
    needed_count integer NOT NULL DEFAULT 0,
    starts_on    date,
    is_active    boolean NOT NULL DEFAULT true,
    legacy_civi_id bigint,
    legacy_table text,
    created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX vol_opp_legacy_idx ON volunteer_opportunities (legacy_table, legacy_civi_id) WHERE legacy_civi_id IS NOT NULL;

CREATE TABLE volunteer_shifts (
    id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    opportunity_id uuid NOT NULL REFERENCES volunteer_opportunities(id) ON DELETE CASCADE,
    start_at       timestamptz NOT NULL,
    end_at         timestamptz,
    capacity       integer NOT NULL DEFAULT 0,
    role_id        uuid REFERENCES volunteer_roles(id) ON DELETE SET NULL,
    created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX vol_shifts_opp_idx ON volunteer_shifts (opportunity_id, start_at);

CREATE TABLE volunteer_signups (
    id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    shift_id   uuid NOT NULL REFERENCES volunteer_shifts(id) ON DELETE CASCADE,
    contact_id uuid NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
    status     text NOT NULL DEFAULT 'signed_up'
                 CHECK (status IN ('signed_up','attended','cancelled','no_show')),
    checked_in_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (shift_id, contact_id)
);
CREATE INDEX vol_signups_contact_idx ON volunteer_signups (contact_id);
-- +goose StatementEnd

-- Direct role assignment to an event/opportunity/shift (one-screen add-volunteer).
-- +goose StatementBegin
CREATE TABLE volunteer_assignments (
    id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    contact_id     uuid NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
    role_id        uuid REFERENCES volunteer_roles(id) ON DELETE SET NULL,
    event_id       uuid REFERENCES events(id) ON DELETE CASCADE,
    opportunity_id uuid REFERENCES volunteer_opportunities(id) ON DELETE CASCADE,
    shift_id       uuid REFERENCES volunteer_shifts(id) ON DELETE CASCADE,
    status         text NOT NULL DEFAULT 'assigned'
                     CHECK (status IN ('assigned','confirmed','attended','cancelled','no_show')),
    checked_in_at  timestamptz,
    created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX vol_assign_contact_idx ON volunteer_assignments (contact_id);
CREATE INDEX vol_assign_event_idx ON volunteer_assignments (event_id);
-- +goose StatementEnd

-- Hours ledger (per contact, from attendance/check-in or manual entry).
-- +goose StatementBegin
CREATE TABLE hours_log (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    contact_id   uuid NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
    hours        numeric(7,2) NOT NULL DEFAULT 0,
    source       text NOT NULL DEFAULT 'manual'
                   CHECK (source IN ('event','trail_day','training','shift','manual')),
    source_id    uuid,
    activity_date date NOT NULL DEFAULT current_date,
    impact_cents bigint NOT NULL DEFAULT 0,
    verified_by  uuid REFERENCES users(id) ON DELETE SET NULL,
    note         text,
    created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX hours_log_contact_idx ON hours_log (contact_id, activity_date);
-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
DROP TABLE IF EXISTS hours_log;
DROP TABLE IF EXISTS volunteer_assignments;
DROP TABLE IF EXISTS volunteer_signups;
DROP TABLE IF EXISTS volunteer_shifts;
DROP TABLE IF EXISTS volunteer_opportunities;
DROP TABLE IF EXISTS volunteer_roles;
DROP TABLE IF EXISTS volunteer_profiles;
DROP TABLE IF EXISTS contact_certifications;
DROP TABLE IF EXISTS certifications;
DROP TABLE IF EXISTS contact_skills;
DROP TABLE IF EXISTS skills;
-- +goose StatementEnd
