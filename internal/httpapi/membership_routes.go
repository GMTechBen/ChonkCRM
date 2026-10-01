package httpapi

import (
	"context"
	"errors"
	"net/http"

	"github.com/danielgtaylor/huma/v2"

	"gitlab.com/gmtech1/opencrm/internal/domain/membership"
	"gitlab.com/gmtech1/opencrm/internal/platform/captcha"
)

func registerMemberships(api huma.API, d Deps) {
	huma.Register(api, huma.Operation{
		OperationID: "create-membership-type", Method: http.MethodPost, Path: "/membership-types",
		Summary: "Create a membership type", Tags: []string{"memberships"}, Security: sec(),
	}, func(ctx context.Context, in *struct {
		Body struct {
			Name             string  `json:"name"`
			Tier             *string `json:"tier,omitempty"`
			Description      *string `json:"description,omitempty"`
			PriceCents       int64   `json:"price_cents,omitempty"`
			DurationUnit     string  `json:"duration_unit,omitempty" enum:"month,year,lifetime"`
			DurationInterval int     `json:"duration_interval,omitempty"`
			AutoRenewDefault bool    `json:"auto_renew_default,omitempty"`
			GraceDays        int     `json:"grace_days,omitempty"`
			DefaultFundID    *string `json:"default_fund_id,omitempty"`
		}
	}) (*struct{ Body membership.MembershipType }, error) {
		if _, err := requirePermission(ctx, "memberships.write"); err != nil {
			return nil, err
		}
		t, err := d.Membership.CreateType(ctx, membership.MembershipType{
			Name: in.Body.Name, Tier: in.Body.Tier, Description: in.Body.Description,
			PriceCents: in.Body.PriceCents, DurationUnit: in.Body.DurationUnit,
			DurationInterval: in.Body.DurationInterval, AutoRenewDefault: in.Body.AutoRenewDefault,
			GraceDays: in.Body.GraceDays, DefaultFundID: in.Body.DefaultFundID,
		})
		if err != nil {
			return nil, err
		}
		return &struct{ Body membership.MembershipType }{Body: *t}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "update-membership-type", Method: http.MethodPatch, Path: "/membership-types/{id}",
		Summary: "Update a membership type", Tags: []string{"memberships"}, Security: sec(),
	}, func(ctx context.Context, in *struct {
		ID   string `path:"id" format:"uuid"`
		Body struct {
			Name             string  `json:"name,omitempty"`
			Tier             *string `json:"tier,omitempty"`
			Description      *string `json:"description,omitempty"`
			PriceCents       int64   `json:"price_cents,omitempty"`
			DurationUnit     string  `json:"duration_unit,omitempty" enum:"month,year,lifetime"`
			DurationInterval int     `json:"duration_interval,omitempty"`
			AutoRenewDefault bool    `json:"auto_renew_default,omitempty"`
			GraceDays        int     `json:"grace_days,omitempty"`
			DefaultFundID    *string `json:"default_fund_id,omitempty"`
			IsActive         bool    `json:"is_active,omitempty"`
		}
	}) (*struct{ Body membership.MembershipType }, error) {
		if _, err := requirePermission(ctx, "memberships.write"); err != nil {
			return nil, err
		}
		t, err := d.Membership.UpdateType(ctx, membership.MembershipType{
			ID: in.ID, Name: in.Body.Name, Tier: in.Body.Tier, Description: in.Body.Description,
			PriceCents: in.Body.PriceCents, DurationUnit: in.Body.DurationUnit,
			DurationInterval: in.Body.DurationInterval, AutoRenewDefault: in.Body.AutoRenewDefault,
			GraceDays: in.Body.GraceDays, DefaultFundID: in.Body.DefaultFundID, IsActive: in.Body.IsActive,
		})
		if err != nil {
			return nil, membershipErr(err)
		}
		_ = Audit(ctx, d.DB, "update", "membership_types", t.ID, nil)
		return &struct{ Body membership.MembershipType }{Body: *t}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "list-membership-types", Method: http.MethodGet, Path: "/membership-types",
		Summary: "List membership types", Tags: []string{"memberships"}, Security: sec(),
	}, func(ctx context.Context, _ *struct{}) (*struct{ Body []membership.MembershipType }, error) {
		if _, err := requirePermission(ctx, "memberships.read"); err != nil {
			return nil, err
		}
		t, err := d.Membership.ListTypes(ctx)
		if err != nil {
			return nil, err
		}
		return &struct{ Body []membership.MembershipType }{Body: t}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "join-membership", Method: http.MethodPost, Path: "/memberships",
		Summary: "Enroll a contact in a membership", Tags: []string{"memberships"}, Security: sec(),
	}, func(ctx context.Context, in *struct{ Body membership.JoinInput }) (*struct{ Body membership.Membership }, error) {
		p, err := requirePermission(ctx, "memberships.write")
		if err != nil {
			return nil, err
		}
		m, err := d.Membership.Join(ctx, in.Body, p.SubjectID)
		if err != nil {
			return nil, membershipErr(err)
		}
		_ = Audit(ctx, d.DB, "create", "memberships", m.ID, nil)
		if d.Bus != nil {
			d.Bus.Publish(ctx, "membership.created", map[string]any{
				"contact_id": m.ContactID, "membership_id": m.ID, "type": m.TypeName,
			})
		}
		return &struct{ Body membership.Membership }{Body: *m}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "renew-membership", Method: http.MethodPost, Path: "/memberships/{id}/renew",
		Summary: "Renew a membership", Tags: []string{"memberships"}, Security: sec(),
	}, func(ctx context.Context, in *struct {
		ID string `path:"id" format:"uuid"`
	}) (*struct{ Body membership.Membership }, error) {
		p, err := requirePermission(ctx, "memberships.write")
		if err != nil {
			return nil, err
		}
		m, err := d.Membership.Renew(ctx, in.ID, p.SubjectID)
		if err != nil {
			return nil, membershipErr(err)
		}
		_ = Audit(ctx, d.DB, "renew", "memberships", m.ID, nil)
		if d.Bus != nil {
			d.Bus.Publish(ctx, "membership.renewed", map[string]any{
				"contact_id": m.ContactID, "membership_id": m.ID, "type": m.TypeName,
			})
		}
		return &struct{ Body membership.Membership }{Body: *m}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "contact-memberships", Method: http.MethodGet, Path: "/contacts/{id}/memberships",
		Summary: "List a contact's memberships", Tags: []string{"memberships"}, Security: sec(),
	}, func(ctx context.Context, in *ContactIDPath) (*struct{ Body []membership.Membership }, error) {
		if _, err := requirePermission(ctx, "memberships.read"); err != nil {
			return nil, err
		}
		m, err := d.Membership.ForContact(ctx, in.ID)
		if err != nil {
			return nil, err
		}
		return &struct{ Body []membership.Membership }{Body: m}, nil
	})

	// ---- Membership signup forms (drag-drop builder) ----
	huma.Register(api, huma.Operation{
		OperationID: "list-membership-forms", Method: http.MethodGet, Path: "/membership-forms",
		Summary: "List membership signup forms", Tags: []string{"memberships"}, Security: sec(),
	}, func(ctx context.Context, _ *struct{}) (*struct{ Body []membership.Form }, error) {
		if _, err := requirePermission(ctx, "memberships.read"); err != nil {
			return nil, err
		}
		f, err := d.Membership.ListForms(ctx)
		if err != nil {
			return nil, err
		}
		return &struct{ Body []membership.Form }{Body: f}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "create-membership-form", Method: http.MethodPost, Path: "/membership-forms",
		Summary: "Create a membership signup form", Tags: []string{"memberships"}, Security: sec(),
	}, func(ctx context.Context, in *struct {
		Body struct {
			Slug  string `json:"slug"`
			Title string `json:"title"`
		}
	}) (*struct{ Body membership.Form }, error) {
		if _, err := requirePermission(ctx, "memberships.write"); err != nil {
			return nil, err
		}
		f, err := d.Membership.CreateForm(ctx, in.Body.Slug, in.Body.Title)
		if err != nil {
			return nil, err
		}
		return &struct{ Body membership.Form }{Body: *f}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "get-membership-form", Method: http.MethodGet, Path: "/membership-forms/{id}",
		Summary: "Get a membership signup form", Tags: []string{"memberships"}, Security: sec(),
	}, func(ctx context.Context, in *struct {
		ID string `path:"id" format:"uuid"`
	}) (*struct{ Body membership.Form }, error) {
		if _, err := requirePermission(ctx, "memberships.read"); err != nil {
			return nil, err
		}
		f, err := d.Membership.GetForm(ctx, in.ID)
		if err != nil {
			return nil, huma.Error404NotFound("not found")
		}
		return &struct{ Body membership.Form }{Body: *f}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "update-membership-form", Method: http.MethodPatch, Path: "/membership-forms/{id}",
		Summary: "Update a membership signup form (builder save)", Tags: []string{"memberships"}, Security: sec(),
	}, func(ctx context.Context, in *struct {
		ID   string `path:"id" format:"uuid"`
		Body struct {
			Title    string         `json:"title"`
			Intro    string         `json:"intro,omitempty"`
			IsActive bool           `json:"is_active,omitempty"`
			TypeIDs  []string       `json:"type_ids,omitempty"`
			Config   map[string]any `json:"config,omitempty"`
		}
	}) (*struct{ Body membership.Form }, error) {
		if _, err := requirePermission(ctx, "memberships.write"); err != nil {
			return nil, err
		}
		f, err := d.Membership.UpdateForm(ctx, membership.Form{
			ID: in.ID, Title: in.Body.Title, Intro: in.Body.Intro, IsActive: in.Body.IsActive,
			TypeIDs: in.Body.TypeIDs, Config: in.Body.Config,
		})
		if err != nil {
			return nil, huma.Error404NotFound("not found")
		}
		return &struct{ Body membership.Form }{Body: *f}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "get-membership", Method: http.MethodGet, Path: "/memberships/{id}",
		Summary: "Get a membership", Tags: []string{"memberships"}, Security: sec(),
	}, func(ctx context.Context, in *struct {
		ID string `path:"id" format:"uuid"`
	}) (*struct{ Body membership.Membership }, error) {
		if _, err := requirePermission(ctx, "memberships.read"); err != nil {
			return nil, err
		}
		m, err := d.Membership.Get(ctx, in.ID)
		if err != nil {
			return nil, huma.Error404NotFound("not found")
		}
		return &struct{ Body membership.Membership }{Body: *m}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "update-membership", Method: http.MethodPatch, Path: "/memberships/{id}",
		Summary: "Update a membership record (tier, dates, status, auto-renew)", Tags: []string{"memberships"}, Security: sec(),
	}, func(ctx context.Context, in *struct {
		ID   string `path:"id" format:"uuid"`
		Body membership.UpdateMembershipInput
	}) (*struct{ Body membership.Membership }, error) {
		p, err := requirePermission(ctx, "memberships.write")
		if err != nil {
			return nil, err
		}
		m, err := d.Membership.UpdateMembership(ctx, in.ID, in.Body, p.SubjectID)
		if err != nil {
			return nil, membershipErr(err)
		}
		_ = Audit(ctx, d.DB, "update", "memberships", m.ID, nil)
		if d.Bus != nil {
			d.Bus.Publish(ctx, "membership.updated", map[string]any{
				"contact_id": m.ContactID, "membership_id": m.ID, "type": m.TypeName, "status": m.Status,
			})
		}
		return &struct{ Body membership.Membership }{Body: *m}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "membership-counts", Method: http.MethodGet, Path: "/reports/membership-counts",
		Summary: "Current member counts by type", Tags: []string{"reports"}, Security: sec(),
	}, func(ctx context.Context, _ *struct{}) (*struct{ Body map[string]int64 }, error) {
		if _, err := requirePermission(ctx, "memberships.read"); err != nil {
			return nil, err
		}
		c, err := d.Membership.Counts(ctx)
		if err != nil {
			return nil, err
		}
		return &struct{ Body map[string]int64 }{Body: c}, nil
	})

	// Public list of membership types (for the embed widget).
	huma.Register(api, huma.Operation{
		OperationID: "public-membership-types", Method: http.MethodGet, Path: "/public/membership-types",
		Summary: "List membership types (public)", Tags: []string{"public"},
	}, func(ctx context.Context, _ *struct{}) (*struct{ Body []membership.MembershipType }, error) {
		t, err := d.Membership.ListTypes(ctx)
		if err != nil {
			return nil, err
		}
		return &struct{ Body []membership.MembershipType }{Body: t}, nil
	})

	// Public guest membership join.
	huma.Register(api, huma.Operation{
		OperationID: "public-join-membership", Method: http.MethodPost, Path: "/public/memberships/join",
		Summary: "Guest membership signup", Tags: []string{"public"},
	}, func(ctx context.Context, in *struct {
		Body struct {
			Email        string `json:"email" format:"email"`
			FirstName    string `json:"first_name,omitempty"`
			LastName     string `json:"last_name,omitempty"`
			TypeID       string `json:"type_id" format:"uuid"`
			Method       string `json:"method,omitempty"`
			Token        string `json:"token,omitempty"`
			CaptchaToken string `json:"captcha_token,omitempty"`
		}
	}) (*struct {
		Body struct {
			Status  string `json:"status"`
			EndDate any    `json:"end_date,omitempty"`
		}
	}, error) {
		if !captcha.VerifyTurnstile(ctx, d.TurnstileSecret, in.Body.CaptchaToken, "") {
			return nil, huma.Error400BadRequest("captcha verification failed")
		}
		m, err := d.Membership.PublicJoin(ctx, in.Body.Email, in.Body.FirstName, in.Body.LastName,
			in.Body.TypeID, in.Body.Method, in.Body.Token)
		if err != nil {
			return nil, membershipErr(err)
		}
		out := &struct {
			Body struct {
				Status  string `json:"status"`
				EndDate any    `json:"end_date,omitempty"`
			}
		}{}
		out.Body.Status = m.Status
		if m.EndDate != nil {
			out.Body.EndDate = m.EndDate
		}
		return out, nil
	})
}

func membershipErr(err error) error {
	var ve *membership.ValidationError
	switch {
	case errors.Is(err, membership.ErrNotFound):
		return huma.Error404NotFound("not found")
	case errors.As(err, &ve):
		return huma.Error422UnprocessableEntity(ve.Msg)
	default:
		return err
	}
}
