package httpapi

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"time"

	"github.com/danielgtaylor/huma/v2"

	"gitlab.com/gmtech1/chonk/internal/domain/community"
	"gitlab.com/gmtech1/chonk/internal/domain/crmcore"
	"gitlab.com/gmtech1/chonk/internal/domain/events"
	"gitlab.com/gmtech1/chonk/internal/domain/fundraising"
	"gitlab.com/gmtech1/chonk/internal/domain/giftcards"
	"gitlab.com/gmtech1/chonk/internal/domain/membership"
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
		OperationID: "portal-stats", Method: http.MethodGet, Path: "/portal/stats",
		Summary: "My community dashboard stats", Tags: []string{"portal"}, Security: sec(),
	}, func(ctx context.Context, _ *struct{}) (*struct{ Body community.CommunityStats }, error) {
		contactID, err := d.portalContact(ctx)
		if err != nil {
			return nil, err
		}
		st, err := d.Community.Stats(ctx, contactID)
		if err != nil {
			return nil, err
		}
		return &struct{ Body community.CommunityStats }{Body: st}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "portal-get-dashboard", Method: http.MethodGet, Path: "/portal/dashboard",
		Summary: "My dashboard layout (widgets + accent)", Tags: []string{"portal"}, Security: sec(),
	}, func(ctx context.Context, _ *struct{}) (*struct{ Body community.DashboardConfig }, error) {
		contactID, err := d.portalContact(ctx)
		if err != nil {
			return nil, err
		}
		cfg, err := d.Community.GetDashboard(ctx, contactID)
		if err != nil {
			return nil, err
		}
		return &struct{ Body community.DashboardConfig }{Body: cfg}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "portal-save-dashboard", Method: http.MethodPut, Path: "/portal/dashboard",
		Summary: "Save my dashboard layout", Tags: []string{"portal"}, Security: sec(),
	}, func(ctx context.Context, in *struct{ Body community.DashboardConfig }) (*struct{ Body community.DashboardConfig }, error) {
		contactID, err := d.portalContact(ctx)
		if err != nil {
			return nil, err
		}
		cfg, err := d.Community.SaveDashboard(ctx, contactID, in.Body)
		if err != nil {
			return nil, err
		}
		return &struct{ Body community.DashboardConfig }{Body: cfg}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "portal-get-profile", Method: http.MethodGet, Path: "/portal/profile",
		Summary: "My public-profile settings", Tags: []string{"portal"}, Security: sec(),
	}, func(ctx context.Context, _ *struct{}) (*struct{ Body community.ProfileSettings }, error) {
		contactID, err := d.portalContact(ctx)
		if err != nil {
			return nil, err
		}
		p, err := d.Community.GetMyProfile(ctx, contactID)
		if err != nil {
			return nil, err
		}
		return &struct{ Body community.ProfileSettings }{Body: p}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "portal-update-profile", Method: http.MethodPut, Path: "/portal/profile",
		Summary: "Update my public-profile settings", Tags: []string{"portal"}, Security: sec(),
	}, func(ctx context.Context, in *struct{ Body community.ProfileSettings }) (*struct{ Body community.ProfileSettings }, error) {
		contactID, err := d.portalContact(ctx)
		if err != nil {
			return nil, err
		}
		p, err := d.Community.UpsertMyProfile(ctx, contactID, in.Body)
		if err != nil {
			return nil, err
		}
		return &struct{ Body community.ProfileSettings }{Body: p}, nil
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
		OperationID: "portal-recurring", Method: http.MethodGet, Path: "/portal/recurring",
		Summary: "My recurring gifts", Tags: []string{"portal"}, Security: sec(),
	}, func(ctx context.Context, _ *struct{}) (*struct{ Body []fundraising.RecurringPlan }, error) {
		contactID, err := d.portalContact(ctx)
		if err != nil {
			return nil, err
		}
		p, err := d.Fundraising.ListRecurring(ctx, contactID)
		if err != nil {
			return nil, err
		}
		return &struct{ Body []fundraising.RecurringPlan }{Body: p}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "portal-cancel-recurring", Method: http.MethodPost, Path: "/portal/recurring/{id}/cancel",
		Summary: "Cancel one of my recurring gifts", Tags: []string{"portal"}, Security: sec(),
	}, func(ctx context.Context, in *struct {
		ID string `path:"id" format:"uuid"`
	}) (*struct{ Body fundraising.RecurringPlan }, error) {
		contactID, err := d.portalContact(ctx)
		if err != nil {
			return nil, err
		}
		// Ownership check: the plan must belong to the calling constituent.
		plans, err := d.Fundraising.ListRecurring(ctx, contactID)
		if err != nil {
			return nil, err
		}
		owned := false
		for _, p := range plans {
			if p.ID == in.ID {
				owned = true
				break
			}
		}
		if !owned {
			return nil, huma.Error404NotFound("recurring plan not found")
		}
		cancelled := "cancelled"
		p, err := d.Fundraising.UpdateRecurringPlan(ctx, in.ID, fundraising.RecurringUpdateInput{Status: &cancelled})
		if err != nil {
			return nil, err
		}
		return &struct{ Body fundraising.RecurringPlan }{Body: *p}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "portal-gift-cards", Method: http.MethodGet, Path: "/portal/gift-cards",
		Summary: "My gift cards", Tags: []string{"portal"}, Security: sec(),
	}, func(ctx context.Context, _ *struct{}) (*struct{ Body []giftcards.GiftCard }, error) {
		contactID, err := d.portalContact(ctx)
		if err != nil {
			return nil, err
		}
		cs, err := d.GiftCards.ForRecipient(ctx, contactID)
		if err != nil {
			return nil, err
		}
		return &struct{ Body []giftcards.GiftCard }{Body: cs}, nil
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
		OperationID: "portal-get-preferences", Method: http.MethodGet, Path: "/portal/preferences",
		Summary: "My communication preferences", Tags: []string{"portal"}, Security: sec(),
	}, func(ctx context.Context, _ *struct{}) (*struct{ Body []map[string]any }, error) {
		contactID, err := d.portalContact(ctx)
		if err != nil {
			return nil, err
		}
		p, err := d.Comms.Preferences(ctx, contactID)
		if err != nil {
			return nil, err
		}
		return &struct{ Body []map[string]any }{Body: p}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "portal-set-preference", Method: http.MethodPost, Path: "/portal/preferences", DefaultStatus: http.StatusNoContent,
		Summary: "Update one of my communication preferences", Tags: []string{"portal"}, Security: sec(),
	}, func(ctx context.Context, in *struct {
		Body struct {
			Topic      string `json:"topic,omitempty"`
			Channel    string `json:"channel,omitempty"`
			Subscribed bool   `json:"subscribed"`
		}
	}) (*struct{}, error) {
		contactID, err := d.portalContact(ctx)
		if err != nil {
			return nil, err
		}
		return nil, d.Comms.SetPreference(ctx, contactID, in.Body.Topic, in.Body.Channel, in.Body.Subscribed)
	})

	huma.Register(api, huma.Operation{
		OperationID: "portal-registrations", Method: http.MethodGet, Path: "/portal/registrations",
		Summary: "My event registrations (self + family)", Tags: []string{"portal"}, Security: sec(),
	}, func(ctx context.Context, _ *struct{}) (*struct{ Body []events.Registration }, error) {
		contactID, err := d.portalContact(ctx)
		if err != nil {
			return nil, err
		}
		r, err := d.Events.ForMember(ctx, contactID)
		if err != nil {
			return nil, err
		}
		return &struct{ Body []events.Registration }{Body: r}, nil
	})

	// Browse upcoming events + which ones I'm already registered for.
	huma.Register(api, huma.Operation{
		OperationID: "portal-events", Method: http.MethodGet, Path: "/portal/events",
		Summary: "Upcoming events + my registration status", Tags: []string{"portal"}, Security: sec(),
	}, func(ctx context.Context, _ *struct{}) (*struct{ Body PortalEvents }, error) {
		contactID, err := d.portalContact(ctx)
		if err != nil {
			return nil, err
		}
		evs, err := d.Events.ListUpcoming(ctx)
		if err != nil {
			return nil, err
		}
		regs, err := d.Events.ForMember(ctx, contactID)
		if err != nil {
			return nil, err
		}
		mine := map[string]string{}
		for _, r := range regs {
			if r.Status != "cancelled" {
				mine[r.EventID] = r.Status
			}
		}
		return &struct{ Body PortalEvents }{Body: PortalEvents{Events: evs, Registered: mine}}, nil
	})

	// Self-service cancellation of one of my own event registrations.
	huma.Register(api, huma.Operation{
		OperationID: "portal-cancel-registration", Method: http.MethodDelete, Path: "/portal/registrations/{id}", DefaultStatus: http.StatusNoContent,
		Summary: "Cancel one of my event registrations", Tags: []string{"portal"}, Security: sec(),
	}, func(ctx context.Context, in *struct {
		ID string `path:"id" format:"uuid"`
	}) (*struct{}, error) {
		contactID, err := d.portalContact(ctx)
		if err != nil {
			return nil, err
		}
		// Ownership check: the registration must belong to the calling constituent.
		regs, err := d.Events.ForContact(ctx, contactID)
		if err != nil {
			return nil, err
		}
		owned := false
		for _, r := range regs {
			if r.ID == in.ID {
				owned = true
				break
			}
		}
		if !owned {
			return nil, huma.Error404NotFound("registration not found")
		}
		if err := d.Events.Cancel(ctx, in.ID); err != nil {
			return nil, eventsErr(err)
		}
		return nil, nil
	})

	// Register the signed-in member OR one of their family members for an event.
	// The attendee (contact_id) may be the member themselves or a family member;
	// the member is always recorded as registered_by and is the payer for paid
	// events. Pass method/token through so paid events actually charge; omit method
	// for free events (amount 0) so nothing is charged.
	huma.Register(api, huma.Operation{
		OperationID: "portal-event-register", Method: http.MethodPost, Path: "/portal/events/{id}/register",
		Summary: "Register me (or a family member) for an event", Tags: []string{"portal"}, Security: sec(),
	}, func(ctx context.Context, in *struct {
		ID   string `path:"id" format:"uuid"`
		Body struct {
			AttendeeContactID string          `json:"attendee_contact_id,omitempty"` // empty = self
			PriceID           string          `json:"price_id,omitempty"`
			OccurrenceID      string          `json:"occurrence_id,omitempty"`
			Method            string          `json:"method,omitempty"` // e.g. "card"; omit for free events
			Token             string          `json:"token,omitempty"`  // payment token from the client
			Answers           json.RawMessage `json:"answers,omitempty"`
		}
	}) (*struct{ Body events.Registration }, error) {
		memberID, err := d.portalContact(ctx)
		if err != nil {
			return nil, err
		}

		// Resolve the attendee. Default is self; a family member must be the member
		// or appear in the member's active family list — a member may NEVER register
		// an arbitrary contact.
		attendee := in.Body.AttendeeContactID
		if attendee == "" {
			attendee = memberID
		}
		if attendee != memberID {
			fam, err := d.Core.ListFamily(ctx, memberID)
			if err != nil {
				return nil, err
			}
			allowed := false
			for _, m := range fam {
				if m.ContactID == attendee {
					allowed = true
					break
				}
			}
			if !allowed {
				return nil, huma.Error403Forbidden("you can only register yourself or a family member")
			}
		}

		// Duplicate check is per (event, attendee), not per member.
		if already, err := d.Events.IsRegistered(ctx, in.ID, attendee); err != nil {
			return nil, err
		} else if already {
			return nil, huma.Error409Conflict("this attendee is already registered for this event")
		}

		reg, err := d.Events.Register(ctx, events.RegisterInput{
			ContactID: attendee, RegisteredBy: memberID, EventID: in.ID,
			OccurrenceID: in.Body.OccurrenceID, PriceID: in.Body.PriceID,
			Method: in.Body.Method, Token: in.Body.Token, Answers: in.Body.Answers, Source: "portal",
		}, "")
		if err != nil {
			return nil, eventsErr(err)
		}
		return &struct{ Body events.Registration }{Body: *reg}, nil
	})

	// ---- Family / household management ----

	huma.Register(api, huma.Operation{
		OperationID: "portal-family", Method: http.MethodGet, Path: "/portal/family",
		Summary: "My family members", Tags: []string{"portal"}, Security: sec(),
	}, func(ctx context.Context, _ *struct{}) (*struct{ Body []crmcore.FamilyMember }, error) {
		memberID, err := d.portalContact(ctx)
		if err != nil {
			return nil, err
		}
		fam, err := d.Core.ListFamily(ctx, memberID)
		if err != nil {
			return nil, err
		}
		return &struct{ Body []crmcore.FamilyMember }{Body: fam}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "portal-add-family", Method: http.MethodPost, Path: "/portal/family",
		Summary: "Add a family member", Tags: []string{"portal"}, Security: sec(),
	}, func(ctx context.Context, in *struct {
		Body struct {
			FirstName    string     `json:"first_name,omitempty"`
			LastName     string     `json:"last_name,omitempty"`
			BirthDate    *time.Time `json:"birth_date,omitempty"`
			IsMinor      bool       `json:"is_minor,omitempty"`
			Relationship string     `json:"relationship,omitempty"` // Parent of | Guardian of | Spouse of (default Parent of)
		}
	}) (*struct{ Body crmcore.FamilyMember }, error) {
		memberID, err := d.portalContact(ctx)
		if err != nil {
			return nil, err
		}
		m, err := d.Core.AddFamilyMember(ctx, memberID, crmcore.FamilyMemberInput{
			FirstName: in.Body.FirstName, LastName: in.Body.LastName, BirthDate: in.Body.BirthDate,
			IsMinor: in.Body.IsMinor, Relationship: in.Body.Relationship,
		})
		if err != nil {
			return nil, familyErr(err)
		}
		return &struct{ Body crmcore.FamilyMember }{Body: *m}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "portal-remove-family", Method: http.MethodDelete, Path: "/portal/family/{contactId}", DefaultStatus: http.StatusNoContent,
		Summary: "Remove a family member", Tags: []string{"portal"}, Security: sec(),
	}, func(ctx context.Context, in *struct {
		ContactID string `path:"contactId" format:"uuid"`
	}) (*struct{}, error) {
		memberID, err := d.portalContact(ctx)
		if err != nil {
			return nil, err
		}
		if err := d.Core.RemoveFamilyMember(ctx, memberID, in.ContactID); err != nil {
			return nil, familyErr(err)
		}
		return nil, nil
	})
}

// familyErr maps crmcore family errors: not-found → 404, validation → 422.
func familyErr(err error) error {
	var ve *crmcore.ValidationError
	switch {
	case errors.Is(err, crmcore.ErrNotFound):
		return huma.Error404NotFound("not found")
	case errors.As(err, &ve):
		return huma.Error422UnprocessableEntity(ve.Msg)
	default:
		return err
	}
}

// PortalEvents is the member-portal events browse payload: upcoming events plus a
// map of event id → my current registration status.
type PortalEvents struct {
	Events     []events.Event    `json:"events"`
	Registered map[string]string `json:"registered"`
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
