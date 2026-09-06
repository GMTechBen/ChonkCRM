package httpapi

import (
	"context"
	"net/http"
	"time"

	"github.com/danielgtaylor/huma/v2"

	"gitlab.com/gmtech1/opencrm/internal/domain/community"
)

// registerAccess exposes staff management of ad-hoc access grants and the catalog
// of gate-able audiences (used by the content audience picker). Grants are part of
// a contact's access profile, so they reuse the contacts.read|write permissions.
func registerAccess(api huma.API, d Deps) {
	huma.Register(api, huma.Operation{
		OperationID: "list-audiences", Method: http.MethodGet, Path: "/audiences",
		Summary: "List gate-able audiences (for content authoring)", Tags: []string{"access"}, Security: sec(),
	}, func(ctx context.Context, _ *struct{}) (*struct{ Body []community.Audience }, error) {
		if _, err := requirePermission(ctx, "contacts.read"); err != nil {
			return nil, err
		}
		a, err := d.Community.Audiences(ctx)
		if err != nil {
			return nil, err
		}
		return &struct{ Body []community.Audience }{Body: a}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "list-access-grants", Method: http.MethodGet, Path: "/contacts/{id}/access-grants",
		Summary: "A contact's explicit access grants", Tags: []string{"access"}, Security: sec(),
	}, func(ctx context.Context, in *ContactIDPath) (*struct{ Body []community.AccessGrant }, error) {
		if _, err := requirePermission(ctx, "contacts.read"); err != nil {
			return nil, err
		}
		g, err := d.Community.ListGrants(ctx, in.ID)
		if err != nil {
			return nil, err
		}
		return &struct{ Body []community.AccessGrant }{Body: g}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "add-access-grant", Method: http.MethodPost, Path: "/contacts/{id}/access-grants",
		Summary: "Grant a contact an ad-hoc entitlement", Tags: []string{"access"}, Security: sec(),
	}, func(ctx context.Context, in *struct {
		ContactIDPath
		Body accessGrantBody
	}) (*struct{ Body community.AccessGrant }, error) {
		p, err := requirePermission(ctx, "contacts.write")
		if err != nil {
			return nil, err
		}
		if in.Body.Entitlement == "" {
			return nil, huma.Error422UnprocessableEntity("entitlement is required")
		}
		var expires *time.Time
		if in.Body.ExpiresAt != "" {
			t, perr := time.Parse(time.RFC3339, in.Body.ExpiresAt)
			if perr != nil {
				return nil, huma.Error422UnprocessableEntity("expires_at must be RFC3339")
			}
			expires = &t
		}
		g, err := d.Community.AddGrant(ctx, in.ID, in.Body.Entitlement, in.Body.Note, p.SubjectID, expires)
		if err != nil {
			return nil, err
		}
		return &struct{ Body community.AccessGrant }{Body: g}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "revoke-access-grant", Method: http.MethodDelete, Path: "/access-grants/{id}",
		Summary: "Revoke an access grant", Tags: []string{"access"}, Security: sec(),
	}, func(ctx context.Context, in *struct {
		ID string `path:"id"`
	}) (*struct{}, error) {
		if _, err := requirePermission(ctx, "contacts.write"); err != nil {
			return nil, err
		}
		if err := d.Community.RevokeGrant(ctx, in.ID); err != nil {
			return nil, err
		}
		return &struct{}{}, nil
	})
}

// accessGrantBody is the create-grant request payload.
type accessGrantBody struct {
	Entitlement string `json:"entitlement" doc:"e.g. board, youth-camp, volunteer"`
	Note        string `json:"note,omitempty"`
	ExpiresAt   string `json:"expires_at,omitempty" doc:"RFC3339; omit for no expiry"`
}
