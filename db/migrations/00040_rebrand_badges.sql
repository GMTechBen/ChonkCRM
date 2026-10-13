-- +goose Up
-- Rebrand the MTB-themed starter badges to cat-club equivalents (slugs/criteria
-- stay the same; only display names + one description change).
UPDATE badges SET name = 'Cuddle Crew'          WHERE slug = 'trail-crew';
UPDATE badges SET name = 'Litter Lead', icon = 'cat' WHERE slug = 'trail-boss';
UPDATE badges SET name = 'Chonk Legend', icon = 'crown' WHERE slug = 'trail-legend';
UPDATE badges SET description = 'Active Chonk member' WHERE slug = 'card-carrier';

-- +goose Down
UPDATE badges SET name = 'Trail Crew'   WHERE slug = 'trail-crew';
UPDATE badges SET name = 'Trail Boss',  icon = 'shovel'   WHERE slug = 'trail-boss';
UPDATE badges SET name = 'Trail Legend', icon = 'mountain' WHERE slug = 'trail-legend';
UPDATE badges SET description = 'Active member of the alliance' WHERE slug = 'card-carrier';
