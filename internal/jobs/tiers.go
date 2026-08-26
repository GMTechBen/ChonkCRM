package jobs

import (
	"context"
	"log/slog"

	"github.com/riverqueue/river"

	"gitlab.com/gmtech1/opencrm/internal/domain/tiers"
)

// TierReconcileArgs triggers a reconcile of every active tier ladder.
type TierReconcileArgs struct{}

func (TierReconcileArgs) Kind() string { return "tier.reconcile" }

// TierReconcileWorker promotes/demotes memberships to match each active ladder.
type TierReconcileWorker struct {
	river.WorkerDefaults[TierReconcileArgs]
	Tiers *tiers.Service
	Log   *slog.Logger
}

func (w *TierReconcileWorker) Work(ctx context.Context, _ *river.Job[TierReconcileArgs]) error {
	n, err := w.Tiers.ReconcileAllActive(ctx)
	if err != nil {
		return err
	}
	if n > 0 {
		w.Log.Info("tier reconcile pass", "changed", n)
	}
	return nil
}
