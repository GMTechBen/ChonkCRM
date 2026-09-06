package jobs

import (
	"context"
	"log/slog"

	"github.com/riverqueue/river"

	"gitlab.com/gmtech1/opencrm/internal/domain/community"
)

// BadgeEvaluateArgs requests badge (re)evaluation. A ContactID awards that one
// member's newly-earned criteria badges (enqueued by the event bus in real time);
// an empty ContactID recomputes everyone (the nightly sweep).
type BadgeEvaluateArgs struct {
	ContactID string `json:"contact_id,omitempty"`
}

func (BadgeEvaluateArgs) Kind() string { return "badge.evaluate" }

// BadgeEvaluateWorker awards criteria badges via the community service.
type BadgeEvaluateWorker struct {
	river.WorkerDefaults[BadgeEvaluateArgs]
	Community *community.Service
	Log       *slog.Logger
}

func (w *BadgeEvaluateWorker) Work(ctx context.Context, job *river.Job[BadgeEvaluateArgs]) error {
	if job.Args.ContactID != "" {
		n, err := w.Community.Evaluate(ctx, job.Args.ContactID)
		if err != nil {
			return err
		}
		if n > 0 && w.Log != nil {
			w.Log.Info("badges awarded", "contact_id", job.Args.ContactID, "count", n)
		}
		return nil
	}
	n, err := w.Community.RecomputeAll(ctx)
	if err != nil {
		return err
	}
	if w.Log != nil {
		w.Log.Info("badge sweep complete", "awarded", n)
	}
	return nil
}
