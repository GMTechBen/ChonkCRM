//go:build integration

package jobs

import (
	"context"
	"log/slog"
	"testing"

	"github.com/riverqueue/river"

	"gitlab.com/gmtech1/opencrm/internal/domain/crmcore"
	"gitlab.com/gmtech1/opencrm/internal/testutil"
)

// TestAutomationTriggerToAction proves the trigger→action pipeline end-to-end
// against a real database: an event whose payload satisfies a rule's condition
// runs that rule's action (here add_tag), and the side effect actually lands in
// the DB. A non-matching payload runs nothing. rule_runs records both outcomes.
func TestAutomationTriggerToAction(t *testing.T) {
	pool := testutil.Pool(t)
	ctx := context.Background()

	cid := testutil.NewContact(t, pool, "Auto"+testutil.Rand())

	// A tag the action will attach.
	var tagID string
	testutil.Exec(t, pool, `INSERT INTO tags (name, label, used_for) VALUES ($1,$1,'contact')`, "itest-"+testutil.Rand())
	if err := pool.QueryRow(ctx, `SELECT id::text FROM tags WHERE name LIKE 'itest-%' ORDER BY created_at DESC LIMIT 1`).Scan(&tagID); err != nil {
		t.Fatalf("tag id: %v", err)
	}
	t.Cleanup(func() { _, _ = pool.Exec(ctx, `DELETE FROM tags WHERE id=$1`, tagID) })

	// A rule: on event "itest.happened", if payload.kind == "vip", add the tag.
	event := "itest.happened." + testutil.Rand()
	var ruleID string
	err := pool.QueryRow(ctx, `INSERT INTO automation_rules (name, trigger, conditions, actions, is_active)
		VALUES ('itest rule', $1,
			'[{"field":"kind","op":"eq","value":"vip"}]'::jsonb,
			$2::jsonb, true) RETURNING id::text`,
		event, `[{"type":"add_tag","tag_id":"`+tagID+`"}]`).Scan(&ruleID)
	if err != nil {
		t.Fatalf("insert rule: %v", err)
	}
	t.Cleanup(func() { _, _ = pool.Exec(ctx, `DELETE FROM automation_rules WHERE id=$1`, ruleID) })

	runner := &ActionRunner{DB: pool, Core: crmcore.New(pool), Log: slog.Default()}
	worker := &AutomationWorker{DB: pool, Runner: runner, Log: slog.Default()}

	hasTag := func() bool {
		var n int
		_ = pool.QueryRow(ctx, `SELECT count(*) FROM taggables WHERE tag_id=$1 AND entity_type='contact' AND entity_id=$2`, tagID, cid).Scan(&n)
		return n > 0
	}
	ruleRun := func() (bool, bool) { // (exists, matched)
		var matched bool
		err := pool.QueryRow(ctx, `SELECT matched FROM rule_runs WHERE rule_id=$1 ORDER BY id DESC LIMIT 1`, ruleID).Scan(&matched)
		return err == nil, matched
	}

	// 1) Non-matching payload → no action, rule_runs matched=false.
	if err := worker.Work(ctx, &river.Job[AutomationArgs]{Args: AutomationArgs{
		Event: event, Payload: map[string]any{"contact_id": cid, "kind": "regular"}}}); err != nil {
		t.Fatalf("Work (non-match): %v", err)
	}
	if hasTag() {
		t.Fatal("tag attached on a non-matching event (condition gate failed)")
	}
	if ex, m := ruleRun(); !ex || m {
		t.Fatalf("rule_runs for non-match: exists=%v matched=%v (want true/false)", ex, m)
	}

	// 2) Matching payload → action runs, tag attached, rule_runs matched=true.
	if err := worker.Work(ctx, &river.Job[AutomationArgs]{Args: AutomationArgs{
		Event: event, Payload: map[string]any{"contact_id": cid, "kind": "vip"}}}); err != nil {
		t.Fatalf("Work (match): %v", err)
	}
	if !hasTag() {
		t.Fatal("trigger matched but action did NOT attach the tag (pipeline broken)")
	}
	if ex, m := ruleRun(); !ex || !m {
		t.Fatalf("rule_runs for match: exists=%v matched=%v (want true/true)", ex, m)
	}
}

// TestAutomationSetLifecycleAction covers a second action type (DB-mutating) so a
// regression in one action doesn't hide behind add_tag.
func TestAutomationSetLifecycleAction(t *testing.T) {
	pool := testutil.Pool(t)
	ctx := context.Background()
	cid := testutil.NewContact(t, pool, "Life"+testutil.Rand())

	event := "itest.lifecycle." + testutil.Rand()
	var ruleID string
	if err := pool.QueryRow(ctx, `INSERT INTO automation_rules (name, trigger, conditions, actions, is_active)
		VALUES ('itest lifecycle', $1, '[]'::jsonb,
			'[{"type":"set_lifecycle","lifecycle":"donor"}]'::jsonb, true) RETURNING id::text`, event).Scan(&ruleID); err != nil {
		t.Fatalf("insert rule: %v", err)
	}
	t.Cleanup(func() { _, _ = pool.Exec(ctx, `DELETE FROM automation_rules WHERE id=$1`, ruleID) })

	runner := &ActionRunner{DB: pool, Core: crmcore.New(pool), Log: slog.Default()}
	worker := &AutomationWorker{DB: pool, Runner: runner, Log: slog.Default()}
	if err := worker.Work(ctx, &river.Job[AutomationArgs]{Args: AutomationArgs{
		Event: event, Payload: map[string]any{"contact_id": cid}}}); err != nil {
		t.Fatalf("Work: %v", err)
	}
	var stage string
	_ = pool.QueryRow(ctx, `SELECT COALESCE(lifecycle_stage,'') FROM contacts WHERE id=$1`, cid).Scan(&stage)
	if stage != "donor" {
		t.Fatalf("set_lifecycle action did not apply: lifecycle=%q, want donor", stage)
	}
}
