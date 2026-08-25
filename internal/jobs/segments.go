package jobs

import (
	"context"
	"encoding/json"
	"log/slog"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/riverqueue/river"

	"gitlab.com/gmtech1/opencrm/internal/domain/lists"
)

// SegmentAutomationArgs triggers a pass over segment-triggered automation rules.
type SegmentAutomationArgs struct{}

func (SegmentAutomationArgs) Kind() string { return "segment.automation" }

// SegmentAutomationWorker evaluates every active segment rule and runs actions for
// contacts who have newly entered the segment since the last pass.
type SegmentAutomationWorker struct {
	river.WorkerDefaults[SegmentAutomationArgs]
	DB     *pgxpool.Pool
	Lists  *lists.Service
	Runner *ActionRunner
	Log    *slog.Logger
}

func (w *SegmentAutomationWorker) Work(ctx context.Context, _ *river.Job[SegmentAutomationArgs]) error {
	rows, err := w.DB.Query(ctx, `SELECT id::text FROM automation_rules WHERE is_active AND segment_id IS NOT NULL`)
	if err != nil {
		return err
	}
	var ids []string
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err == nil {
			ids = append(ids, id)
		}
	}
	rows.Close()
	total := 0
	for _, id := range ids {
		n, err := EvaluateSegmentRule(ctx, w.DB, w.Lists, w.Runner, id)
		if err != nil {
			w.Log.Warn("segment rule eval failed", "rule", id, "err", err)
			continue
		}
		total += n
	}
	if total > 0 {
		w.Log.Info("segment automation pass", "actioned", total)
	}
	return nil
}

// EvaluateSegmentRule evaluates a single segment-triggered rule: it finds contacts
// currently in the segment that are not yet in automation_segment_state (new
// entrants), records them, and runs the rule's actions. Returns the number of
// contacts actioned. Shared by the periodic worker and the "run now" endpoint.
func EvaluateSegmentRule(ctx context.Context, db *pgxpool.Pool, lst *lists.Service, runner *ActionRunner, ruleID string) (int, error) {
	var segID string
	var actJSON []byte
	if err := db.QueryRow(ctx, `SELECT segment_id::text, actions FROM automation_rules
		WHERE id=$1 AND is_active AND segment_id IS NOT NULL`, ruleID).Scan(&segID, &actJSON); err != nil {
		return 0, err
	}
	var acts []action
	_ = json.Unmarshal(actJSON, &acts)

	members, err := lst.MemberIDsBySegment(ctx, segID)
	if err != nil {
		return 0, err
	}
	seen := map[string]bool{}
	srows, err := db.Query(ctx, `SELECT contact_id::text FROM automation_segment_state WHERE rule_id=$1`, ruleID)
	if err == nil {
		for srows.Next() {
			var id string
			if srows.Scan(&id) == nil {
				seen[id] = true
			}
		}
		srows.Close()
	}
	actioned := 0
	for _, cid := range members {
		if seen[cid] {
			continue
		}
		_, _ = db.Exec(ctx, `INSERT INTO automation_segment_state (rule_id, contact_id) VALUES ($1,$2) ON CONFLICT DO NOTHING`, ruleID, cid)
		runner.Run(ctx, acts, map[string]any{"contact_id": cid})
		_, _ = db.Exec(ctx, `INSERT INTO rule_runs (rule_id, event, matched, detail) VALUES ($1,'segment.entered',true,$2)`, ruleID, cid)
		actioned++
	}
	return actioned, nil
}

// SeedSegmentState records the segment's current members WITHOUT running actions,
// so that only future entrants trigger. Used when a rule is created/enabled with
// backfill disabled.
func SeedSegmentState(ctx context.Context, db *pgxpool.Pool, lst *lists.Service, ruleID, segmentID string) error {
	members, err := lst.MemberIDsBySegment(ctx, segmentID)
	if err != nil {
		return err
	}
	for _, cid := range members {
		if _, err := db.Exec(ctx, `INSERT INTO automation_segment_state (rule_id, contact_id) VALUES ($1,$2) ON CONFLICT DO NOTHING`, ruleID, cid); err != nil {
			return err
		}
	}
	return nil
}
