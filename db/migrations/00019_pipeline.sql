-- +goose Up
-- +goose StatementBegin
-- Moves-management / major-gift pipeline: an opportunity is a tracked "ask" that
-- moves a prospect through cultivation stages toward a gift.
CREATE TABLE opportunities (
    id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    contact_id        uuid NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
    owner_id          uuid REFERENCES users(id) ON DELETE SET NULL,
    title             text NOT NULL,
    stage             text NOT NULL DEFAULT 'identification'
        CHECK (stage IN ('identification','qualification','cultivation','solicitation','stewardship')),
    status            text NOT NULL DEFAULT 'open' CHECK (status IN ('open','won','lost')),
    amount_cents      bigint NOT NULL DEFAULT 0,
    probability       int NOT NULL DEFAULT 0 CHECK (probability BETWEEN 0 AND 100),
    expected_close    date,
    fund_id           uuid REFERENCES funds(id) ON DELETE SET NULL,
    campaign_id       uuid REFERENCES campaigns(id) ON DELETE SET NULL,
    next_action       text NOT NULL DEFAULT '',
    next_action_date  date,
    notes             text NOT NULL DEFAULT '',
    closed_at         timestamptz,
    created_at        timestamptz NOT NULL DEFAULT now(),
    updated_at        timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX opportunities_stage_idx ON opportunities (status, stage);
CREATE INDEX opportunities_contact_idx ON opportunities (contact_id);
CREATE INDEX opportunities_owner_idx ON opportunities (owner_id);

-- Each stage change (a "move") is logged for the moves-management history.
CREATE TABLE opportunity_activities (
    id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    opportunity_id uuid NOT NULL REFERENCES opportunities(id) ON DELETE CASCADE,
    from_stage     text,
    to_stage       text,
    note           text NOT NULL DEFAULT '',
    actor_id       uuid REFERENCES users(id) ON DELETE SET NULL,
    at             timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX opportunity_activities_opp_idx ON opportunity_activities (opportunity_id, at DESC);
-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
DROP TABLE IF EXISTS opportunity_activities;
DROP TABLE IF EXISTS opportunities;
-- +goose StatementEnd
