package httpapi

import (
	"context"
	"errors"
	"net/http"

	"github.com/danielgtaylor/huma/v2"

	"gitlab.com/gmtech1/opencrm/internal/auth"
	"gitlab.com/gmtech1/opencrm/internal/domain/publicgiving"
	"gitlab.com/gmtech1/opencrm/internal/platform/captcha"
)

func registerPublic(api huma.API, d Deps) {
	// ---- Public reads ----
	huma.Register(api, huma.Operation{
		OperationID: "public-donation-page", Method: http.MethodGet, Path: "/public/donation-pages/{slug}",
		Summary: "Get a public donation page", Tags: []string{"public"},
	}, func(ctx context.Context, in *struct {
		Slug string `path:"slug"`
	}) (*struct{ Body publicgiving.DonationPage }, error) {
		p, err := d.Public.PageBySlug(ctx, in.Slug)
		if err != nil {
			return nil, publicErr(err)
		}
		return &struct{ Body publicgiving.DonationPage }{Body: *p}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "public-chapters", Method: http.MethodGet, Path: "/public/chapters",
		Summary: "List chapters (for designation)", Tags: []string{"public"},
	}, func(ctx context.Context, _ *struct{}) (*struct{ Body []publicgiving.PublicChapter }, error) {
		c, err := d.Public.PublicChapters(ctx)
		if err != nil {
			return nil, err
		}
		return &struct{ Body []publicgiving.PublicChapter }{Body: c}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "public-p2p", Method: http.MethodGet, Path: "/public/p2p/{slug}",
		Summary: "Get a public peer-to-peer page", Tags: []string{"public"},
	}, func(ctx context.Context, in *struct {
		Slug string `path:"slug"`
	}) (*struct{ Body publicgiving.P2PPage }, error) {
		p, err := d.Public.P2PBySlug(ctx, in.Slug)
		if err != nil {
			return nil, publicErr(err)
		}
		return &struct{ Body publicgiving.P2PPage }{Body: *p}, nil
	})

	// ---- Public donation ----
	huma.Register(api, huma.Operation{
		OperationID: "public-donate", Method: http.MethodPost, Path: "/public/donations",
		Summary: "Submit a guest donation", Tags: []string{"public"},
	}, func(ctx context.Context, in *struct {
		Body struct {
			publicgiving.DonateInput
			CaptchaToken string `json:"captcha_token,omitempty"`
		}
	}) (*struct{ Body publicgiving.DonateResult }, error) {
		if !captcha.Verify(ctx, d.RecaptchaSecret, in.Body.CaptchaToken, "") {
			return nil, huma.Error400BadRequest("captcha verification failed")
		}
		res, err := d.Public.Donate(ctx, in.Body.DonateInput)
		if err != nil {
			return nil, publicErr(err)
		}
		return &struct{ Body publicgiving.DonateResult }{Body: *res}, nil
	})

	// ---- Constituent auth ----
	huma.Register(api, huma.Operation{
		OperationID: "constituent-register", Method: http.MethodPost, Path: "/public/auth/register",
		Summary: "Register a constituent account", Tags: []string{"public"},
	}, func(ctx context.Context, in *struct {
		Body struct {
			Email     string `json:"email" format:"email"`
			Password  string `json:"password"`
			FirstName string `json:"first_name,omitempty"`
			LastName  string `json:"last_name,omitempty"`
		}
	}) (*struct {
		Body struct {
			AccessToken string `json:"access_token"`
		}
	}, error) {
		tok, err := d.Constituent.Register(ctx, in.Body.Email, in.Body.Password, in.Body.FirstName, in.Body.LastName)
		if err != nil {
			if errors.Is(err, auth.ErrInvalidCredentials) {
				return nil, huma.Error422UnprocessableEntity("email and password required")
			}
			return nil, huma.Error409Conflict("account already exists")
		}
		out := &struct {
			Body struct {
				AccessToken string `json:"access_token"`
			}
		}{}
		out.Body.AccessToken = tok
		return out, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "constituent-login", Method: http.MethodPost, Path: "/public/auth/login",
		Summary: "Constituent login", Tags: []string{"public"},
	}, func(ctx context.Context, in *struct {
		Body struct {
			Email    string `json:"email" format:"email"`
			Password string `json:"password"`
		}
	}) (*struct {
		Body struct {
			AccessToken string `json:"access_token"`
		}
	}, error) {
		tok, err := d.Constituent.Login(ctx, in.Body.Email, in.Body.Password)
		if err != nil {
			return nil, huma.Error401Unauthorized("invalid credentials")
		}
		out := &struct {
			Body struct {
				AccessToken string `json:"access_token"`
			}
		}{}
		out.Body.AccessToken = tok
		return out, nil
	})
}

func registerDonationPages(api huma.API, d Deps) {
	huma.Register(api, huma.Operation{
		OperationID: "create-donation-page", Method: http.MethodPost, Path: "/donation-pages",
		Summary: "Create a donation page", Tags: []string{"fundraising"}, Security: sec(),
	}, func(ctx context.Context, in *struct {
		Body struct {
			Slug                    string         `json:"slug"`
			Title                   string         `json:"title"`
			Intro                   *string        `json:"intro,omitempty"`
			CampaignID              *string        `json:"campaign_id,omitempty"`
			DefaultFundID           *string        `json:"default_fund_id,omitempty"`
			AllowRecurring          *bool          `json:"allow_recurring,omitempty"`
			AllowChapterDesignation *bool          `json:"allow_chapter_designation,omitempty"`
			Config                  map[string]any `json:"config,omitempty"`
		}
	}) (*struct{ Body publicgiving.DonationPage }, error) {
		if _, err := requirePermission(ctx, "donations.write"); err != nil {
			return nil, err
		}
		page := publicgiving.DonationPage{
			Slug: in.Body.Slug, Title: in.Body.Title, Intro: in.Body.Intro,
			CampaignID: in.Body.CampaignID, DefaultFundID: in.Body.DefaultFundID,
			AllowRecurring: in.Body.AllowRecurring == nil || *in.Body.AllowRecurring,
			AllowChapterDesignation: in.Body.AllowChapterDesignation == nil || *in.Body.AllowChapterDesignation,
			Config: in.Body.Config,
		}
		p, err := d.Public.CreatePage(ctx, page)
		if err != nil {
			return nil, err
		}
		return &struct{ Body publicgiving.DonationPage }{Body: *p}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "list-donation-pages", Method: http.MethodGet, Path: "/donation-pages",
		Summary: "List donation pages", Tags: []string{"fundraising"}, Security: sec(),
	}, func(ctx context.Context, _ *struct{}) (*struct{ Body []publicgiving.DonationPage }, error) {
		if _, err := requirePermission(ctx, "donations.read"); err != nil {
			return nil, err
		}
		p, err := d.Public.ListPages(ctx)
		if err != nil {
			return nil, err
		}
		return &struct{ Body []publicgiving.DonationPage }{Body: p}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "get-donation-page", Method: http.MethodGet, Path: "/donation-pages/{id}",
		Summary: "Get a donation page (staff)", Tags: []string{"fundraising"}, Security: sec(),
	}, func(ctx context.Context, in *struct {
		ID string `path:"id" format:"uuid"`
	}) (*struct{ Body publicgiving.DonationPage }, error) {
		if _, err := requirePermission(ctx, "donations.read"); err != nil {
			return nil, err
		}
		p, err := d.Public.GetPage(ctx, in.ID)
		if err != nil {
			return nil, huma.Error404NotFound("not found")
		}
		return &struct{ Body publicgiving.DonationPage }{Body: *p}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "update-donation-page", Method: http.MethodPatch, Path: "/donation-pages/{id}",
		Summary: "Update a donation page (builder save)", Tags: []string{"fundraising"}, Security: sec(),
	}, func(ctx context.Context, in *struct {
		ID   string `path:"id" format:"uuid"`
		Body struct {
			Title                   string         `json:"title"`
			Intro                   *string        `json:"intro,omitempty"`
			IsActive                bool           `json:"is_active,omitempty"`
			CampaignID              *string        `json:"campaign_id,omitempty"`
			DefaultFundID           *string        `json:"default_fund_id,omitempty"`
			AllowRecurring          bool           `json:"allow_recurring,omitempty"`
			AllowChapterDesignation bool           `json:"allow_chapter_designation,omitempty"`
			Config                  map[string]any `json:"config,omitempty"`
		}
	}) (*struct{ Body publicgiving.DonationPage }, error) {
		if _, err := requirePermission(ctx, "donations.write"); err != nil {
			return nil, err
		}
		p, err := d.Public.UpdatePage(ctx, publicgiving.DonationPage{
			ID: in.ID, Title: in.Body.Title, Intro: in.Body.Intro, IsActive: in.Body.IsActive,
			CampaignID: in.Body.CampaignID, DefaultFundID: in.Body.DefaultFundID,
			AllowRecurring: in.Body.AllowRecurring, AllowChapterDesignation: in.Body.AllowChapterDesignation,
			Config: in.Body.Config,
		})
		if err != nil {
			return nil, huma.Error404NotFound("not found")
		}
		return &struct{ Body publicgiving.DonationPage }{Body: *p}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "create-p2p", Method: http.MethodPost, Path: "/p2p",
		Summary: "Create a peer-to-peer page", Tags: []string{"fundraising"}, Security: sec(),
	}, func(ctx context.Context, in *struct {
		Body struct {
			Slug           string  `json:"slug"`
			Title          string  `json:"title"`
			Story          *string `json:"story,omitempty"`
			OwnerContactID string  `json:"owner_contact_id" format:"uuid"`
			CampaignID     string  `json:"campaign_id,omitempty"`
			GoalCents      int64   `json:"goal_cents,omitempty"`
		}
	}) (*struct{ Body publicgiving.P2PPage }, error) {
		if _, err := requirePermission(ctx, "donations.write"); err != nil {
			return nil, err
		}
		p, err := d.Public.CreateP2P(ctx, in.Body.Slug, in.Body.Title, in.Body.Story,
			in.Body.OwnerContactID, in.Body.CampaignID, in.Body.GoalCents)
		if err != nil {
			return nil, err
		}
		return &struct{ Body publicgiving.P2PPage }{Body: *p}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "list-p2p", Method: http.MethodGet, Path: "/p2p",
		Summary: "List peer-to-peer pages", Tags: []string{"fundraising"}, Security: sec(),
	}, func(ctx context.Context, _ *struct{}) (*struct{ Body []publicgiving.P2PPage }, error) {
		if _, err := requirePermission(ctx, "donations.read"); err != nil {
			return nil, err
		}
		p, err := d.Public.ListP2P(ctx)
		if err != nil {
			return nil, err
		}
		return &struct{ Body []publicgiving.P2PPage }{Body: p}, nil
	})
}

func publicErr(err error) error {
	var ve *publicgiving.ValidationError
	switch {
	case errors.Is(err, publicgiving.ErrNotFound):
		return huma.Error404NotFound("not found")
	case errors.As(err, &ve):
		return huma.Error422UnprocessableEntity(ve.Msg)
	default:
		return err
	}
}
