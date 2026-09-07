//go:build integration

package eventbus

import (
	"context"
	"log/slog"
	"testing"

	"github.com/riverqueue/river"
	"github.com/riverqueue/river/riverdriver/riverpgxv5"

	"gitlab.com/gmtech1/opencrm/internal/testutil"
)

// TestPublishFansOutToWebhooks proves the publish→subscriber wiring: publishing an
// event creates a webhook_deliveries row for every active webhook subscribed to
// that event (or '*'), and skips inactive / non-matching subscribers. This is the
// "does the trigger reach the other end" check for the webhook path.
func TestPublishFansOutToWebhooks(t *testing.T) {
	pool := testutil.Pool(t)
	ctx := context.Background()

	// Insert-only River client (no workers) — Publish enqueues jobs but nothing
	// processes them, which is all we need to exercise the fan-out.
	rc, err := river.NewClient(riverpgxv5.New(pool), &river.Config{})
	if err != nil {
		t.Fatalf("river client: %v", err)
	}
	bus := New(pool, rc, slog.Default())

	event := "itest.published." + testutil.Rand()
	mkHook := func(events []string, active bool) string {
		var id string
		if e := pool.QueryRow(ctx,
			`INSERT INTO webhooks (url, secret, events, is_active) VALUES ('https://example.test/hook','itest-secret',$1,$2) RETURNING id::text`,
			events, active).Scan(&id); e != nil {
			t.Fatalf("insert webhook: %v", e)
		}
		t.Cleanup(func() { _, _ = pool.Exec(ctx, `DELETE FROM webhooks WHERE id=$1`, id) })
		return id
	}
	matchID := mkHook([]string{event}, true)          // should receive
	wildID := mkHook([]string{"*"}, true)             // should receive (subscribes to all)
	inactiveID := mkHook([]string{event}, false)      // inactive → should NOT
	otherID := mkHook([]string{"itest.other"}, true)  // different event → should NOT

	bus.Publish(ctx, event, map[string]any{"contact_id": "00000000-0000-0000-0000-000000000000"})

	delivered := func(whID string) int {
		var n int
		_ = pool.QueryRow(ctx, `SELECT count(*) FROM webhook_deliveries WHERE webhook_id=$1 AND event=$2`, whID, event).Scan(&n)
		return n
	}
	if delivered(matchID) != 1 {
		t.Errorf("exact-match webhook: got %d deliveries, want 1", delivered(matchID))
	}
	if delivered(wildID) != 1 {
		t.Errorf("wildcard webhook: got %d deliveries, want 1", delivered(wildID))
	}
	if delivered(inactiveID) != 0 {
		t.Errorf("inactive webhook received a delivery (should be skipped)")
	}
	if delivered(otherID) != 0 {
		t.Errorf("non-matching webhook received a delivery (event filter broken)")
	}
}
