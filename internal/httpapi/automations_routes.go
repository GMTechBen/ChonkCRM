package httpapi

import (
	"context"
	"net/http"
	"time"

	"github.com/danielgtaylor/huma/v2"

	"gitlab.com/gmtech1/opencrm/internal/jobs"
)

// Automation is a Zapier-style rule: a trigger (a domain event, or a contact
// entering a segment) → optional conditions → actions.
type Automation struct {
	ID          string           `json:"id"`
	Name        string           `json:"name"`
	Description string           `json:"description"`
	Trigger     string           `json:"trigger"`
	SegmentID   *string          `json:"segment_id,omitempty"`
	Conditions  []map[string]any `json:"conditions"`
	Actions     []map[string]any `json:"actions"`
	IsActive    bool             `json:"is_active"`
	Backfill    bool             `json:"backfill"`
	CreatedAt   time.Time        `json:"created_at"`
}

func (d Deps) actionRunner() *jobs.ActionRunner {
	return &jobs.ActionRunner{DB: d.DB, Core: d.Core, Lists: d.Lists, Comms: d.Comms, Membership: d.Membership,
		Tasks: d.Tasks, Cases: d.Cases, Pipeline: d.Pipeline, Log: d.Log}
}

func (d Deps) getAutomation(ctx context.Context, id string) (*Automation, error) {
	var a Automation
	err := d.DB.QueryRow(ctx, `SELECT id::text, name, description, trigger, segment_id::text,
		conditions, actions, is_active, backfill, created_at
		FROM automation_rules WHERE id=$1`, id).
		Scan(&a.ID, &a.Name, &a.Description, &a.Trigger, &a.SegmentID,
			&a.Conditions, &a.Actions, &a.IsActive, &a.Backfill, &a.CreatedAt)
	if err != nil {
		return nil, err
	}
	if a.Conditions == nil {
		a.Conditions = []map[string]any{}
	}
	if a.Actions == nil {
		a.Actions = []map[string]any{}
	}
	return &a, nil
}

func registerAutomations(api huma.API, d Deps) {
	huma.Register(api, huma.Operation{OperationID: "list-automations", Method: http.MethodGet, Path: "/automations",
		Summary: "List automations", Tags: []string{"automations"}, Security: sec()},
		func(ctx context.Context, _ *struct{}) (*struct{ Body []Automation }, error) {
			if _, err := requirePermission(ctx, "automations.read"); err != nil {
				return nil, err
			}
			rows, err := d.DB.Query(ctx, `SELECT id::text, name, description, trigger, segment_id::text,
				conditions, actions, is_active, backfill, created_at
				FROM automation_rules ORDER BY created_at DESC`)
			if err != nil {
				return nil, err
			}
			defer rows.Close()
			out := []Automation{}
			for rows.Next() {
				var a Automation
				if err := rows.Scan(&a.ID, &a.Name, &a.Description, &a.Trigger, &a.SegmentID,
					&a.Conditions, &a.Actions, &a.IsActive, &a.Backfill, &a.CreatedAt); err != nil {
					return nil, err
				}
				if a.Conditions == nil {
					a.Conditions = []map[string]any{}
				}
				if a.Actions == nil {
					a.Actions = []map[string]any{}
				}
				out = append(out, a)
			}
			return &struct{ Body []Automation }{Body: out}, nil
		})

	huma.Register(api, huma.Operation{OperationID: "get-automation", Method: http.MethodGet, Path: "/automations/{id}",
		Summary: "Get an automation", Tags: []string{"automations"}, Security: sec()},
		func(ctx context.Context, in *struct {
			ID string `path:"id" format:"uuid"`
		}) (*struct{ Body Automation }, error) {
			if _, err := requirePermission(ctx, "automations.read"); err != nil {
				return nil, err
			}
			a, err := d.getAutomation(ctx, in.ID)
			if err != nil {
				return nil, huma.Error404NotFound("not found")
			}
			return &struct{ Body Automation }{Body: *a}, nil
		})

	huma.Register(api, huma.Operation{OperationID: "create-automation", Method: http.MethodPost, Path: "/automations",
		Summary: "Create an automation", Tags: []string{"automations"}, Security: sec()},
		func(ctx context.Context, in *struct {
			Body struct {
				Name        string           `json:"name"`
				Description string           `json:"description,omitempty"`
				Trigger     string           `json:"trigger" doc:"event name (e.g. donation.completed) or segment.entered"`
				SegmentID   string           `json:"segment_id,omitempty" doc:"required when trigger is segment.entered"`
				Conditions  []map[string]any `json:"conditions,omitempty"`
				Actions     []map[string]any `json:"actions"`
				Backfill    bool             `json:"backfill,omitempty" doc:"for segment triggers: also run actions for existing members"`
			}
		}) (*struct{ Body Automation }, error) {
			if _, err := requirePermission(ctx, "automations.write"); err != nil {
				return nil, err
			}
			if in.Body.Trigger == "segment.entered" && in.Body.SegmentID == "" {
				return nil, huma.Error422UnprocessableEntity("segment.entered trigger requires segment_id")
			}
			conds := in.Body.Conditions
			if conds == nil {
				conds = []map[string]any{}
			}
			acts := in.Body.Actions
			if acts == nil {
				acts = []map[string]any{}
			}
			var id string
			if err := d.DB.QueryRow(ctx, `INSERT INTO automation_rules
				(name, description, trigger, segment_id, conditions, actions, backfill)
				VALUES ($1,$2,$3,NULLIF($4,'')::uuid,$5,$6,$7) RETURNING id::text`,
				in.Body.Name, in.Body.Description, in.Body.Trigger, in.Body.SegmentID, conds, acts, in.Body.Backfill).Scan(&id); err != nil {
				return nil, err
			}
			// Segment triggers: either backfill existing members now, or seed state
			// so only future entrants fire.
			if in.Body.SegmentID != "" {
				if in.Body.Backfill {
					_, _ = jobs.EvaluateSegmentRule(ctx, d.DB, d.Lists, d.actionRunner(), id)
				} else {
					_ = jobs.SeedSegmentState(ctx, d.DB, d.Lists, id, in.Body.SegmentID)
				}
			}
			a, err := d.getAutomation(ctx, id)
			if err != nil {
				return nil, err
			}
			return &struct{ Body Automation }{Body: *a}, nil
		})

	huma.Register(api, huma.Operation{OperationID: "update-automation", Method: http.MethodPatch, Path: "/automations/{id}",
		Summary: "Update an automation (edit or toggle active)", Tags: []string{"automations"}, Security: sec()},
		func(ctx context.Context, in *struct {
			ID   string `path:"id" format:"uuid"`
			Body struct {
				Name        string           `json:"name,omitempty"`
				Description string           `json:"description,omitempty"`
				Conditions  []map[string]any `json:"conditions,omitempty"`
				Actions     []map[string]any `json:"actions,omitempty"`
				IsActive    *bool            `json:"is_active,omitempty"`
			}
		}) (*struct{ Body Automation }, error) {
			if _, err := requirePermission(ctx, "automations.write"); err != nil {
				return nil, err
			}
			ct, err := d.DB.Exec(ctx, `UPDATE automation_rules SET
				name=COALESCE(NULLIF($2,''),name),
				description=COALESCE(NULLIF($3,''),description),
				conditions=COALESCE($4,conditions),
				actions=COALESCE($5,actions),
				is_active=COALESCE($6,is_active),
				updated_at=now() WHERE id=$1`,
				in.ID, in.Body.Name, in.Body.Description, in.Body.Conditions, in.Body.Actions, in.Body.IsActive)
			if err != nil {
				return nil, err
			}
			if ct.RowsAffected() == 0 {
				return nil, huma.Error404NotFound("not found")
			}
			a, err := d.getAutomation(ctx, in.ID)
			if err != nil {
				return nil, err
			}
			return &struct{ Body Automation }{Body: *a}, nil
		})

	huma.Register(api, huma.Operation{OperationID: "delete-automation", Method: http.MethodDelete, Path: "/automations/{id}",
		Summary: "Delete an automation", Tags: []string{"automations"}, DefaultStatus: http.StatusNoContent, Security: sec()},
		func(ctx context.Context, in *struct {
			ID string `path:"id" format:"uuid"`
		}) (*struct{}, error) {
			if _, err := requirePermission(ctx, "automations.write"); err != nil {
				return nil, err
			}
			if _, err := d.DB.Exec(ctx, `DELETE FROM automation_rules WHERE id=$1`, in.ID); err != nil {
				return nil, err
			}
			return nil, nil
		})

	huma.Register(api, huma.Operation{OperationID: "automation-runs", Method: http.MethodGet, Path: "/automations/{id}/runs",
		Summary: "Recent runs of an automation", Tags: []string{"automations"}, Security: sec()},
		func(ctx context.Context, in *struct {
			ID string `path:"id" format:"uuid"`
		}) (*struct{ Body []AutomationRun }, error) {
			if _, err := requirePermission(ctx, "automations.read"); err != nil {
				return nil, err
			}
			rows, err := d.DB.Query(ctx, `SELECT event, matched, detail, at FROM rule_runs
				WHERE rule_id=$1 ORDER BY at DESC LIMIT 100`, in.ID)
			if err != nil {
				return nil, err
			}
			defer rows.Close()
			out := []AutomationRun{}
			for rows.Next() {
				var r AutomationRun
				if err := rows.Scan(&r.Event, &r.Matched, &r.Detail, &r.At); err != nil {
					return nil, err
				}
				out = append(out, r)
			}
			return &struct{ Body []AutomationRun }{Body: out}, nil
		})

	huma.Register(api, huma.Operation{OperationID: "run-automation-now", Method: http.MethodPost, Path: "/automations/{id}/run-now",
		Summary: "Evaluate a segment automation immediately", Tags: []string{"automations"}, Security: sec()},
		func(ctx context.Context, in *struct {
			ID string `path:"id" format:"uuid"`
		}) (*struct {
			Body struct {
				Actioned int `json:"actioned"`
			}
		}, error) {
			if _, err := requirePermission(ctx, "automations.write"); err != nil {
				return nil, err
			}
			n, err := jobs.EvaluateSegmentRule(ctx, d.DB, d.Lists, d.actionRunner(), in.ID)
			if err != nil {
				return nil, huma.Error422UnprocessableEntity("run failed: " + err.Error())
			}
			out := &struct {
				Body struct {
					Actioned int `json:"actioned"`
				}
			}{}
			out.Body.Actioned = n
			return out, nil
		})

	huma.Register(api, huma.Operation{OperationID: "automation-catalog", Method: http.MethodGet, Path: "/automation-catalog",
		Summary: "Available automation triggers + actions", Tags: []string{"automations"}, Security: sec()},
		func(ctx context.Context, _ *struct{}) (*struct{ Body AutomationCatalog }, error) {
			if _, err := requirePermission(ctx, "automations.read"); err != nil {
				return nil, err
			}
			return &struct{ Body AutomationCatalog }{Body: automationCatalog}, nil
		})
}

// AutomationRun is one evaluation of a rule (from rule_runs).
type AutomationRun struct {
	Event   string    `json:"event"`
	Matched bool      `json:"matched"`
	Detail  *string   `json:"detail,omitempty"`
	At      time.Time `json:"at"`
}

// AutomationCatalog declares the triggers + actions the builder UI can offer.
type AutomationCatalog struct {
	Triggers []CatalogTrigger `json:"triggers"`
	Actions  []CatalogAction  `json:"actions"`
}
type CatalogField struct {
	Key   string `json:"key"`
	Label string `json:"label"`
	Type  string `json:"type"` // number | text
}
type CatalogTrigger struct {
	Event  string         `json:"event"`
	Label  string         `json:"label"`
	Fields []CatalogField `json:"fields"`
}
type CatalogAction struct {
	Type   string `json:"type"`
	Label  string `json:"label"`
	Param  string `json:"param,omitempty"`
	Source string `json:"source,omitempty"` // journey|tag|membership_type|template|list|text
}

var automationCatalog = AutomationCatalog{
	Triggers: []CatalogTrigger{
		{Event: "donation.completed", Label: "New donation", Fields: []CatalogField{{Key: "amount_cents", Label: "Amount (cents)", Type: "number"}}},
		{Event: "order.completed", Label: "Store purchase", Fields: []CatalogField{{Key: "amount_cents", Label: "Amount (cents)", Type: "number"}}},
		{Event: "recurring.started", Label: "Recurring gift started", Fields: []CatalogField{{Key: "amount_cents", Label: "Amount (cents)", Type: "number"}}},
		{Event: "pledge.payment", Label: "Pledge payment", Fields: []CatalogField{{Key: "amount_cents", Label: "Amount (cents)", Type: "number"}}},
		{Event: "opportunity.won", Label: "Opportunity won", Fields: []CatalogField{{Key: "amount_cents", Label: "Amount (cents)", Type: "number"}}},
		{Event: "membership.created", Label: "New membership", Fields: []CatalogField{{Key: "type", Label: "Membership type", Type: "text"}}},
		{Event: "membership.renewed", Label: "Membership renewed", Fields: []CatalogField{}},
		{Event: "membership.lapsed", Label: "Membership lapsed", Fields: []CatalogField{}},
		{Event: "event.registered", Label: "Event registration", Fields: []CatalogField{}},
		{Event: "event.checked_in", Label: "Event check-in", Fields: []CatalogField{}},
		{Event: "volunteer.hours_logged", Label: "Volunteer hours logged", Fields: []CatalogField{{Key: "hours", Label: "Hours", Type: "number"}}},
		{Event: "case.created", Label: "Case opened", Fields: []CatalogField{}},
		{Event: "case.resolved", Label: "Case resolved", Fields: []CatalogField{}},
		{Event: "survey.submitted", Label: "Survey / petition submitted", Fields: []CatalogField{}},
		{Event: "contact.created", Label: "New contact", Fields: []CatalogField{}},
		{Event: "segment.entered", Label: "Contact enters segment", Fields: []CatalogField{}},
	},
	Actions: []CatalogAction{
		{Type: "enroll_journey", Label: "Enroll in journey", Param: "journey_id", Source: "journey"},
		{Type: "change_membership", Label: "Change membership tier", Param: "type_id", Source: "membership_type"},
		{Type: "send_email", Label: "Send email", Param: "template_id", Source: "template"},
		{Type: "send_sms", Label: "Send SMS", Param: "template_id", Source: "template"},
		{Type: "add_tag", Label: "Add tag", Param: "tag_id", Source: "tag"},
		{Type: "remove_tag", Label: "Remove tag", Param: "tag_id", Source: "tag"},
		{Type: "add_to_list", Label: "Add to list", Param: "list_id", Source: "list"},
		{Type: "create_task", Label: "Create task", Param: "title", Source: "text"},
		{Type: "create_case", Label: "Open a case", Param: "subject", Source: "text"},
		{Type: "create_opportunity", Label: "Add to pipeline", Param: "title", Source: "text"},
		{Type: "log_note", Label: "Log a note", Param: "body", Source: "text"},
		{Type: "log_activity", Label: "Log activity", Param: "subject", Source: "text"},
		{Type: "set_lifecycle", Label: "Set lifecycle stage", Param: "lifecycle", Source: "lifecycle"},
		{Type: "set_custom_field", Label: "Set custom field", Source: "keyvalue"},
	},
}
