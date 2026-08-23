// Command worker runs background jobs via River (Postgres-backed queue). It runs
// as a separate always-on process (a Fly worker / second Cloud Run service in
// prod) but shares the same database as the API — no external broker.
//
// Phase 0 registers a single demo job to prove the pipeline end-to-end;
// real jobs (recurring billing, imports, webhook delivery, email/SMS/Slack
// sends, journeys) land with their modules.
package main

import (
	"context"
	"fmt"
	"log/slog"
	"os"
	"os/signal"
	"syscall"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/riverqueue/river"
	"github.com/riverqueue/river/riverdriver/riverpgxv5"
	"github.com/riverqueue/river/rivermigrate"

	"gitlab.com/gmtech1/opencrm/internal/config"
	"gitlab.com/gmtech1/opencrm/internal/observability"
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

	pool, err := pgxpool.New(ctx, cfg.DatabaseURL)
	if err != nil {
		return err
	}
	defer pool.Close()

	// Ensure River's own tables exist (idempotent).
	migrator, err := rivermigrate.New(riverpgxv5.New(pool), nil)
	if err != nil {
		return err
	}
	if _, err := migrator.Migrate(ctx, rivermigrate.DirectionUp, nil); err != nil {
		return err
	}

	workers := river.NewWorkers()
	river.AddWorker(workers, &HeartbeatWorker{log: log})

	client, err := river.NewClient(riverpgxv5.New(pool), &river.Config{
		Queues: map[string]river.QueueConfig{
			river.QueueDefault: {MaxWorkers: 10},
		},
		Workers: workers,
	})
	if err != nil {
		return err
	}

	log.Info("worker starting")
	if err := client.Start(ctx); err != nil {
		return err
	}

	<-ctx.Done()
	log.Info("worker stopping")
	stopCtx, cancel := context.WithTimeout(context.Background(), cfg.ShutdownGrace)
	defer cancel()
	return client.Stop(stopCtx)
}
