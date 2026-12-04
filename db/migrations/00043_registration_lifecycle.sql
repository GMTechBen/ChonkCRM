-- +goose Up
-- Lifecycle email tracking on registrations: dedup columns so reminder and
-- confirmation emails are sent at most once per registration. reminder_sent_at
-- is set by the daily reminder sweep; confirmation_sent_at by the confirmation
-- worker (best-effort dedup if a job is re-enqueued).
ALTER TABLE registrations ADD COLUMN IF NOT EXISTS confirmation_sent_at timestamptz;
ALTER TABLE registrations ADD COLUMN IF NOT EXISTS reminder_sent_at timestamptz;

-- Partial index to make the daily reminder sweep cheap: it scans for live
-- 'registered' rows that still need a reminder.
CREATE INDEX IF NOT EXISTS registrations_reminder_due_idx
    ON registrations (event_id)
    WHERE status = 'registered' AND reminder_sent_at IS NULL;

-- +goose Down
DROP INDEX IF EXISTS registrations_reminder_due_idx;
ALTER TABLE registrations DROP COLUMN IF EXISTS reminder_sent_at;
ALTER TABLE registrations DROP COLUMN IF EXISTS confirmation_sent_at;
