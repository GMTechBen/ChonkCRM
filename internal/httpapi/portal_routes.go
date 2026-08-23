package httpapi

import (
	"context"
	"net/http"

	"github.com/danielgtaylor/huma/v2"

	"gitlab.com/gmtech1/opencrm/internal/domain/events"
	"gitlab.com/gmtech1/opencrm/internal/domain/fundraising"
	"gitlab.com/gmtech1/opencrm/internal/domain/membership"
)

// registerPortal exposes constituent-facing self-service endpoints. All require
// a constituent JWT (kind=constituent) and only ever return the caller's own data.
func registerPortal(api huma.API, d Deps) {
	huma.Register(api, huma.Operation{
		OperationID: "portal-me", Method: http.MethodGet, Path: "/portal/me",
		Summary: "Current constituent profile + entitlements", Tags: []string{"portal"}, Security: sec(),
	}, func(ctx context.Context, _ *struct{}) (*struct {
		Body struct {
			ContactID    string   `json:"contact_id"`
			Name         string   `json:"name"`
			Email        string   `json:"email"`
			Entitlements []string `json:"entitlements"`
		}
	}, error) {
		p, err := requireConstituent(ctx)
		if err != nil {
			return nil, err
		}
		contactID, name, email, err := d.Constituent.Profile(ctx, p.SubjectID)
		if err != nil {
			return nil, huma.Error404NotFound("constituent not found")
		}
		ents, err := d.Constituent.Entitlements(ctx, contactID)
		if err != nil {
			return nil, err
		}
		out := &struct {
			Body struct {
				ContactID    string   `json:"contact_id"`
				Name         string   `json:"name"`
				Email        string   `json:"email"`
				Entitlements []string `json:"entitlements"`
			}
		}{}
		out.Body.ContactID = contactID
		out.Body.Name = name
		out.Body.Email = email
		out.Body.Entitlements = ents
		return out, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "portal-entitlements", Method: http.MethodGet, Path: "/portal/entitlements",
		Summary: "Current constituent entitlements (for content gating)", Tags: []string{"portal"}, Security: sec(),
	}, func(ctx context.Context, _ *struct{}) (*struct {
		Body struct {
			Entitlements []string `json:"entitlements"`
			Active       bool     `json:"active"`
		}
	}, error) {
		p, err := requireConstituent(ctx)
		if err != nil {
			return nil, err
		}
		contactID, err := d.Constituent.ContactID(ctx, p.SubjectID)
		if err != nil {
			return nil, huma.Error404NotFound("constituent not found")
		}
		ents, err := d.Constituent.Entitlements(ctx, contactID)
		if err != nil {
			return nil, err
		}
		out := &struct {
			Body struct {
				Entitlements []string `json:"entitlements"`
				Active       bool     `json:"active"`
			}
		}{}
		out.Body.Entitlements = ents
		out.Body.Active = len(ents) > 0
		return out, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "portal-giving", Method: http.MethodGet, Path: "/portal/giving",
		Summary: "My giving history", Tags: []string{"portal"}, Security: sec(),
	}, func(ctx context.Context, _ *struct{}) (*struct{ Body []fundraising.Order }, error) {
		contactID, err := d.portalContact(ctx)
		if err != nil {
			return nil, err
		}
		o, err := d.Fundraising.GivingHistory(ctx, contactID)
		if err != nil {
			return nil, err
		}
		return &struct{ Body []fundraising.Order }{Body: o}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "portal-memberships", Method: http.MethodGet, Path: "/portal/memberships",
		Summary: "My memberships", Tags: []string{"portal"}, Security: sec(),
	}, func(ctx context.Context, _ *struct{}) (*struct{ Body []membership.Membership }, error) {
		contactID, err := d.portalContact(ctx)
		if err != nil {
			return nil, err
		}
		m, err := d.Membership.ForContact(ctx, contactID)
		if err != nil {
			return nil, err
		}
		return &struct{ Body []membership.Membership }{Body: m}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "portal-registrations", Method: http.MethodGet, Path: "/portal/registrations",
		Summary: "My event registrations", Tags: []string{"portal"}, Security: sec(),
	}, func(ctx context.Context, _ *struct{}) (*struct{ Body []events.Registration }, error) {
		contactID, err := d.portalContact(ctx)
		if err != nil {
			return nil, err
		}
		r, err := d.Events.ForContact(ctx, contactID)
		if err != nil {
			return nil, err
		}
		return &struct{ Body []events.Registration }{Body: r}, nil
	})
}

// portalContact resolves the calling constituent to their contact id.
func (d Deps) portalContact(ctx context.Context) (string, error) {
	p, err := requireConstituent(ctx)
	if err != nil {
		return "", err
	}
	contactID, err := d.Constituent.ContactID(ctx, p.SubjectID)
	if err != nil {
		return "", huma.Error404NotFound("constituent not found")
	}
	return contactID, nil
}
