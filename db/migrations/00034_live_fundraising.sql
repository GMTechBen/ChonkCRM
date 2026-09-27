-- +goose Up
-- +goose StatementBegin
-- A live fundraising "moment" (gala / raise-the-paddle). It anchors on a campaign
-- (for the goal + running total) and optionally an event. The public display and
-- give pages are reached by slug. `match_pool_cents` + `match_multiplier` drive a
-- live matching banner ("your gift is doubled").
CREATE TABLE fundraising_moments (
    id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    slug             text NOT NULL UNIQUE,
    name             text NOT NULL,
    campaign_id      uuid NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
    event_id         uuid REFERENCES events(id) ON DELETE SET NULL,
    fund_id          uuid REFERENCES funds(id) ON DELETE SET NULL,
    status           text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','live','ended')),
    match_pool_cents bigint NOT NULL DEFAULT 0,
    match_multiplier numeric NOT NULL DEFAULT 1,   -- 1 = no match, 2 = dollar-for-dollar
    display_config   jsonb NOT NULL DEFAULT '{}'::jsonb,
    starts_at        timestamptz,
    ends_at          timestamptz,
    created_at       timestamptz NOT NULL DEFAULT now(),
    updated_at       timestamptz NOT NULL DEFAULT now()
);

-- Fund-a-need giving levels for a moment (e.g. "$1,000 sends a kid to camp",
-- with a target of 10). goal_qty = 0 means no target.
CREATE TABLE giving_levels (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    moment_id    uuid NOT NULL REFERENCES fundraising_moments(id) ON DELETE CASCADE,
    label        text NOT NULL,
    amount_cents bigint NOT NULL,
    goal_qty     integer NOT NULL DEFAULT 0,
    sort         integer NOT NULL DEFAULT 0,
    created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX giving_levels_moment_idx ON giving_levels(moment_id, sort);

-- Tag gifts (paid) and pledges (committed) to a moment + optional level so the
-- live thermometer, level board, and leaderboard are single indexed queries.
ALTER TABLE orders  ADD COLUMN fundraising_moment_id uuid REFERENCES fundraising_moments(id) ON DELETE SET NULL;
ALTER TABLE orders  ADD COLUMN giving_level_id       uuid REFERENCES giving_levels(id) ON DELETE SET NULL;
ALTER TABLE pledges ADD COLUMN fundraising_moment_id uuid REFERENCES fundraising_moments(id) ON DELETE SET NULL;
ALTER TABLE pledges ADD COLUMN giving_level_id       uuid REFERENCES giving_levels(id) ON DELETE SET NULL;
CREATE INDEX orders_moment_idx  ON orders(fundraising_moment_id)  WHERE fundraising_moment_id IS NOT NULL;
CREATE INDEX pledges_moment_idx ON pledges(fundraising_moment_id) WHERE fundraising_moment_id IS NOT NULL;
-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
ALTER TABLE pledges DROP COLUMN IF EXISTS giving_level_id;
ALTER TABLE pledges DROP COLUMN IF EXISTS fundraising_moment_id;
ALTER TABLE orders  DROP COLUMN IF EXISTS giving_level_id;
ALTER TABLE orders  DROP COLUMN IF EXISTS fundraising_moment_id;
DROP TABLE IF EXISTS giving_levels;
DROP TABLE IF EXISTS fundraising_moments;
-- +goose StatementEnd
