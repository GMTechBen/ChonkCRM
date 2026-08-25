-- +goose Up
-- +goose StatementBegin
-- Web-accessible surveys + petitions (CiviCampaign-style). Published surveys are
-- fillable by the public; responses feed back into the CRM as contacts + activity.
CREATE TABLE surveys (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    slug         text NOT NULL UNIQUE,
    title        text NOT NULL,
    description  text NOT NULL DEFAULT '',
    kind         text NOT NULL DEFAULT 'survey' CHECK (kind IN ('survey','petition')),
    status       text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published','closed')),
    fields       jsonb NOT NULL DEFAULT '[]',   -- question schema (from the form builder)
    settings     jsonb NOT NULL DEFAULT '{}',   -- thank-you message, petition goal, etc.
    campaign_id  uuid REFERENCES campaigns(id) ON DELETE SET NULL,
    created_at   timestamptz NOT NULL DEFAULT now(),
    updated_at   timestamptz NOT NULL DEFAULT now(),
    published_at timestamptz
);

CREATE TABLE survey_responses (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    survey_id    uuid NOT NULL REFERENCES surveys(id) ON DELETE CASCADE,
    contact_id   uuid REFERENCES contacts(id) ON DELETE SET NULL,
    display_name text NOT NULL DEFAULT '',
    email        text NOT NULL DEFAULT '',
    answers      jsonb NOT NULL DEFAULT '{}',
    comment      text NOT NULL DEFAULT '',
    submitted_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX survey_responses_survey_idx ON survey_responses (survey_id, submitted_at DESC);
-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
DROP TABLE IF EXISTS survey_responses;
DROP TABLE IF EXISTS surveys;
-- +goose StatementEnd
