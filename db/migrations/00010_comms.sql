-- +goose Up

-- +goose StatementBegin
CREATE TABLE message_templates (
    id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name       text NOT NULL,
    channel    text NOT NULL DEFAULT 'email' CHECK (channel IN ('email','sms','slack')),
    subject    text,                      -- email only
    body       text NOT NULL DEFAULT '',  -- supports {{first_name}} etc.
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);
-- +goose StatementEnd

-- +goose StatementBegin
CREATE TABLE email_sends (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    contact_id  uuid REFERENCES contacts(id) ON DELETE SET NULL,
    template_id uuid REFERENCES message_templates(id) ON DELETE SET NULL,
    to_email    text NOT NULL,
    subject     text,
    status      text NOT NULL DEFAULT 'sent',  -- sent|failed|suppressed
    opened_at   timestamptz,
    clicked_at  timestamptz,
    created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX email_sends_contact_idx ON email_sends (contact_id, created_at);

CREATE TABLE email_events (
    id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    email_send_id uuid NOT NULL REFERENCES email_sends(id) ON DELETE CASCADE,
    type          text NOT NULL,           -- open|click|bounce|unsub
    at            timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE sms_sends (
    id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    contact_id uuid REFERENCES contacts(id) ON DELETE SET NULL,
    to_number  text NOT NULL,
    body       text NOT NULL,
    status     text NOT NULL DEFAULT 'sent',
    created_at timestamptz NOT NULL DEFAULT now()
);
-- +goose StatementEnd

-- Journeys (drip / nurture sequences).
-- +goose StatementBegin
CREATE TABLE journeys (
    id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name          text NOT NULL,
    trigger_event text,                    -- NULL = manual enroll only
    is_active     boolean NOT NULL DEFAULT true,
    created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX journeys_trigger_idx ON journeys (trigger_event) WHERE is_active;

CREATE TABLE journey_steps (
    id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    journey_id uuid NOT NULL REFERENCES journeys(id) ON DELETE CASCADE,
    position   integer NOT NULL,           -- 0-based order
    kind       text NOT NULL CHECK (kind IN ('email','sms','slack','wait','tag')),
    config     jsonb NOT NULL DEFAULT '{}'::jsonb,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (journey_id, position)
);

CREATE TABLE journey_enrollments (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    journey_id  uuid NOT NULL REFERENCES journeys(id) ON DELETE CASCADE,
    contact_id  uuid NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
    current_step integer NOT NULL DEFAULT 0,
    status      text NOT NULL DEFAULT 'active' CHECK (status IN ('active','completed','cancelled')),
    next_run_at timestamptz NOT NULL DEFAULT now(),
    created_at  timestamptz NOT NULL DEFAULT now(),
    updated_at  timestamptz NOT NULL DEFAULT now(),
    UNIQUE (journey_id, contact_id)
);
CREATE INDEX journey_enroll_due_idx ON journey_enrollments (next_run_at) WHERE status='active';

CREATE TABLE journey_events (
    id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    enrollment_id uuid NOT NULL REFERENCES journey_enrollments(id) ON DELETE CASCADE,
    step_position integer NOT NULL,
    detail        text,
    at            timestamptz NOT NULL DEFAULT now()
);
-- +goose StatementEnd

-- Engagement score + communication preferences.
-- +goose StatementBegin
CREATE TABLE engagement_scores (
    contact_id uuid PRIMARY KEY REFERENCES contacts(id) ON DELETE CASCADE,
    score      integer NOT NULL DEFAULT 0,
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE communication_preferences (
    id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    contact_id uuid NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
    topic      text NOT NULL DEFAULT 'all',   -- 'all','newsletter','events',...
    channel    text NOT NULL DEFAULT 'email',
    subscribed boolean NOT NULL DEFAULT true,
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (contact_id, topic, channel)
);
-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
DROP TABLE IF EXISTS communication_preferences;
DROP TABLE IF EXISTS engagement_scores;
DROP TABLE IF EXISTS journey_events;
DROP TABLE IF EXISTS journey_enrollments;
DROP TABLE IF EXISTS journey_steps;
DROP TABLE IF EXISTS journeys;
DROP TABLE IF EXISTS sms_sends;
DROP TABLE IF EXISTS email_events;
DROP TABLE IF EXISTS email_sends;
DROP TABLE IF EXISTS message_templates;
-- +goose StatementEnd
