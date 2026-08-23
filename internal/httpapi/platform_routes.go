package httpapi

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"net/http"

	"github.com/danielgtaylor/huma/v2"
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
}
