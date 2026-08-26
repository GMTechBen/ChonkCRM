-- +goose Up
-- +goose StatementBegin
-- A donor tier ladder: ordered levels, each with a giving condition (a segment
-- filter) and a target membership type. A reconciler assigns each contact the
-- highest level they qualify for and demotes those who no longer do.
CREATE TABLE tier_ladders (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name        text NOT NULL,
    description text NOT NULL DEFAULT '',
    is_active   boolean NOT NULL DEFAULT true,
    created_at  timestamptz NOT NULL DEFAULT now(),
    updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE tier_levels (
    id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    ladder_id          uuid NOT NULL REFERENCES tier_ladders(id) ON DELETE CASCADE,
    position           int NOT NULL DEFAULT 0,   -- 0 = highest tier, evaluated first
    name               text NOT NULL,
    filter             jsonb NOT NULL DEFAULT '{}'::jsonb, -- segment filter qualifying for this level
    membership_type_id uuid REFERENCES membership_types(id) ON DELETE SET NULL,
    is_default         boolean NOT NULL DEFAULT false,     -- floor level for on-ladder contacts matching nothing
    created_at         timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX tier_levels_ladder_idx ON tier_levels (ladder_id, position);
-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
DROP TABLE IF EXISTS tier_levels;
DROP TABLE IF EXISTS tier_ladders;
-- +goose StatementEnd
