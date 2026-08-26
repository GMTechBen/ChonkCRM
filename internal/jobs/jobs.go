// Package jobs defines River background job args + workers shared by the API
// (which enqueues) and the worker process (which runs them): webhook delivery
// and automation-rule evaluation.
package jobs

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"log/slog"
	"net/http"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/riverqueue/river"

	"gitlab.com/gmtech1/opencrm/internal/domain/cases"
	"gitlab.com/gmtech1/opencrm/internal/domain/comms"
	"gitlab.com/gmtech1/opencrm/internal/domain/crmcore"
	"gitlab.com/gmtech1/opencrm/internal/domain/lists"
	"gitlab.com/gmtech1/opencrm/internal/domain/membership"
	"gitlab.com/gmtech1/opencrm/internal/domain/pipeline"
	"gitlab.com/gmtech1/opencrm/internal/domain/tasks"
)

// ---------- Webhook delivery ----------

// WebhookDeliverArgs delivers one queued webhook_deliveries row.
type WebhookDeliverArgs struct {
	DeliveryID string `json:"delivery_id"`
}

func (WebhookDeliverArgs) Kind() string { return "webhook.deliver" }

// WebhookDeliverWorker POSTs the payload with an HMAC signature and records the outcome.
type WebhookDeliverWorker struct {
	river.WorkerDefaults[WebhookDeliverArgs]
	DB  *pgxpool.Pool
	Log *slog.Logger
}

var httpClient = &http.Client{Timeout: 15 * time.Second}

func (w *WebhookDeliverWorker) Work(ctx context.Context, job *river.Job[WebhookDeliverArgs]) error {
	var url, secret, event string
	var payload []byte
	err := w.DB.QueryRow(ctx, `SELECT wh.url, wh.secret, d.event, d.payload
		FROM webhook_deliveries d JOIN webhooks wh ON wh.id=d.webhook_id
		WHERE d.id=$1`, job.Args.DeliveryID).Scan(&url, &secret, &event, &payload)
	if err != nil {
		return err
	}
	sig := hmacHex(secret, payload)
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, url, bytes.NewReader(payload))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-OpenCRM-Event", event)
	req.Header.Set("X-OpenCRM-Signature", "sha256="+sig)

	resp, err := httpClient.Do(req)
	if err != nil {
		w.record(ctx, job.Args.DeliveryID, "failed", 0, err.Error())
		return err // River retries
	}
	defer resp.Body.Close()
	if resp.StatusCode >= 200 && resp.StatusCode < 300 {
		w.record(ctx, job.Args.DeliveryID, "delivered", resp.StatusCode, "")
		return nil
	}
	w.record(ctx, job.Args.DeliveryID, "failed", resp.StatusCode, fmt.Sprintf("HTTP %d", resp.StatusCode))
	return fmt.Errorf("webhook non-2xx: %d", resp.StatusCode)
}

func (w *WebhookDeliverWorker) record(ctx context.Context, id, status string, code int, errStr string) {
	var codePtr any
	if code > 0 {
		codePtr = code
	}
	var deliveredAt any
	if status == "delivered" {
		deliveredAt = time.Now()
	}
	_, _ = w.DB.Exec(ctx, `UPDATE webhook_deliveries
		SET status=$1, attempts=attempts+1, response_code=$2, last_error=NULLIF($3,''), delivered_at=$4
		WHERE id=$5`, status, codePtr, errStr, deliveredAt, id)
}

func hmacHex(secret string, body []byte) string {
	m := hmac.New(sha256.New, []byte(secret))
	m.Write(body)
	return hex.EncodeToString(m.Sum(nil))
}

// ---------- Automation rules ----------

// AutomationArgs evaluates active rules for an event.
type AutomationArgs struct {
	Event   string         `json:"event"`
	Payload map[string]any `json:"payload"`
}

func (AutomationArgs) Kind() string { return "automation.run" }

// AutomationWorker matches rules to the event and runs their actions.
type AutomationWorker struct {
	river.WorkerDefaults[AutomationArgs]
	DB     *pgxpool.Pool
	Runner *ActionRunner
	Log    *slog.Logger
}

type ruleRow struct {
	id         string
	conditions []condition
	actions    []action
}
type condition struct {
	Field string `json:"field"`
	Op    string `json:"op"`
	Value any    `json:"value"`
}
type action struct {
	Type         string `json:"type"`
	TagID        string `json:"tag_id,omitempty"`
	ListID       string `json:"list_id,omitempty"`
	JourneyID    string `json:"journey_id,omitempty"`
	TemplateID   string `json:"template_id,omitempty"`
	TypeID       string `json:"type_id,omitempty"` // membership type for change_membership
	Topic        string `json:"topic,omitempty"`
	Channel      string `json:"channel,omitempty"`
	Subscribed   bool   `json:"subscribed,omitempty"`
	Subject      string `json:"subject,omitempty"`
	ActivityType string `json:"activity_type,omitempty"`
	// cross-table actions
	Title      string `json:"title,omitempty"`
	AssigneeID string `json:"assignee_id,omitempty"`
	DueDate    string `json:"due_date,omitempty"`
	Priority   string `json:"priority,omitempty"`
	CaseTypeID string `json:"case_type_id,omitempty"`
	Stage      string `json:"stage,omitempty"`
	AmountCents int64 `json:"amount_cents,omitempty"`
	Body       string `json:"body,omitempty"`
	Lifecycle  string `json:"lifecycle,omitempty"`
	FieldKey   string `json:"field_key,omitempty"`
	FieldValue string `json:"field_value,omitempty"`
}

// ActionRunner executes automation actions for a contact. It is shared by the
// event-triggered path (AutomationWorker) and the segment-entry path
// (SegmentAutomationWorker) so action semantics live in one place.
type ActionRunner struct {
	DB         *pgxpool.Pool
	Core       *crmcore.Service
	Lists      *lists.Service
	Comms      *comms.Service
	Membership *membership.Service
	Tasks      *tasks.Service
	Cases      *cases.Service
	Pipeline   *pipeline.Service
	Log        *slog.Logger
}

// Run executes each action against the payload's contact.
func (r *ActionRunner) Run(ctx context.Context, actions []action, payload map[string]any) {
	contactID, _ := payload["contact_id"].(string)
	if contactID == "" {
		return
	}
	for _, a := range actions {
		switch a.Type {
		case "add_tag":
			if a.TagID != "" {
				_ = r.Core.AttachTag(ctx, a.TagID, "contact", contactID)
			}
		case "remove_tag":
			if a.TagID != "" {
				_ = r.Core.DetachTag(ctx, a.TagID, "contact", contactID)
			}
		case "add_to_list":
			if a.ListID != "" {
				_ = r.Lists.AddMember(ctx, a.ListID, contactID)
			}
		case "enroll_journey":
			if a.JourneyID != "" && r.Comms != nil {
				_ = r.Comms.Enroll(ctx, a.JourneyID, contactID)
			}
		case "send_email":
			if a.TemplateID != "" && r.Comms != nil {
				_ = r.Comms.SendEmailToContact(ctx, contactID, a.TemplateID)
			}
		case "change_membership":
			if a.TypeID != "" && r.Membership != nil {
				// Scope the swap to any tier ladder(s) that contain the target type,
				// so a separate membership program isn't clobbered. Not laddered → add-only.
				var scope []string
				if r.DB != nil {
					srows, e := r.DB.Query(ctx, `SELECT DISTINCT membership_type_id::text FROM tier_levels
						WHERE membership_type_id IS NOT NULL
						  AND ladder_id IN (SELECT ladder_id FROM tier_levels WHERE membership_type_id=$1)`, a.TypeID)
					if e == nil {
						for srows.Next() {
							var s string
							if srows.Scan(&s) == nil {
								scope = append(scope, s)
							}
						}
						srows.Close()
					}
				}
				_, _ = r.Membership.SetTier(ctx, contactID, a.TypeID, scope, "")
			}
		case "set_preference":
			if r.Comms != nil {
				_ = r.Comms.SetPreference(ctx, contactID, a.Topic, a.Channel, a.Subscribed)
			}
		case "log_activity":
			subj := a.Subject
			at := a.ActivityType
			if at == "" {
				at = "automation"
			}
			_, _ = r.Core.CreateActivity(ctx, crmcore.Activity{ContactID: contactID, Type: at, Subject: &subj})
		case "create_task":
			if r.Tasks != nil && a.Title != "" {
				_, _ = r.Tasks.Create(ctx, tasks.Input{Title: a.Title, ContactID: contactID,
					AssigneeID: a.AssigneeID, DueDate: a.DueDate, Priority: a.Priority}, "")
			}
		case "create_case":
			if r.Cases != nil {
				subj := a.Subject
				if subj == "" {
					subj = a.Title
				}
				_, _ = r.Cases.Create(ctx, cases.Input{ContactID: contactID, Subject: subj,
					CaseTypeID: a.CaseTypeID, Priority: a.Priority, Details: a.Body})
			}
		case "create_opportunity":
			if r.Pipeline != nil {
				title := a.Title
				if title == "" {
					title = "Opportunity"
				}
				_, _ = r.Pipeline.Create(ctx, pipeline.Input{ContactID: contactID, Title: title,
					Stage: a.Stage, AmountCents: a.AmountCents}, "")
			}
		case "send_sms":
			if r.Comms != nil && a.TemplateID != "" {
				_ = r.Comms.SendSMSToContact(ctx, contactID, a.TemplateID)
			}
		case "log_note":
			var subj *string
			if a.Subject != "" {
				subj = &a.Subject
			}
			_, _ = r.Core.CreateNote(ctx, "contact", contactID, subj, a.Body, nil)
		case "set_lifecycle":
			if r.DB != nil && a.Lifecycle != "" {
				_, _ = r.DB.Exec(ctx, `UPDATE contacts SET lifecycle_stage=$2, updated_at=now() WHERE id=$1`, contactID, a.Lifecycle)
			}
		case "set_custom_field":
			if r.DB != nil && a.FieldKey != "" {
				_, _ = r.DB.Exec(ctx, `UPDATE contacts SET custom = COALESCE(custom,'{}'::jsonb) || jsonb_build_object($2::text,$3::text), updated_at=now() WHERE id=$1`,
					contactID, a.FieldKey, a.FieldValue)
			}
		default:
			if r.Log != nil {
				r.Log.Warn("unknown automation action", "type", a.Type)
			}
		}
	}
}

func (w *AutomationWorker) Work(ctx context.Context, job *river.Job[AutomationArgs]) error {
	rows, err := w.DB.Query(ctx,
		`SELECT id::text, conditions, actions FROM automation_rules WHERE is_active AND trigger=$1`, job.Args.Event)
	if err != nil {
		return err
	}
	defer rows.Close()
	var rules []ruleRow
	for rows.Next() {
		var r ruleRow
		var cond, act []byte
		if err := rows.Scan(&r.id, &cond, &act); err != nil {
			return err
		}
		_ = json.Unmarshal(cond, &r.conditions)
		_ = json.Unmarshal(act, &r.actions)
		rules = append(rules, r)
	}
	if err := rows.Err(); err != nil {
		return err
	}
	for _, r := range rules {
		matched := evalConditions(r.conditions, job.Args.Payload)
		if matched {
			w.Runner.Run(ctx, r.actions, job.Args.Payload)
		}
		_, _ = w.DB.Exec(ctx, `INSERT INTO rule_runs (rule_id, event, matched) VALUES ($1,$2,$3)`,
			r.id, job.Args.Event, matched)
	}
	return nil
}

func evalConditions(conds []condition, payload map[string]any) bool {
	for _, c := range conds {
		if !evalOne(c, payload[c.Field]) {
			return false
		}
	}
	return true
}

func evalOne(c condition, actual any) bool {
	switch c.Op {
	case "eq", "":
		return fmt.Sprintf("%v", actual) == fmt.Sprintf("%v", c.Value)
	case "gt", "gte", "lt", "lte":
		a, ok1 := toFloat(actual)
		b, ok2 := toFloat(c.Value)
		if !ok1 || !ok2 {
			return false
		}
		switch c.Op {
		case "gt":
			return a > b
		case "gte":
			return a >= b
		case "lt":
			return a < b
		default:
			return a <= b
		}
	default:
		return false
	}
}

// ---------- Journeys ----------

// JourneyEnrollArgs enrolls a contact into event-triggered journeys.
type JourneyEnrollArgs struct {
	Event   string         `json:"event"`
	Payload map[string]any `json:"payload"`
}

func (JourneyEnrollArgs) Kind() string { return "journey.enroll" }

// JourneyEnrollWorker enrolls the payload's contact into matching journeys.
type JourneyEnrollWorker struct {
	river.WorkerDefaults[JourneyEnrollArgs]
	Comms *comms.Service
}

func (w *JourneyEnrollWorker) Work(ctx context.Context, job *river.Job[JourneyEnrollArgs]) error {
	cid, _ := job.Args.Payload["contact_id"].(string)
	return w.Comms.EnrollByEvent(ctx, job.Args.Event, cid)
}

// JourneyTickArgs advances due journey enrollments.
type JourneyTickArgs struct{}

func (JourneyTickArgs) Kind() string { return "journey.tick" }

// JourneyTickWorker processes due enrollments.
type JourneyTickWorker struct {
	river.WorkerDefaults[JourneyTickArgs]
	Comms *comms.Service
	Log   *slog.Logger
}

func (w *JourneyTickWorker) Work(ctx context.Context, _ *river.Job[JourneyTickArgs]) error {
	n, err := w.Comms.ProcessDueEnrollments(ctx, time.Now(), 200)
	if err != nil {
		return err
	}
	if n > 0 {
		w.Log.Info("journey tick", "processed", n)
	}
	return nil
}

func toFloat(v any) (float64, bool) {
	switch n := v.(type) {
	case float64:
		return n, true
	case int64:
		return float64(n), true
	case int:
		return float64(n), true
	case json.Number:
		f, err := n.Float64()
		return f, err == nil
	default:
		return 0, false
	}
}
