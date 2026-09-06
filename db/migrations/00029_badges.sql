-- +goose Up
-- +goose StatementBegin
-- Badge definitions. criteria drives auto-awarding; a "manual" criteria type is
-- only ever awarded by staff (board member, chapter, honorary). points feed the
-- community level. category groups them in the UI.
CREATE TABLE badges (
    id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    slug          text NOT NULL UNIQUE,
    name          text NOT NULL,
    description   text NOT NULL DEFAULT '',
    icon          text NOT NULL DEFAULT 'award',   -- lucide icon name
    category      text NOT NULL DEFAULT 'milestone', -- volunteer|giving|event|role|chapter|milestone
    criteria      jsonb NOT NULL DEFAULT '{"type":"manual"}'::jsonb,
    tier          text NOT NULL DEFAULT 'bronze' CHECK (tier IN ('bronze','silver','gold','special')),
    points        int  NOT NULL DEFAULT 10,
    public_default boolean NOT NULL DEFAULT true,   -- show on public profile by default
    is_active     boolean NOT NULL DEFAULT true,
    sort          int  NOT NULL DEFAULT 0,
    created_at    timestamptz NOT NULL DEFAULT now()
);

-- Awarded badges. awarded_by NULL = auto-awarded by the criteria engine.
CREATE TABLE contact_badges (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    contact_id  uuid NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
    badge_id    uuid NOT NULL REFERENCES badges(id) ON DELETE CASCADE,
    awarded_at  timestamptz NOT NULL DEFAULT now(),
    awarded_by  uuid REFERENCES users(id) ON DELETE SET NULL,
    source      text NOT NULL DEFAULT 'auto',
    UNIQUE (contact_id, badge_id)
);
CREATE INDEX contact_badges_contact_idx ON contact_badges (contact_id);
CREATE INDEX contact_badges_badge_idx ON contact_badges (badge_id);

-- Starter badge catalog for Chonk. Criteria types the engine understands:
--   hours_gte, events_gte, gifts_gte, giving_cents_gte, member, manual.
INSERT INTO badges (slug, name, description, icon, category, criteria, tier, points, sort) VALUES
  ('first-gift',    'First Gift',        'Made your first donation',              'heart',      'giving',    '{"type":"gifts_gte","value":1}',            'bronze', 10, 10),
  ('generous-donor','Generous Donor',    'Given $250 or more in total',           'gem',        'giving',    '{"type":"giving_cents_gte","value":25000}', 'silver', 25, 11),
  ('trail-crew',    'Trail Crew',        'Logged 10 volunteer hours',             'hand-helping','volunteer','{"type":"hours_gte","value":10}',           'bronze', 15, 20),
  ('trail-boss',    'Trail Boss',        'Logged 50 volunteer hours',             'shovel',     'volunteer', '{"type":"hours_gte","value":50}',           'silver', 30, 21),
  ('trail-legend',  'Trail Legend',      'Logged 100 volunteer hours',            'mountain',   'volunteer', '{"type":"hours_gte","value":100}',          'gold',   60, 22),
  ('event-regular', 'Event Regular',     'Attended 5 events',                     'calendar-check','event', '{"type":"events_gte","value":5}',           'silver', 20, 30),
  ('card-carrier',  'Card Carrier',      'Active member of the alliance',         'id-card',    'milestone', '{"type":"member"}',                         'bronze', 15, 40),
  ('board-member',  'Board Member',      'Serves on the board of directors',      'gavel',      'role',      '{"type":"manual"}',                         'special',50, 50)
ON CONFLICT DO NOTHING;
-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
DROP TABLE IF EXISTS contact_badges;
DROP TABLE IF EXISTS badges;
-- +goose StatementEnd
