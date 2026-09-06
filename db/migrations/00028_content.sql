-- +goose Up
-- +goose StatementBegin
-- Content sections group gated content into browsable areas (perks, resources,
-- announcements). A section is just navigation metadata; gating is per item.
CREATE TABLE content_sections (
    key         text PRIMARY KEY,          -- e.g. 'perks', 'resources'
    label       text NOT NULL,
    description text NOT NULL DEFAULT '',
    icon        text NOT NULL DEFAULT '',  -- lucide icon name for the portal nav
    sort        int  NOT NULL DEFAULT 0,
    is_active   boolean NOT NULL DEFAULT true,
    created_at  timestamptz NOT NULL DEFAULT now()
);

-- Content items are authored in the admin UI and served to constituents via the
-- portal API, gated by `audience`. An empty audience means "any registered
-- community member"; otherwise the caller must hold at least one listed
-- entitlement (see auth.ConstituentAuth.Entitlements). body is a block/markdown
-- JSONB document interpreted by the portal + future mobile app.
CREATE TABLE content_items (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    slug         text NOT NULL UNIQUE,
    section      text NOT NULL REFERENCES content_sections(key) ON DELETE RESTRICT,
    title        text NOT NULL,
    summary      text NOT NULL DEFAULT '',
    body         jsonb NOT NULL DEFAULT '{}'::jsonb,
    hero_image_id uuid REFERENCES attachments(id) ON DELETE SET NULL,
    status       text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published')),
    audience     text[] NOT NULL DEFAULT '{}',   -- ANY-of entitlements; empty = all community
    sort         int  NOT NULL DEFAULT 0,
    published_at timestamptz,
    created_by   uuid REFERENCES users(id) ON DELETE SET NULL,
    custom       jsonb NOT NULL DEFAULT '{}'::jsonb,
    created_at   timestamptz NOT NULL DEFAULT now(),
    updated_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX content_items_section_idx ON content_items (section, status, sort);
CREATE INDEX content_items_audience_idx ON content_items USING gin (audience);

-- Seed the member-perks area (the first gated section) + a general resources area.
INSERT INTO content_sections (key, label, description, icon, sort) VALUES
  ('perks',     'Member Perks',   'Exclusive discounts and benefits for members', 'gift',       10),
  ('resources', 'Resources',      'Guides, maps, and how-tos for the community',  'book-open',  20),
  ('news',      'Announcements',  'News and updates from Chonk',              'megaphone',  30)
ON CONFLICT DO NOTHING;
-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
DROP TABLE IF EXISTS content_items;
DROP TABLE IF EXISTS content_sections;
-- +goose StatementEnd
