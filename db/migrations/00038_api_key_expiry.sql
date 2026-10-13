-- +goose Up
-- Optional expiry for API keys. NULL = never expires (preserves existing keys).
-- Verify() rejects keys past their expires_at so stolen long-lived credentials
-- have a bounded window when an expiry is set.
ALTER TABLE api_keys ADD COLUMN expires_at timestamptz;

-- +goose Down
ALTER TABLE api_keys DROP COLUMN expires_at;
