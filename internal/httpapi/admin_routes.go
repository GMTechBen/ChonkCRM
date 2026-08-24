package httpapi

import (
	"context"
	"net/http"

	"github.com/danielgtaylor/huma/v2"
)

// registerAdmin adds the read/CRUD endpoints the settings hub needs that weren't
// covered elsewhere: user/role/team listings, connector listing, and custom-field
// definitions. Reads go straight to the pool — these are admin-only management views.
func registerAdmin(api huma.API, d Deps) {
	type UserRow struct {
		ID          string   `json:"id"`
		Email       string   `json:"email"`
		DisplayName string   `json:"display_name"`
		IsActive    bool     `json:"is_active"`
		Roles       []string `json:"roles"`
	}
	huma.Register(api, huma.Operation{OperationID: "list-users", Method: http.MethodGet, Path: "/users",
		Summary: "List staff users with their roles", Tags: []string{"admin"}, Security: sec()},
		func(ctx context.Context, _ *struct{}) (*struct{ Body []UserRow }, error) {
			if _, err := requirePermission(ctx, "admin"); err != nil {
				return nil, err
			}
			rows, err := d.DB.Query(ctx, `
				SELECT u.id::text, u.email, u.display_name, u.is_active,
				       COALESCE(array_remove(array_agg(r.name), NULL), '{}')
				FROM users u
				LEFT JOIN role_assignments ra ON ra.user_id = u.id
				LEFT JOIN roles r ON r.id = ra.role_id
				GROUP BY u.id ORDER BY u.created_at`)
			if err != nil {
				return nil, err
			}
			defer rows.Close()
			out := []UserRow{}
			for rows.Next() {
				var u UserRow
				if err := rows.Scan(&u.ID, &u.Email, &u.DisplayName, &u.IsActive, &u.Roles); err != nil {
					return nil, err
				}
				out = append(out, u)
			}
			return &struct{ Body []UserRow }{Body: out}, nil
		})

	type RoleRow struct {
		ID          string   `json:"id"`
		Name        string   `json:"name"`
		Description string   `json:"description"`
		IsSystem    bool     `json:"is_system"`
		Permissions []string `json:"permissions"`
	}
	huma.Register(api, huma.Operation{OperationID: "list-roles", Method: http.MethodGet, Path: "/roles",
		Summary: "List roles with their permissions", Tags: []string{"admin"}, Security: sec()},
		func(ctx context.Context, _ *struct{}) (*struct{ Body []RoleRow }, error) {
			if _, err := requirePermission(ctx, "admin"); err != nil {
				return nil, err
			}
			rows, err := d.DB.Query(ctx, `
				SELECT r.id::text, r.name, COALESCE(r.description,''), r.is_system,
				       COALESCE(array_remove(array_agg(p.key), NULL), '{}')
				FROM roles r
				LEFT JOIN role_permissions rp ON rp.role_id = r.id
				LEFT JOIN permissions p ON p.id = rp.permission_id
				GROUP BY r.id ORDER BY r.name`)
			if err != nil {
				return nil, err
			}
			defer rows.Close()
			out := []RoleRow{}
			for rows.Next() {
				var r RoleRow
				if err := rows.Scan(&r.ID, &r.Name, &r.Description, &r.IsSystem, &r.Permissions); err != nil {
					return nil, err
				}
				out = append(out, r)
			}
			return &struct{ Body []RoleRow }{Body: out}, nil
		})

	type TeamRow struct {
		ID          string  `json:"id"`
		Name        string  `json:"name"`
		Description string  `json:"description"`
		ChapterID   *string `json:"chapter_id,omitempty"`
		Members     int64   `json:"members"`
	}
	huma.Register(api, huma.Operation{OperationID: "list-teams", Method: http.MethodGet, Path: "/teams",
		Summary: "List teams", Tags: []string{"admin"}, Security: sec()},
		func(ctx context.Context, _ *struct{}) (*struct{ Body []TeamRow }, error) {
			if _, err := requirePermission(ctx, "admin"); err != nil {
				return nil, err
			}
			rows, err := d.DB.Query(ctx, `
				SELECT t.id::text, t.name, COALESCE(t.description,''), t.chapter_id::text,
				       (SELECT count(*) FROM team_members tm WHERE tm.team_id = t.id)
				FROM teams t ORDER BY t.name`)
			if err != nil {
				return nil, err
			}
			defer rows.Close()
			out := []TeamRow{}
			for rows.Next() {
				var t TeamRow
				if err := rows.Scan(&t.ID, &t.Name, &t.Description, &t.ChapterID, &t.Members); err != nil {
					return nil, err
				}
				out = append(out, t)
			}
			return &struct{ Body []TeamRow }{Body: out}, nil
		})

	huma.Register(api, huma.Operation{OperationID: "list-connectors", Method: http.MethodGet, Path: "/connectors",
		Summary: "List configured connectors", Tags: []string{"admin"}, Security: sec()},
		func(ctx context.Context, _ *struct{}) (*struct{ Body []connectorRow }, error) {
			if _, err := requirePermission(ctx, "admin"); err != nil {
				return nil, err
			}
			list, err := d.Connectors.List(ctx)
			if err != nil {
				return nil, err
			}
			out := make([]connectorRow, 0, len(list))
			for _, c := range list {
				out = append(out, connectorRow{ID: c.ID, Name: c.Name, Kind: c.Kind, IsActive: c.IsActive})
			}
			return &struct{ Body []connectorRow }{Body: out}, nil
		})

	// ---- Custom field definitions ----
	type CustomField struct {
		ID         string `json:"id"`
		EntityType string `json:"entity_type"`
		FieldGroup string `json:"field_group"`
		Key        string `json:"key"`
		Label      string `json:"label"`
		DataType   string `json:"data_type"`
		IsRequired bool   `json:"is_required"`
		IsActive   bool   `json:"is_active"`
	}
	huma.Register(api, huma.Operation{OperationID: "list-custom-fields", Method: http.MethodGet, Path: "/custom-fields",
		Summary: "List custom field definitions", Tags: []string{"admin"}, Security: sec()},
		func(ctx context.Context, in *struct {
			EntityType string `query:"entity_type"`
		}) (*struct{ Body []CustomField }, error) {
			if _, err := requirePermission(ctx, "admin"); err != nil {
				return nil, err
			}
			rows, err := d.DB.Query(ctx, `
				SELECT id::text, entity_type, field_group, key, label, data_type, is_required, is_active
				FROM custom_field_defs
				WHERE ($1='' OR entity_type=$1)
				ORDER BY entity_type, weight, label`, in.EntityType)
			if err != nil {
				return nil, err
			}
			defer rows.Close()
			out := []CustomField{}
			for rows.Next() {
				var c CustomField
				if err := rows.Scan(&c.ID, &c.EntityType, &c.FieldGroup, &c.Key, &c.Label, &c.DataType, &c.IsRequired, &c.IsActive); err != nil {
					return nil, err
				}
				out = append(out, c)
			}
			return &struct{ Body []CustomField }{Body: out}, nil
		})

	huma.Register(api, huma.Operation{OperationID: "create-custom-field", Method: http.MethodPost, Path: "/custom-fields",
		Summary: "Define a custom field", Tags: []string{"admin"}, Security: sec()},
		func(ctx context.Context, in *struct {
			Body struct {
				EntityType string `json:"entity_type" enum:"contact,organization,order,event,membership"`
				Key        string `json:"key"`
				Label      string `json:"label"`
				DataType   string `json:"data_type" enum:"text,number,date,boolean,select"`
				FieldGroup string `json:"field_group,omitempty"`
				IsRequired bool   `json:"is_required,omitempty"`
			}
		}) (*struct{ Body CustomField }, error) {
			if _, err := requirePermission(ctx, "admin"); err != nil {
				return nil, err
			}
			c := CustomField{EntityType: in.Body.EntityType, Key: in.Body.Key, Label: in.Body.Label,
				DataType: in.Body.DataType, FieldGroup: in.Body.FieldGroup, IsRequired: in.Body.IsRequired, IsActive: true}
			err := d.DB.QueryRow(ctx, `
				INSERT INTO custom_field_defs (entity_type, field_group, key, label, data_type, is_required)
				VALUES ($1, NULLIF($2,''), $3, $4, $5, $6) RETURNING id::text`,
				c.EntityType, c.FieldGroup, c.Key, c.Label, c.DataType, c.IsRequired).Scan(&c.ID)
			if err != nil {
				return nil, err
			}
			return &struct{ Body CustomField }{Body: c}, nil
		})

	huma.Register(api, huma.Operation{OperationID: "delete-custom-field", Method: http.MethodDelete, Path: "/custom-fields/{id}",
		Summary: "Delete a custom field definition", Tags: []string{"admin"}, DefaultStatus: http.StatusNoContent, Security: sec()},
		func(ctx context.Context, in *struct {
			ID string `path:"id" format:"uuid"`
		}) (*struct{}, error) {
			if _, err := requirePermission(ctx, "admin"); err != nil {
				return nil, err
			}
			if _, err := d.DB.Exec(ctx, `DELETE FROM custom_field_defs WHERE id=$1`, in.ID); err != nil {
				return nil, err
			}
			return nil, nil
		})
}

type connectorRow struct {
	ID       string `json:"id"`
	Name     string `json:"name"`
	Kind     string `json:"kind"`
	IsActive bool   `json:"is_active"`
}
