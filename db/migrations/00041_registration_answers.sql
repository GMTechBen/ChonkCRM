-- +goose Up
-- Custom registration-form answers (keyed by field id), e.g. camp forms + waivers.
-- Mirrors survey_responses.answers.
ALTER TABLE registrations ADD COLUMN answers jsonb NOT NULL DEFAULT '{}'::jsonb;

-- +goose Down
ALTER TABLE registrations DROP COLUMN answers;
