-- +goose Up
-- Rebrand the default org identity + seeded content from the old Chonk theme to
-- CHONK (the cat-themed demo brand). The org name shows in settings + outbound email.
ALTER TABLE org_settings ALTER COLUMN org_name SET DEFAULT 'Chonk Cat Collective';
UPDATE org_settings SET org_name = 'Chonk Cat Collective' WHERE org_name = 'Chonk Cat Collective';
UPDATE content_sections SET description = 'News and updates from Chonk' WHERE description = 'News and updates from Chonk';

-- +goose Down
ALTER TABLE org_settings ALTER COLUMN org_name SET DEFAULT 'Chonk Cat Collective';
