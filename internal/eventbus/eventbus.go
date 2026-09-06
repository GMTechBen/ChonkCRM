// Package eventbus is the central domain-event publisher. Publishing an event
// fans out to (a) subscribed webhooks (queued for signed delivery) and (b) the
// automation-rules engine — both via River jobs, so publishing is fast and the
// request path never blocks on delivery.
package eventbus

import (
	"context"
	"encoding/json"
	"log/slog"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/riverqueue/river"

	"gitlab.com/gmtech1/opencrm/internal/jobs"
)

// Bus publishes domain events.
type Bus struct {
	db    *pgxpool.Pool
	river *river.Client[pgx.Tx]
	log   *slog.Logger
}

// New builds the bus with an insert-capable River client.
func New(db *pgxpool.Pool, riverClient *river.Client[pgx.Tx], log *slog.Logger) *Bus {
	return &Bus{db: db, river: riverClient, log: log}
}

// Publish emits an event. Best-effort: failures are logged, never returned to the
// caller (a webhook problem must not fail a donation).
func (b *Bus) Publish(ctx context.Context, event string, payload map[string]any) {
	if b == nil || b.river == nil {
		return
	}
	pj, err := json.Marshal(payload)
	if err != nil {
		b.log.Warn("eventbus marshal", "event", event, "err", err)
		return
	}

	// Fan out to subscribed webhooks.
	rows, err := b.db.Query(ctx,
		`SELECT id::text FROM webhooks WHERE is_active AND ($1 = ANY(events) OR '*' = ANY(events))`, event)
	if err != nil {
		b.log.Warn("eventbus webhook query", "err", err)
	} else {
		var ids []string
		for rows.Next() {
			var id string
			if err := rows.Scan(&id); err == nil {
				ids = append(ids, id)
			}
		}
		rows.Close()
		for _, whID := range ids {
			var delID string
			if err := b.db.QueryRow(ctx,
				`INSERT INTO webhook_deliveries (webhook_id, event, payload) VALUES ($1,$2,$3) RETURNING id::text`,
				whID, event, pj).Scan(&delID); err != nil {
				b.log.Warn("eventbus delivery insert", "err", err)
				continue
			}
			if _, err := b.river.Insert(ctx, jobs.WebhookDeliverArgs{DeliveryID: delID},
				&river.InsertOpts{MaxAttempts: 5}); err != nil {
				b.log.Warn("eventbus enqueue webhook", "err", err)
			}
		}
	}

	// Trigger automation rules.
	if _, err := b.river.Insert(ctx, jobs.AutomationArgs{Event: event, Payload: payload}, nil); err != nil {
		b.log.Warn("eventbus enqueue automation", "err", err)
	}
	// Enroll into event-triggered journeys.
	if _, err := b.river.Insert(ctx, jobs.JourneyEnrollArgs{Event: event, Payload: payload}, nil); err != nil {
		b.log.Warn("eventbus enqueue journey", "err", err)
	}
	// Re-evaluate gamification badges for the affected member (real-time awarding).
	if cid, ok := payload["contact_id"].(string); ok && cid != "" {
		if _, err := b.river.Insert(ctx, jobs.BadgeEvaluateArgs{ContactID: cid}, nil); err != nil {
			b.log.Warn("eventbus enqueue badge-eval", "err", err)
		}
	}
}
