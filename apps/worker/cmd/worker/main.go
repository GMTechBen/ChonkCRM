// Command worker runs background jobs via River (Postgres-backed queue). It runs
// as a separate always-on process (a Fly worker / second Cloud Run service in
// prod) sharing the same database as the API — no external broker.
package main

import (
	"context"
	"fmt"
	"log/slog"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/riverqueue/river"
	"github.com/riverqueue/river/riverdriver/riverpgxv5"
	"github.com/riverqueue/river/rivermigrate"

	"gitlab.com/gmtech1/chonk/internal/config"
	"gitlab.com/gmtech1/chonk/internal/domain/fundraising"
	"gitlab.com/gmtech1/chonk/internal/domain/membership"
	"gitlab.com/gmtech1/chonk/internal/eventbus"
	"gitlab.com/gmtech1/chonk/internal/jobs"
	"gitlab.com/gmtech1/chonk/internal/observability"
	"gitlab.com/gmtech1/chonk/internal/platform"
)

// HeartbeatArgs is a trivial demo job.
type HeartbeatArgs struct {
	Note string `json:"note"`
}

func (HeartbeatArgs) Kind() string { return "heartbeat" }

// HeartbeatWorker handles HeartbeatArgs.
type HeartbeatWorker struct {
	river.WorkerDefaults[HeartbeatArgs]
	log *slog.Logger
}

func (w *HeartbeatWorker) Work(_ context.Context, job *river.Job[HeartbeatArgs]) error {
	w.log.Info("heartbeat job", "note", job.Args.Note)
	return nil
}

// RecurringBillingArgs triggers a pass over due recurring plans.
type RecurringBillingArgs struct{}

func (RecurringBillingArgs) Kind() string { return "recurring_billing" }

// RecurringBillingWorker charges all recurring plans whose next_run_at has passed.
type RecurringBillingWorker struct {
	river.WorkerDefaults[RecurringBillingArgs]
	fr  *fundraising.Service
	log *slog.Logger
}

func (w *RecurringBillingWorker) Work(ctx context.Context, _ *river.Job[RecurringBillingArgs]) error {
	n, err := w.fr.ChargeDueRecurring(ctx, time.Now(), 500)
	if err != nil {
		return err
	}
	w.log.Info("recurring billing pass", "processed", n)
	return nil
}

// MembershipReminderArgs triggers a pass over soon-to-expire memberships.
type MembershipReminderArgs struct{}

func (MembershipReminderArgs) Kind() string { return "membership_reminder" }

// MembershipReminderWorker logs reminders for memberships expiring within 30 days.
type MembershipReminderWorker struct {
	river.WorkerDefaults[MembershipReminderArgs]
	ms  *membership.Service
	log *slog.Logger
}

func (w *MembershipReminderWorker) Work(ctx context.Context, _ *river.Job[MembershipReminderArgs]) error {
	n, err := w.ms.RemindExpiring(ctx, 30)
	if err != nil {
		return err
	}
	w.log.Info("membership reminder pass", "reminded", n)
	return nil
}

// MembershipLapsedArgs detects newly-lapsed memberships and emits events.
type MembershipLapsedArgs struct{}

func (MembershipLapsedArgs) Kind() string { return "membership_lapsed" }

// MembershipLapsedWorker publishes membership.lapsed once per membership when it
// passes its grace period, so automations/journeys can react (win-back flows).
type MembershipLapsedWorker struct {
	river.WorkerDefaults[MembershipLapsedArgs]
	pool *pgxpool.Pool
	bus  *eventbus.Bus
	log  *slog.Logger
}

func (w *MembershipLapsedWorker) Work(ctx context.Context, _ *river.Job[MembershipLapsedArgs]) error {
	rows, err := w.pool.Query(ctx, `SELECT m.id::text, m.contact_id::text, mt.name
		FROM memberships m JOIN membership_types mt ON mt.id=m.type_id
		WHERE m.end_date IS NOT NULL
		  AND (m.end_date + (mt.grace_days || ' days')::interval) < current_date
		  AND m.lapsed_emitted_at IS NULL
		  AND COALESCE(m.status_override,'') NOT IN ('cancelled','superseded')
		LIMIT 500`)
	if err != nil {
		return err
	}
	type row struct{ id, contact, typ string }
	var due []row
	for rows.Next() {
		var r row
		if rows.Scan(&r.id, &r.contact, &r.typ) == nil {
			due = append(due, r)
		}
	}
	rows.Close()
	for _, r := range due {
		w.bus.Publish(ctx, "membership.lapsed", map[string]any{"contact_id": r.contact, "membership_id": r.id, "type": r.typ})
		_, _ = w.pool.Exec(ctx, `UPDATE memberships SET lapsed_emitted_at=now() WHERE id=$1`, r.id)
	}
	if len(due) > 0 {
		w.log.Info("membership lapsed pass", "emitted", len(due))
	}
	return nil
}

func main() {
	if err := run(); err != nil {
		fmt.Fprintln(os.Stderr, "fatal:", err)
		os.Exit(1)
	}
}

func run() error {
	cfg, err := config.Load()
	if err != nil {
		return err
	}
	log := observability.NewLogger(cfg.LogLevel)

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	providers, err := platform.Build(ctx, cfg, log)
	if err != nil {
		return err
	}
	defer providers.Close()
	pool := providers.DB

	// Ensure River's own tables exist (idempotent).
	migrator, err := rivermigrate.New(riverpgxv5.New(pool), nil)
	if err != nil {
		return err
	}
	if _, err := migrator.Migrate(ctx, rivermigrate.DirectionUp, nil); err != nil {
		return err
	}

	// Shared action runner for both event- and segment-triggered automations.
	runner := &jobs.ActionRunner{
		DB: pool, Core: providers.Core, Lists: providers.Lists,
		Comms: providers.Comms, Membership: providers.Membership,
		Tasks: providers.Tasks, Cases: providers.Cases, Pipeline: providers.Pipeline, Log: log,
	}

	workers := river.NewWorkers()
	river.AddWorker(workers, &HeartbeatWorker{log: log})
	river.AddWorker(workers, &RecurringBillingWorker{fr: providers.Fundraising, log: log})
	river.AddWorker(workers, &MembershipReminderWorker{ms: providers.Membership, log: log})
	river.AddWorker(workers, &jobs.WebhookDeliverWorker{DB: pool, Log: log})
	river.AddWorker(workers, &jobs.AutomationWorker{DB: pool, Runner: runner, Log: log})
	river.AddWorker(workers, &jobs.SegmentAutomationWorker{DB: pool, Lists: providers.Lists, Runner: runner, Log: log})
	river.AddWorker(workers, &jobs.JourneyEnrollWorker{Comms: providers.Comms})
	river.AddWorker(workers, &jobs.JourneyTickWorker{Comms: providers.Comms, Log: log})
	river.AddWorker(workers, &jobs.TierReconcileWorker{Tiers: providers.Tiers, Log: log})
	river.AddWorker(workers, &MembershipLapsedWorker{pool: pool, bus: providers.Bus, log: log})
	river.AddWorker(workers, &jobs.BadgeEvaluateWorker{Community: providers.Community, Log: log})
	// Event lifecycle emails (confirmation / waitlist-promotion / reminder sweep).
	river.AddWorker(workers, &jobs.EventConfirmationWorker{DB: pool, Mail: providers.Mail, PortalBase: cfg.PortalBaseURL, Log: log})
	river.AddWorker(workers, &jobs.EventWaitlistPromotedWorker{DB: pool, Mail: providers.Mail, PortalBase: cfg.PortalBaseURL, Log: log})
	river.AddWorker(workers, &jobs.EventReminderWorker{DB: pool, Mail: providers.Mail, PortalBase: cfg.PortalBaseURL, Log: log})

	client, err := river.NewClient(riverpgxv5.New(pool), &river.Config{
		Queues:  map[string]river.QueueConfig{river.QueueDefault: {MaxWorkers: 10}},
		Workers: workers,
		PeriodicJobs: []*river.PeriodicJob{
			river.NewPeriodicJob(
				river.PeriodicInterval(1*time.Hour),
				func() (river.JobArgs, *river.InsertOpts) { return RecurringBillingArgs{}, nil },
				&river.PeriodicJobOpts{RunOnStart: false},
			),
			river.NewPeriodicJob(
				river.PeriodicInterval(24*time.Hour),
				func() (river.JobArgs, *river.InsertOpts) { return MembershipReminderArgs{}, nil },
				&river.PeriodicJobOpts{RunOnStart: false},
			),
			river.NewPeriodicJob(
				river.PeriodicInterval(1*time.Minute),
				func() (river.JobArgs, *river.InsertOpts) { return jobs.JourneyTickArgs{}, nil },
				&river.PeriodicJobOpts{RunOnStart: false},
			),
			river.NewPeriodicJob(
				river.PeriodicInterval(15*time.Minute),
				func() (river.JobArgs, *river.InsertOpts) { return jobs.SegmentAutomationArgs{}, nil },
				&river.PeriodicJobOpts{RunOnStart: true},
			),
			river.NewPeriodicJob(
				river.PeriodicInterval(24*time.Hour),
				func() (river.JobArgs, *river.InsertOpts) { return jobs.TierReconcileArgs{}, nil },
				&river.PeriodicJobOpts{RunOnStart: false},
			),
			river.NewPeriodicJob(
				river.PeriodicInterval(6*time.Hour),
				func() (river.JobArgs, *river.InsertOpts) { return MembershipLapsedArgs{}, nil },
				&river.PeriodicJobOpts{RunOnStart: false},
			),
			river.NewPeriodicJob(
				river.PeriodicInterval(24*time.Hour),
				func() (river.JobArgs, *river.InsertOpts) { return jobs.BadgeEvaluateArgs{}, nil },
				&river.PeriodicJobOpts{RunOnStart: false},
			),
			// Daily sweep: remind registered attendees of events starting within ~72h.
			river.NewPeriodicJob(
				river.PeriodicInterval(24*time.Hour),
				func() (river.JobArgs, *river.InsertOpts) { return jobs.EventReminderArgs{}, nil },
				&river.PeriodicJobOpts{RunOnStart: false},
			),
		},
	})
	if err != nil {
		return err
	}

	log.Info("worker starting", "pay_adapter", providers.Pay.Name())
	if err := client.Start(ctx); err != nil {
		return err
	}
	<-ctx.Done()
	log.Info("worker stopping")
	stopCtx, cancel := context.WithTimeout(context.Background(), cfg.ShutdownGrace)
	defer cancel()
	return client.Stop(stopCtx)
}
