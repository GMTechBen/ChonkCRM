package httpapi

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"net/http"
	"time"

	"github.com/danielgtaylor/huma/v2"

	"gitlab.com/gmtech1/chonk/internal/auth"
)

func randomSecret() string {
	b := make([]byte, 24)
	_, _ = rand.Read(b)
	return hex.EncodeToString(b)
}

// Webhook is a subscription (secret returned only on create).
type Webhook struct {
	ID       string   `json:"id"`
	URL      string   `json:"url"`
	Events   []string `json:"events"`
	Secret   string   `json:"secret,omitempty"`
	IsActive bool     `json:"is_active"`
}

// AutomationRule is an event-driven rule.
type AutomationRule struct {
	ID         string           `json:"id"`
	Name       string           `json:"name"`
	Trigger    string           `json:"trigger"`
	Conditions []map[string]any `json:"conditions"`
	Actions    []map[string]any `json:"actions"`
	IsActive   bool             `json:"is_active"`
}

func registerPlatform(api huma.API, d Deps) {
	// ---- Webhooks ----
	huma.Register(api, huma.Operation{OperationID: "create-webhook", Method: http.MethodPost, Path: "/webhooks",
		Summary: "Create a webhook subscription", Tags: []string{"platform"}, Security: sec()},
		func(ctx context.Context, in *struct {
			Body struct {
				URL    string   `json:"url" format:"uri"`
				Events []string `json:"events"`
			}
		}) (*struct{ Body Webhook }, error) {
			if _, err := requirePermission(ctx, "admin"); err != nil {
				return nil, err
			}
			secret := randomSecret()
			w := Webhook{URL: in.Body.URL, Events: in.Body.Events, Secret: secret, IsActive: true}
			if len(w.Events) == 0 {
				w.Events = []string{"*"}
			}
			if err := d.DB.QueryRow(ctx,
				`INSERT INTO webhooks (url, events, secret) VALUES ($1,$2,$3) RETURNING id::text`,
				w.URL, w.Events, secret).Scan(&w.ID); err != nil {
				return nil, err
			}
			return &struct{ Body Webhook }{Body: w}, nil
		})

	huma.Register(api, huma.Operation{OperationID: "list-webhooks", Method: http.MethodGet, Path: "/webhooks",
		Summary: "List webhooks", Tags: []string{"platform"}, Security: sec()},
		func(ctx context.Context, _ *struct{}) (*struct{ Body []Webhook }, error) {
			if _, err := requirePermission(ctx, "admin"); err != nil {
				return nil, err
			}
			rows, err := d.DB.Query(ctx, `SELECT id::text, url, events, is_active FROM webhooks ORDER BY created_at DESC`)
			if err != nil {
				return nil, err
			}
			defer rows.Close()
			out := []Webhook{}
			for rows.Next() {
				var w Webhook
				if err := rows.Scan(&w.ID, &w.URL, &w.Events, &w.IsActive); err != nil {
					return nil, err
				}
				out = append(out, w)
			}
			return &struct{ Body []Webhook }{Body: out}, nil
		})

	huma.Register(api, huma.Operation{OperationID: "delete-webhook", Method: http.MethodDelete, Path: "/webhooks/{id}",
		Summary: "Delete a webhook", Tags: []string{"platform"}, DefaultStatus: http.StatusNoContent, Security: sec()},
		func(ctx context.Context, in *struct {
			ID string `path:"id" format:"uuid"`
		}) (*struct{}, error) {
			if _, err := requirePermission(ctx, "admin"); err != nil {
				return nil, err
			}
			_, err := d.DB.Exec(ctx, `DELETE FROM webhooks WHERE id=$1`, in.ID)
			return nil, err
		})

	huma.Register(api, huma.Operation{OperationID: "webhook-deliveries", Method: http.MethodGet, Path: "/webhooks/{id}/deliveries",
		Summary: "Recent webhook deliveries", Tags: []string{"platform"}, Security: sec()},
		func(ctx context.Context, in *struct {
			ID string `path:"id" format:"uuid"`
		}) (*struct {
			Body []struct {
				Event        string `json:"event"`
				Status       string `json:"status"`
				Attempts     int    `json:"attempts"`
				ResponseCode *int   `json:"response_code,omitempty"`
			}
		}, error) {
			if _, err := requirePermission(ctx, "admin"); err != nil {
				return nil, err
			}
			rows, err := d.DB.Query(ctx, `SELECT event, status, attempts, response_code
				FROM webhook_deliveries WHERE webhook_id=$1 ORDER BY created_at DESC LIMIT 50`, in.ID)
			if err != nil {
				return nil, err
			}
			defer rows.Close()
			out := &struct {
				Body []struct {
					Event        string `json:"event"`
					Status       string `json:"status"`
					Attempts     int    `json:"attempts"`
					ResponseCode *int   `json:"response_code,omitempty"`
				}
			}{}
			for rows.Next() {
				var e struct {
					Event        string `json:"event"`
					Status       string `json:"status"`
					Attempts     int    `json:"attempts"`
					ResponseCode *int   `json:"response_code,omitempty"`
				}
				if err := rows.Scan(&e.Event, &e.Status, &e.Attempts, &e.ResponseCode); err != nil {
					return nil, err
				}
				out.Body = append(out.Body, e)
			}
			return out, nil
		})

	// ---- RBAC management (roles, permissions, teams) ----
	huma.Register(api, huma.Operation{OperationID: "list-permissions", Method: http.MethodGet, Path: "/permissions",
		Summary: "List permission keys", Tags: []string{"platform"}, Security: sec()},
		func(ctx context.Context, _ *struct{}) (*struct{ Body []string }, error) {
			if _, err := requirePermission(ctx, "admin"); err != nil {
				return nil, err
			}
			rows, err := d.DB.Query(ctx, `SELECT key FROM permissions ORDER BY key`)
			if err != nil {
				return nil, err
			}
			defer rows.Close()
			out := []string{}
			for rows.Next() {
				var k string
				if err := rows.Scan(&k); err != nil {
					return nil, err
				}
				out = append(out, k)
			}
			return &struct{ Body []string }{Body: out}, nil
		})

	huma.Register(api, huma.Operation{OperationID: "create-role", Method: http.MethodPost, Path: "/roles",
		Summary: "Create a role (permission template)", Tags: []string{"platform"}, Security: sec()},
		func(ctx context.Context, in *struct {
			Body struct {
				Name        string `json:"name"`
				Description string `json:"description,omitempty"`
			}
		}) (*struct {
			Body struct {
				ID string `json:"id"`
			}
		}, error) {
			if _, err := requirePermission(ctx, "admin"); err != nil {
				return nil, err
			}
			var id string
			if err := d.DB.QueryRow(ctx, `INSERT INTO roles (name, description) VALUES ($1,NULLIF($2,''))
				ON CONFLICT (name) DO UPDATE SET description=EXCLUDED.description RETURNING id::text`,
				in.Body.Name, in.Body.Description).Scan(&id); err != nil {
				return nil, err
			}
			out := &struct {
				Body struct {
					ID string `json:"id"`
				}
			}{}
			out.Body.ID = id
			return out, nil
		})

	huma.Register(api, huma.Operation{OperationID: "grant-permission", Method: http.MethodPost, Path: "/roles/{id}/permissions",
		Summary: "Grant a permission to a role", Tags: []string{"platform"}, DefaultStatus: http.StatusNoContent, Security: sec()},
		func(ctx context.Context, in *struct {
			ID   string `path:"id" format:"uuid"`
			Body struct {
				PermissionKey string `json:"permission_key"`
			}
		}) (*struct{}, error) {
			if _, err := requirePermission(ctx, "admin"); err != nil {
				return nil, err
			}
			_, err := d.DB.Exec(ctx, `INSERT INTO role_permissions (role_id, permission_id)
				SELECT $1, id FROM permissions WHERE key=$2 ON CONFLICT DO NOTHING`, in.ID, in.Body.PermissionKey)
			return nil, err
		})

	huma.Register(api, huma.Operation{OperationID: "create-team", Method: http.MethodPost, Path: "/teams",
		Summary: "Create a team", Tags: []string{"platform"}, Security: sec()},
		func(ctx context.Context, in *struct {
			Body struct {
				Name      string `json:"name"`
				ChapterID string `json:"chapter_id,omitempty"`
			}
		}) (*struct {
			Body struct {
				ID string `json:"id"`
			}
		}, error) {
			if _, err := requirePermission(ctx, "admin"); err != nil {
				return nil, err
			}
			var id string
			if err := d.DB.QueryRow(ctx, `INSERT INTO teams (name, chapter_id) VALUES ($1, NULLIF($2,'')::uuid) RETURNING id::text`,
				in.Body.Name, in.Body.ChapterID).Scan(&id); err != nil {
				return nil, err
			}
			out := &struct {
				Body struct {
					ID string `json:"id"`
				}
			}{}
			out.Body.ID = id
			return out, nil
		})

	huma.Register(api, huma.Operation{OperationID: "team-add-role", Method: http.MethodPost, Path: "/teams/{id}/roles",
		Summary: "Grant a role to a team", Tags: []string{"platform"}, DefaultStatus: http.StatusNoContent, Security: sec()},
		func(ctx context.Context, in *struct {
			ID   string `path:"id" format:"uuid"`
			Body struct {
				RoleID string `json:"role_id" format:"uuid"`
			}
		}) (*struct{}, error) {
			if _, err := requirePermission(ctx, "admin"); err != nil {
				return nil, err
			}
			_, err := d.DB.Exec(ctx, `INSERT INTO team_roles (team_id, role_id) VALUES ($1,$2) ON CONFLICT DO NOTHING`, in.ID, in.Body.RoleID)
			return nil, err
		})

	huma.Register(api, huma.Operation{OperationID: "team-add-member", Method: http.MethodPost, Path: "/teams/{id}/members",
		Summary: "Add a user to a team", Tags: []string{"platform"}, DefaultStatus: http.StatusNoContent, Security: sec()},
		func(ctx context.Context, in *struct {
			ID   string `path:"id" format:"uuid"`
			Body struct {
				UserID string `json:"user_id" format:"uuid"`
			}
		}) (*struct{}, error) {
			if _, err := requirePermission(ctx, "admin"); err != nil {
				return nil, err
			}
			_, err := d.DB.Exec(ctx, `INSERT INTO team_members (team_id, user_id) VALUES ($1,$2) ON CONFLICT DO NOTHING`, in.ID, in.Body.UserID)
			return nil, err
		})

	// ---- API keys ----
	huma.Register(api, huma.Operation{OperationID: "create-api-key", Method: http.MethodPost, Path: "/api-keys",
		Summary: "Create an API key (secret shown once)", Tags: []string{"platform"}, Security: sec()},
		func(ctx context.Context, in *struct {
			Body struct {
				Name          string   `json:"name"`
				Permissions   []string `json:"permissions,omitempty"`
				ChapterID     string   `json:"chapter_id,omitempty"`
				ExpiresInDays int      `json:"expires_in_days,omitempty"` // 0 = never expires
			}
		}) (*struct {
			Body struct {
				ID  string `json:"id"`
				Key string `json:"key"`
			}
		}, error) {
			p, err := requirePermission(ctx, "admin")
			if err != nil {
				return nil, err
			}
			var expiresAt *time.Time
			if in.Body.ExpiresInDays > 0 {
				t := time.Now().Add(time.Duration(in.Body.ExpiresInDays) * 24 * time.Hour)
				expiresAt = &t
			}
			id, full, err := d.APIKeys.Generate(ctx, in.Body.Name, in.Body.Permissions, in.Body.ChapterID, p.SubjectID, expiresAt)
			if err != nil {
				return nil, err
			}
			out := &struct {
				Body struct {
					ID  string `json:"id"`
					Key string `json:"key"`
				}
			}{}
			out.Body.ID = id
			out.Body.Key = full
			return out, nil
		})

	huma.Register(api, huma.Operation{OperationID: "list-api-keys", Method: http.MethodGet, Path: "/api-keys",
		Summary: "List API keys", Tags: []string{"platform"}, Security: sec()},
		func(ctx context.Context, _ *struct{}) (*struct{ Body []auth.APIKeyInfo }, error) {
			if _, err := requirePermission(ctx, "admin"); err != nil {
				return nil, err
			}
			k, err := d.APIKeys.List(ctx)
			if err != nil {
				return nil, err
			}
			return &struct{ Body []auth.APIKeyInfo }{Body: k}, nil
		})

	huma.Register(api, huma.Operation{OperationID: "revoke-api-key", Method: http.MethodDelete, Path: "/api-keys/{id}",
		Summary: "Revoke an API key", Tags: []string{"platform"}, DefaultStatus: http.StatusNoContent, Security: sec()},
		func(ctx context.Context, in *struct {
			ID string `path:"id" format:"uuid"`
		}) (*struct{}, error) {
			if _, err := requirePermission(ctx, "admin"); err != nil {
				return nil, err
			}
			return nil, d.APIKeys.Revoke(ctx, in.ID)
		})

	// ---- Connectors ----
	huma.Register(api, huma.Operation{OperationID: "create-connector", Method: http.MethodPost, Path: "/connectors",
		Summary: "Create a connector", Tags: []string{"platform"}, Security: sec()},
		func(ctx context.Context, in *struct {
			Body struct {
				Name   string         `json:"name"`
				Kind   string         `json:"kind"`
				Config map[string]any `json:"config,omitempty"`
			}
		}) (*struct {
			Body struct {
				ID string `json:"id"`
			}
		}, error) {
			if _, err := requirePermission(ctx, "admin"); err != nil {
				return nil, err
			}
			c, err := d.Connectors.Create(ctx, in.Body.Name, in.Body.Kind, in.Body.Config)
			if err != nil {
				return nil, huma.Error422UnprocessableEntity(err.Error())
			}
			out := &struct {
				Body struct {
					ID string `json:"id"`
				}
			}{}
			out.Body.ID = c.ID
			return out, nil
		})

	huma.Register(api, huma.Operation{OperationID: "run-connector", Method: http.MethodPost, Path: "/connectors/{id}/run",
		Summary: "Run a connector", Tags: []string{"platform"}, Security: sec()},
		func(ctx context.Context, in *struct {
			ID string `path:"id" format:"uuid"`
		}) (*struct {
			Body struct {
				Detail string `json:"detail"`
			}
		}, error) {
			if _, err := requirePermission(ctx, "admin"); err != nil {
				return nil, err
			}
			detail, err := d.Connectors.Run(ctx, in.ID)
			if err != nil {
				return nil, huma.Error422UnprocessableEntity(err.Error())
			}
			out := &struct {
				Body struct {
					Detail string `json:"detail"`
				}
			}{}
			out.Body.Detail = detail
			return out, nil
		})

	// ---- Automation rules ----
	huma.Register(api, huma.Operation{OperationID: "create-rule", Method: http.MethodPost, Path: "/automation-rules",
		Summary: "Create an automation rule", Tags: []string{"platform"}, Security: sec()},
		func(ctx context.Context, in *struct {
			Body struct {
				Name       string           `json:"name"`
				Trigger    string           `json:"trigger"`
				Conditions []map[string]any `json:"conditions,omitempty"`
				Actions    []map[string]any `json:"actions"`
			}
		}) (*struct{ Body AutomationRule }, error) {
			if _, err := requirePermission(ctx, "admin"); err != nil {
				return nil, err
			}
			r := AutomationRule{Name: in.Body.Name, Trigger: in.Body.Trigger,
				Conditions: in.Body.Conditions, Actions: in.Body.Actions, IsActive: true}
			if r.Conditions == nil {
				r.Conditions = []map[string]any{}
			}
			if err := d.DB.QueryRow(ctx,
				`INSERT INTO automation_rules (name, trigger, conditions, actions) VALUES ($1,$2,$3,$4) RETURNING id::text`,
				r.Name, r.Trigger, r.Conditions, r.Actions).Scan(&r.ID); err != nil {
				return nil, err
			}
			return &struct{ Body AutomationRule }{Body: r}, nil
		})

	huma.Register(api, huma.Operation{OperationID: "list-rules", Method: http.MethodGet, Path: "/automation-rules",
		Summary: "List automation rules", Tags: []string{"platform"}, Security: sec()},
		func(ctx context.Context, _ *struct{}) (*struct{ Body []AutomationRule }, error) {
			if _, err := requirePermission(ctx, "admin"); err != nil {
				return nil, err
			}
			rows, err := d.DB.Query(ctx, `SELECT id::text, name, trigger, conditions, actions, is_active
				FROM automation_rules ORDER BY created_at DESC`)
			if err != nil {
				return nil, err
			}
			defer rows.Close()
			out := []AutomationRule{}
			for rows.Next() {
				var r AutomationRule
				if err := rows.Scan(&r.ID, &r.Name, &r.Trigger, &r.Conditions, &r.Actions, &r.IsActive); err != nil {
					return nil, err
				}
				out = append(out, r)
			}
			return &struct{ Body []AutomationRule }{Body: out}, nil
		})

	huma.Register(api, huma.Operation{OperationID: "update-rule", Method: http.MethodPatch, Path: "/automation-rules/{id}",
		Summary: "Update an automation rule", Tags: []string{"platform"}, Security: sec()},
		func(ctx context.Context, in *struct {
			ID   string `path:"id" format:"uuid"`
			Body struct {
				Name       string           `json:"name"`
				Trigger    string           `json:"trigger"`
				Conditions []map[string]any `json:"conditions,omitempty"`
				Actions    []map[string]any `json:"actions,omitempty"`
				IsActive   bool             `json:"is_active,omitempty"`
			}
		}) (*struct{ Body AutomationRule }, error) {
			if _, err := requirePermission(ctx, "admin"); err != nil {
				return nil, err
			}
			// conditions/actions are preserved when the caller omits them (e.g. a
			// status toggle) via COALESCE against the passed NULL.
			var cond, acts any
			if in.Body.Conditions != nil {
				cond = in.Body.Conditions
			}
			if in.Body.Actions != nil {
				acts = in.Body.Actions
			}
			ct, err := d.DB.Exec(ctx, `UPDATE automation_rules SET name=$2, trigger=$3,
				conditions=COALESCE($4,conditions), actions=COALESCE($5,actions), is_active=$6 WHERE id=$1`,
				in.ID, in.Body.Name, in.Body.Trigger, cond, acts, in.Body.IsActive)
			if err != nil {
				return nil, err
			}
			if ct.RowsAffected() == 0 {
				return nil, huma.Error404NotFound("not found")
			}
			_ = Audit(ctx, d.DB, "update", "automation_rules", in.ID, nil)
			var r AutomationRule
			_ = d.DB.QueryRow(ctx, `SELECT id::text, name, trigger, conditions, actions, is_active FROM automation_rules WHERE id=$1`, in.ID).
				Scan(&r.ID, &r.Name, &r.Trigger, &r.Conditions, &r.Actions, &r.IsActive)
			return &struct{ Body AutomationRule }{Body: r}, nil
		})

	huma.Register(api, huma.Operation{OperationID: "delete-rule", Method: http.MethodDelete, Path: "/automation-rules/{id}", DefaultStatus: http.StatusNoContent,
		Summary: "Delete an automation rule", Tags: []string{"platform"}, Security: sec()},
		func(ctx context.Context, in *struct {
			ID string `path:"id" format:"uuid"`
		}) (*struct{}, error) {
			if _, err := requirePermission(ctx, "admin"); err != nil {
				return nil, err
			}
			ct, err := d.DB.Exec(ctx, `DELETE FROM automation_rules WHERE id=$1`, in.ID)
			if err != nil {
				return nil, err
			}
			if ct.RowsAffected() == 0 {
				return nil, huma.Error404NotFound("not found")
			}
			_ = Audit(ctx, d.DB, "delete", "automation_rules", in.ID, nil)
			return nil, nil
		})
}
