//go:build integration

package jobs

import (
	"context"
	"log/slog"
	"testing"

	"gitlab.com/gmtech1/opencrm/internal/domain/cases"
	"gitlab.com/gmtech1/opencrm/internal/domain/crmcore"
	"gitlab.com/gmtech1/opencrm/internal/domain/lists"
	"gitlab.com/gmtech1/opencrm/internal/domain/tasks"
	"gitlab.com/gmtech1/opencrm/internal/testutil"
)

// TestActionRunnerActionTypes exercises several action types end-to-end so a
// regression in any single action is caught: create_task, create_case,
// add_to_list, set_custom_field, set_lifecycle, log_note.
func TestActionRunnerActionTypes(t *testing.T) {
	pool := testutil.Pool(t)
	ctx := context.Background()
	cid := testutil.NewContact(t, pool, "Act"+testutil.Rand())

	// A static list for the add_to_list action.
	var listID string
	if err := pool.QueryRow(ctx, `INSERT INTO lists (name, kind) VALUES ($1,'static') RETURNING id::text`, "IT list "+testutil.Rand()).Scan(&listID); err != nil {
		t.Fatalf("insert list: %v", err)
	}
	t.Cleanup(func() { _, _ = pool.Exec(ctx, `DELETE FROM lists WHERE id=$1`, listID) })

	runner := &ActionRunner{
		DB:    pool,
		Core:  crmcore.New(pool),
		Lists: lists.New(pool),
		Tasks: tasks.New(pool),
		Cases: cases.New(pool),
		Log:   slog.Default(),
	}

	runner.Run(ctx, []action{
		{Type: "create_task", Title: "IT follow up", Priority: "high"},
		{Type: "create_case", Subject: "IT case", Priority: "normal"},
		{Type: "add_to_list", ListID: listID},
		{Type: "set_custom_field", FieldKey: "it_flag", FieldValue: "yes"},
		{Type: "set_lifecycle", Lifecycle: "donor"},
		{Type: "log_note", Body: "automation note"},
	}, map[string]any{"contact_id": cid})

	assertCount := func(label, sql string, args ...any) {
		var n int
		if err := pool.QueryRow(ctx, sql, args...).Scan(&n); err != nil {
			t.Fatalf("%s query: %v", label, err)
		}
		if n < 1 {
			t.Errorf("%s: expected at least 1 row, got %d", label, n)
		}
	}
	assertCount("create_task", `SELECT count(*) FROM tasks WHERE contact_id=$1 AND title='IT follow up'`, cid)
	assertCount("create_case", `SELECT count(*) FROM cases WHERE contact_id=$1 AND subject='IT case'`, cid)
	assertCount("add_to_list", `SELECT count(*) FROM list_members WHERE list_id=$1 AND contact_id=$2`, listID, cid)
	assertCount("log_note", `SELECT count(*) FROM notes WHERE entity_id=$1 AND body='automation note'`, cid)

	var lifecycle, flag string
	_ = pool.QueryRow(ctx, `SELECT COALESCE(lifecycle_stage,''), COALESCE(custom->>'it_flag','') FROM contacts WHERE id=$1`, cid).Scan(&lifecycle, &flag)
	if lifecycle != "donor" {
		t.Errorf("set_lifecycle: %q, want donor", lifecycle)
	}
	if flag != "yes" {
		t.Errorf("set_custom_field: it_flag=%q, want yes", flag)
	}

	// Contact cleanup cascades tasks/cases/notes/list_members via FK.
}
