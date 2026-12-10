package httpapi

import (
	"context"
	"errors"
	"net/http"

	"github.com/danielgtaylor/huma/v2"

	"gitlab.com/gmtech1/chonk/internal/domain/admin"
)

func adminErr(err error) error {
	var ve *admin.ValidationError
	switch {
	case errors.Is(err, admin.ErrNotFound):
		return huma.Error404NotFound("not found")
	case errors.As(err, &ve):
		return huma.Error422UnprocessableEntity(ve.Msg)
	default:
		return err
	}
}

type idPath = struct {
	ID string `path:"id" format:"uuid"`
}

func registerSettings(api huma.API, d Deps) {
	adminOnly := func(ctx context.Context) error { _, err := requirePermission(ctx, "admin"); return err }

	// ---- Users ----
	huma.Register(api, huma.Operation{OperationID: "get-user", Method: http.MethodGet, Path: "/users/{id}", Summary: "Get a user", Tags: []string{"settings"}, Security: sec()},
		func(ctx context.Context, in *idPath) (*struct{ Body admin.UserDetail }, error) {
			if err := adminOnly(ctx); err != nil {
				return nil, err
			}
			u, err := d.Admin.GetUser(ctx, in.ID)
			if err != nil {
				return nil, adminErr(err)
			}
			return &struct{ Body admin.UserDetail }{Body: *u}, nil
		})
	huma.Register(api, huma.Operation{OperationID: "create-user", Method: http.MethodPost, Path: "/users", Summary: "Create a staff user", Tags: []string{"settings"}, Security: sec()},
		func(ctx context.Context, in *struct {
			Body struct {
				Email       string   `json:"email" format:"email"`
				DisplayName string   `json:"display_name,omitempty"`
				Password    string   `json:"password"`
				RoleIDs     []string `json:"role_ids,omitempty"`
			}
		}) (*struct{ Body admin.UserDetail }, error) {
			if err := adminOnly(ctx); err != nil {
				return nil, err
			}
			u, err := d.Admin.CreateUser(ctx, in.Body.Email, in.Body.DisplayName, in.Body.Password, in.Body.RoleIDs)
			if err != nil {
				return nil, adminErr(err)
			}
			return &struct{ Body admin.UserDetail }{Body: *u}, nil
		})
	huma.Register(api, huma.Operation{OperationID: "update-user", Method: http.MethodPatch, Path: "/users/{id}", Summary: "Update a user", Tags: []string{"settings"}, Security: sec()},
		func(ctx context.Context, in *struct {
			ID   string `path:"id" format:"uuid"`
			Body struct {
				DisplayName string   `json:"display_name,omitempty"`
				IsActive    bool     `json:"is_active"`
				RoleIDs     []string `json:"role_ids,omitempty"`
			}
		}) (*struct{ Body admin.UserDetail }, error) {
			if err := adminOnly(ctx); err != nil {
				return nil, err
			}
			u, err := d.Admin.UpdateUser(ctx, in.ID, in.Body.DisplayName, in.Body.IsActive, in.Body.RoleIDs)
			if err != nil {
				return nil, adminErr(err)
			}
			return &struct{ Body admin.UserDetail }{Body: *u}, nil
		})
	huma.Register(api, huma.Operation{OperationID: "set-user-password", Method: http.MethodPost, Path: "/users/{id}/set-password", DefaultStatus: http.StatusNoContent, Summary: "Set a user's password", Tags: []string{"settings"}, Security: sec()},
		func(ctx context.Context, in *struct {
			ID   string `path:"id" format:"uuid"`
			Body struct {
				Password string `json:"password"`
			}
		}) (*struct{}, error) {
			if err := adminOnly(ctx); err != nil {
				return nil, err
			}
			return nil, adminErr(d.Admin.SetPassword(ctx, in.ID, in.Body.Password))
		})
	huma.Register(api, huma.Operation{OperationID: "deactivate-user", Method: http.MethodDelete, Path: "/users/{id}", DefaultStatus: http.StatusNoContent, Summary: "Deactivate a user", Tags: []string{"settings"}, Security: sec()},
		func(ctx context.Context, in *idPath) (*struct{}, error) {
			if err := adminOnly(ctx); err != nil {
				return nil, err
			}
			return nil, adminErr(d.Admin.Deactivate(ctx, in.ID))
		})

	// ---- Roles ----
	huma.Register(api, huma.Operation{OperationID: "get-role", Method: http.MethodGet, Path: "/roles/{id}", Summary: "Get a role", Tags: []string{"settings"}, Security: sec()},
		func(ctx context.Context, in *idPath) (*struct{ Body admin.RoleDetail }, error) {
			if err := adminOnly(ctx); err != nil {
				return nil, err
			}
			r, err := d.Admin.GetRole(ctx, in.ID)
			if err != nil {
				return nil, adminErr(err)
			}
			return &struct{ Body admin.RoleDetail }{Body: *r}, nil
		})
	huma.Register(api, huma.Operation{OperationID: "update-role", Method: http.MethodPatch, Path: "/roles/{id}", Summary: "Update a role + its permissions", Tags: []string{"settings"}, Security: sec()},
		func(ctx context.Context, in *struct {
			ID   string `path:"id" format:"uuid"`
			Body struct {
				Name        string   `json:"name,omitempty"`
				Description string   `json:"description,omitempty"`
				Permissions []string `json:"permissions"`
			}
		}) (*struct{ Body admin.RoleDetail }, error) {
			if err := adminOnly(ctx); err != nil {
				return nil, err
			}
			r, err := d.Admin.UpdateRole(ctx, in.ID, in.Body.Name, in.Body.Description, in.Body.Permissions)
			if err != nil {
				return nil, adminErr(err)
			}
			return &struct{ Body admin.RoleDetail }{Body: *r}, nil
		})
	huma.Register(api, huma.Operation{OperationID: "delete-role", Method: http.MethodDelete, Path: "/roles/{id}", DefaultStatus: http.StatusNoContent, Summary: "Delete a role", Tags: []string{"settings"}, Security: sec()},
		func(ctx context.Context, in *idPath) (*struct{}, error) {
			if err := adminOnly(ctx); err != nil {
				return nil, err
			}
			return nil, adminErr(d.Admin.DeleteRole(ctx, in.ID))
		})

	// ---- Teams ----
	huma.Register(api, huma.Operation{OperationID: "get-team", Method: http.MethodGet, Path: "/teams/{id}", Summary: "Get a team", Tags: []string{"settings"}, Security: sec()},
		func(ctx context.Context, in *idPath) (*struct{ Body admin.TeamDetail }, error) {
			if err := adminOnly(ctx); err != nil {
				return nil, err
			}
			t, err := d.Admin.GetTeam(ctx, in.ID)
			if err != nil {
				return nil, adminErr(err)
			}
			return &struct{ Body admin.TeamDetail }{Body: *t}, nil
		})
	huma.Register(api, huma.Operation{OperationID: "update-team", Method: http.MethodPatch, Path: "/teams/{id}", Summary: "Update a team", Tags: []string{"settings"}, Security: sec()},
		func(ctx context.Context, in *struct {
			ID   string `path:"id" format:"uuid"`
			Body struct {
				Name        string `json:"name,omitempty"`
				Description string `json:"description,omitempty"`
				ChapterID   string `json:"chapter_id,omitempty"`
			}
		}) (*struct{ Body admin.TeamDetail }, error) {
			if err := adminOnly(ctx); err != nil {
				return nil, err
			}
			t, err := d.Admin.UpdateTeam(ctx, in.ID, in.Body.Name, in.Body.Description, in.Body.ChapterID)
			if err != nil {
				return nil, adminErr(err)
			}
			return &struct{ Body admin.TeamDetail }{Body: *t}, nil
		})
	huma.Register(api, huma.Operation{OperationID: "delete-team", Method: http.MethodDelete, Path: "/teams/{id}", DefaultStatus: http.StatusNoContent, Summary: "Delete a team", Tags: []string{"settings"}, Security: sec()},
		func(ctx context.Context, in *idPath) (*struct{}, error) {
			if err := adminOnly(ctx); err != nil {
				return nil, err
			}
			return nil, adminErr(d.Admin.DeleteTeam(ctx, in.ID))
		})
	huma.Register(api, huma.Operation{OperationID: "remove-team-member", Method: http.MethodDelete, Path: "/teams/{id}/members/{userId}", DefaultStatus: http.StatusNoContent, Summary: "Remove a team member", Tags: []string{"settings"}, Security: sec()},
		func(ctx context.Context, in *struct {
			ID     string `path:"id" format:"uuid"`
			UserID string `path:"userId" format:"uuid"`
		}) (*struct{}, error) {
			if err := adminOnly(ctx); err != nil {
				return nil, err
			}
			return nil, d.Admin.RemoveMember(ctx, in.ID, in.UserID)
		})

	// ---- Custom fields ----
	huma.Register(api, huma.Operation{OperationID: "get-custom-field", Method: http.MethodGet, Path: "/custom-fields/{id}", Summary: "Get a custom field", Tags: []string{"settings"}, Security: sec()},
		func(ctx context.Context, in *idPath) (*struct{ Body admin.FieldDetail }, error) {
			if err := adminOnly(ctx); err != nil {
				return nil, err
			}
			f, err := d.Admin.GetField(ctx, in.ID)
			if err != nil {
				return nil, adminErr(err)
			}
			return &struct{ Body admin.FieldDetail }{Body: *f}, nil
		})
	huma.Register(api, huma.Operation{OperationID: "update-custom-field", Method: http.MethodPatch, Path: "/custom-fields/{id}", Summary: "Update a custom field", Tags: []string{"settings"}, Security: sec()},
		func(ctx context.Context, in *struct {
			ID   string `path:"id" format:"uuid"`
			Body struct {
				Label      string   `json:"label,omitempty"`
				DataType   string   `json:"data_type,omitempty"`
				IsRequired bool     `json:"is_required"`
				IsActive   bool     `json:"is_active"`
				Options    []string `json:"options,omitempty"`
				Weight     int      `json:"weight,omitempty"`
			}
		}) (*struct{ Body admin.FieldDetail }, error) {
			if err := adminOnly(ctx); err != nil {
				return nil, err
			}
			f, err := d.Admin.UpdateField(ctx, in.ID, in.Body.Label, in.Body.DataType, in.Body.IsRequired, in.Body.IsActive, in.Body.Options, in.Body.Weight)
			if err != nil {
				return nil, adminErr(err)
			}
			return &struct{ Body admin.FieldDetail }{Body: *f}, nil
		})

	// ---- API keys ----
	huma.Register(api, huma.Operation{OperationID: "get-api-key", Method: http.MethodGet, Path: "/api-keys/{id}", Summary: "Get an API key", Tags: []string{"settings"}, Security: sec()},
		func(ctx context.Context, in *idPath) (*struct{ Body admin.KeyDetail }, error) {
			if err := adminOnly(ctx); err != nil {
				return nil, err
			}
			k, err := d.Admin.GetKey(ctx, in.ID)
			if err != nil {
				return nil, adminErr(err)
			}
			return &struct{ Body admin.KeyDetail }{Body: *k}, nil
		})
	huma.Register(api, huma.Operation{OperationID: "update-api-key", Method: http.MethodPatch, Path: "/api-keys/{id}", Summary: "Update an API key", Tags: []string{"settings"}, Security: sec()},
		func(ctx context.Context, in *struct {
			ID   string `path:"id" format:"uuid"`
			Body struct {
				Name        string   `json:"name,omitempty"`
				Permissions []string `json:"permissions"`
			}
		}) (*struct{ Body admin.KeyDetail }, error) {
			if err := adminOnly(ctx); err != nil {
				return nil, err
			}
			k, err := d.Admin.UpdateKey(ctx, in.ID, in.Body.Name, in.Body.Permissions)
			if err != nil {
				return nil, adminErr(err)
			}
			return &struct{ Body admin.KeyDetail }{Body: *k}, nil
		})

	// ---- Webhooks ----
	huma.Register(api, huma.Operation{OperationID: "get-webhook", Method: http.MethodGet, Path: "/webhooks/{id}", Summary: "Get a webhook", Tags: []string{"settings"}, Security: sec()},
		func(ctx context.Context, in *idPath) (*struct{ Body admin.WebhookDetail }, error) {
			if err := adminOnly(ctx); err != nil {
				return nil, err
			}
			w, err := d.Admin.GetWebhook(ctx, in.ID)
			if err != nil {
				return nil, adminErr(err)
			}
			return &struct{ Body admin.WebhookDetail }{Body: *w}, nil
		})
	huma.Register(api, huma.Operation{OperationID: "update-webhook", Method: http.MethodPatch, Path: "/webhooks/{id}", Summary: "Update a webhook", Tags: []string{"settings"}, Security: sec()},
		func(ctx context.Context, in *struct {
			ID   string `path:"id" format:"uuid"`
			Body struct {
				URL      string   `json:"url,omitempty"`
				Events   []string `json:"events"`
				IsActive bool     `json:"is_active"`
			}
		}) (*struct{ Body admin.WebhookDetail }, error) {
			if err := adminOnly(ctx); err != nil {
				return nil, err
			}
			w, err := d.Admin.UpdateWebhook(ctx, in.ID, in.Body.URL, in.Body.Events, in.Body.IsActive)
			if err != nil {
				return nil, adminErr(err)
			}
			return &struct{ Body admin.WebhookDetail }{Body: *w}, nil
		})

	// ---- Connectors ----
	huma.Register(api, huma.Operation{OperationID: "get-connector", Method: http.MethodGet, Path: "/connectors/{id}", Summary: "Get a connector", Tags: []string{"settings"}, Security: sec()},
		func(ctx context.Context, in *idPath) (*struct{ Body admin.ConnectorDetail }, error) {
			if err := adminOnly(ctx); err != nil {
				return nil, err
			}
			c, err := d.Admin.GetConnector(ctx, in.ID)
			if err != nil {
				return nil, adminErr(err)
			}
			return &struct{ Body admin.ConnectorDetail }{Body: *c}, nil
		})
	huma.Register(api, huma.Operation{OperationID: "update-connector", Method: http.MethodPatch, Path: "/connectors/{id}", Summary: "Update a connector", Tags: []string{"settings"}, Security: sec()},
		func(ctx context.Context, in *struct {
			ID   string `path:"id" format:"uuid"`
			Body struct {
				Name     string         `json:"name,omitempty"`
				Config   map[string]any `json:"config,omitempty"`
				IsActive bool           `json:"is_active"`
			}
		}) (*struct{ Body admin.ConnectorDetail }, error) {
			if err := adminOnly(ctx); err != nil {
				return nil, err
			}
			c, err := d.Admin.UpdateConnector(ctx, in.ID, in.Body.Name, in.Body.Config, in.Body.IsActive)
			if err != nil {
				return nil, adminErr(err)
			}
			return &struct{ Body admin.ConnectorDetail }{Body: *c}, nil
		})
	huma.Register(api, huma.Operation{OperationID: "delete-connector", Method: http.MethodDelete, Path: "/connectors/{id}", DefaultStatus: http.StatusNoContent, Summary: "Delete a connector", Tags: []string{"settings"}, Security: sec()},
		func(ctx context.Context, in *idPath) (*struct{}, error) {
			if err := adminOnly(ctx); err != nil {
				return nil, err
			}
			return nil, adminErr(d.Admin.DeleteConnector(ctx, in.ID))
		})

	// ---- Org settings + audit ----
	huma.Register(api, huma.Operation{OperationID: "get-org-settings", Method: http.MethodGet, Path: "/org-settings", Summary: "Get organization settings", Tags: []string{"settings"}, Security: sec()},
		func(ctx context.Context, _ *struct{}) (*struct{ Body admin.OrgSettings }, error) {
			// Readable by any authenticated staff: branding, currency, timezone, and
			// the module toggles drive the shared app shell (sidebar + route gating).
			// Writes (PUT) remain admin-only.
			if _, err := requirePrincipal(ctx); err != nil {
				return nil, err
			}
			o, err := d.Admin.GetOrg(ctx)
			if err != nil {
				return nil, err
			}
			return &struct{ Body admin.OrgSettings }{Body: *o}, nil
		})
	huma.Register(api, huma.Operation{OperationID: "update-org-settings", Method: http.MethodPut, Path: "/org-settings", Summary: "Update organization settings", Tags: []string{"settings"}, Security: sec()},
		func(ctx context.Context, in *struct{ Body admin.OrgSettings }) (*struct{ Body admin.OrgSettings }, error) {
			if err := adminOnly(ctx); err != nil {
				return nil, err
			}
			o, err := d.Admin.UpdateOrg(ctx, in.Body)
			if err != nil {
				return nil, err
			}
			return &struct{ Body admin.OrgSettings }{Body: *o}, nil
		})
	huma.Register(api, huma.Operation{OperationID: "audit-log", Method: http.MethodGet, Path: "/audit-log", Summary: "Recent admin activity", Tags: []string{"settings"}, Security: sec()},
		func(ctx context.Context, in *struct {
			Limit int `query:"limit"`
		}) (*struct{ Body []admin.AuditEntry }, error) {
			if err := adminOnly(ctx); err != nil {
				return nil, err
			}
			e, err := d.Admin.AuditLog(ctx, in.Limit)
			if err != nil {
				return nil, err
			}
			return &struct{ Body []admin.AuditEntry }{Body: e}, nil
		})
}
