package httpapi

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/danielgtaylor/huma/v2"

	"gitlab.com/gmtech1/chonk/internal/auth"
	"gitlab.com/gmtech1/chonk/internal/domain/community"
	"gitlab.com/gmtech1/chonk/internal/domain/content"
	"gitlab.com/gmtech1/chonk/internal/domain/giftcards"
	"gitlab.com/gmtech1/chonk/internal/domain/publicgiving"
	"gitlab.com/gmtech1/chonk/internal/domain/volunteer"
	"gitlab.com/gmtech1/chonk/internal/platform/captcha"
)

func registerPublic(api huma.API, d Deps) {
	// Public runtime config — the frontend reads the Turnstile sitekey (empty when
	// CAPTCHA is disabled) to decide whether to render the widget.
	huma.Register(api, huma.Operation{
		OperationID: "public-config", Method: http.MethodGet, Path: "/public/config",
		Summary: "Public runtime config", Tags: []string{"public"},
	}, func(ctx context.Context, _ *struct{}) (*struct {
		Body struct {
			TurnstileSitekey     string `json:"turnstile_sitekey"`
			StripePublishableKey string `json:"stripe_publishable_key"`
			PaymentMode          string `json:"payment_mode"`
			GAMeasurementID      string `json:"ga_measurement_id"`
		}
	}, error) {
		out := &struct {
			Body struct {
				TurnstileSitekey     string `json:"turnstile_sitekey"`
				StripePublishableKey string `json:"stripe_publishable_key"`
				PaymentMode          string `json:"payment_mode"`
				GAMeasurementID      string `json:"ga_measurement_id"`
			}
		}{}
		out.Body.TurnstileSitekey = d.TurnstileSitekey
		out.Body.StripePublishableKey = d.StripePublishableKey
		// "stripe" | "mock" | "manual" — lets the checkout UI complete paid orders in
		// mock/demo mode (no real charge) without a Stripe publishable key.
		out.Body.PaymentMode = d.PaymentMode
		// GA4 measurement ID for public pages only. Fail soft: a settings read error
		// must never break public config (and thus the public pages themselves).
		if org, err := d.Admin.GetOrg(ctx); err == nil {
			out.Body.GAMeasurementID = org.GAMeasurementID
		}
		return out, nil
	})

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

	huma.Register(api, huma.Operation{
		OperationID: "public-profile", Method: http.MethodGet, Path: "/public/profiles/{slug}",
		Summary: "Public community profile (high-level achievements only)", Tags: []string{"public"},
	}, func(ctx context.Context, in *struct {
		Slug string `path:"slug"`
	}) (*struct{ Body community.PublicProfile }, error) {
		p, err := d.Community.PublicProfileBySlug(ctx, in.Slug)
		if errors.Is(err, community.ErrProfileNotFound) {
			return nil, huma.Error404NotFound("profile not found")
		}
		if err != nil {
			return nil, err
		}
		return &struct{ Body community.PublicProfile }{Body: p}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "public-leaderboard", Method: http.MethodGet, Path: "/public/leaderboard",
		Summary: "Community leaderboard (public profiles by points)", Tags: []string{"public"},
	}, func(ctx context.Context, in *struct {
		Limit int `query:"limit"`
	}) (*struct{ Body []community.LeaderRow }, error) {
		rows, err := d.Community.Leaderboard(ctx, in.Limit)
		if err != nil {
			return nil, err
		}
		return &struct{ Body []community.LeaderRow }{Body: rows}, nil
	})

	// ---- Public content (CMS pages surfaced in the shared public nav) ----
	huma.Register(api, huma.Operation{
		OperationID: "public-content", Method: http.MethodGet, Path: "/public/content",
		Summary: "Published public content grouped by section (for the public nav)", Tags: []string{"public"},
	}, func(ctx context.Context, _ *struct{}) (*struct{ Body []content.PublicSection }, error) {
		secs, err := d.Content.PublicNav(ctx)
		if err != nil {
			return nil, err
		}
		return &struct{ Body []content.PublicSection }{Body: secs}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "public-content-item", Method: http.MethodGet, Path: "/public/content/{slug}",
		Summary: "Get a published public content page", Tags: []string{"public"},
	}, func(ctx context.Context, in *struct {
		Slug string `path:"slug"`
	}) (*struct{ Body publicContentItem }, error) {
		item, err := d.Content.GetPublicItem(ctx, in.Slug)
		if errors.Is(err, content.ErrNotFound) {
			return nil, huma.Error404NotFound("not found")
		}
		if err != nil {
			return nil, err
		}
		out := publicContentItem{
			Slug: item.Slug, Title: item.Title, Summary: item.Summary, Body: item.Body,
			SectionKey: item.SectionKey, SectionLabel: item.SectionLabel, HeroImageID: item.HeroImageID,
		}
		// Resolve the hero image to a fetchable URL when a blob store is wired.
		// The local dev adapter returns a file:// URL (not web-usable); cloud
		// adapters return a real presigned URL. If resolution fails we still
		// return hero_image_id so the client can decide.
		if item.HeroImageID != "" && d.Blob != nil {
			if key, kerr := d.Content.HeroBlobKey(ctx, item.HeroImageID); kerr == nil {
				if url, uerr := d.Blob.SignedURL(ctx, key, time.Hour); uerr == nil {
					out.HeroImageURL = url
				}
			}
		}
		return &struct{ Body publicContentItem }{Body: out}, nil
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
		if !captcha.VerifyTurnstile(ctx, d.TurnstileSecret, in.Body.CaptchaToken, "") {
			return nil, huma.Error400BadRequest("captcha verification failed")
		}
		// Resolve an optional gift card to a credit that offsets the amount charged.
		b := in.Body.DonateInput
		if b.GiftCardCode != "" && d.GiftCards != nil {
			card, err := d.GiftCards.GetByCode(ctx, b.GiftCardCode)
			if err != nil {
				return nil, huma.Error422UnprocessableEntity("gift card not found")
			}
			if card.Status != "active" || !giftcards.Applicable(card, "donations", "") {
				return nil, huma.Error422UnprocessableEntity("gift card is not valid for donations")
			}
			b.GiftCardCreditCents = b.AmountCents
			if b.GiftCardCreditCents > card.BalanceCents {
				b.GiftCardCreditCents = card.BalanceCents
			}
		}
		res, err := d.Public.Donate(ctx, b)
		if err != nil {
			return nil, publicErr(err)
		}
		// Decrement the card + log the redemption against the new order.
		if b.GiftCardCreditCents > 0 {
			_, _, _ = d.GiftCards.Redeem(ctx, b.GiftCardCode, b.GiftCardCreditCents, "donations", "", &res.OrderID, nil)
		}
		return &struct{ Body publicgiving.DonateResult }{Body: *res}, nil
	})

	// ---- Public volunteer signup ----
	// Active opportunities with their shifts (each shift carries capacity +
	// signup_count so the frontend can show spots remaining).
	// With ?event_id=<uuid> returns only that event's linked opportunities
	// ("this event needs volunteers"); otherwise all active opportunities.
	huma.Register(api, huma.Operation{
		OperationID: "public-volunteer-opportunities", Method: http.MethodGet, Path: "/public/volunteer-opportunities",
		Summary: "List active volunteer opportunities with shifts", Tags: []string{"public"},
	}, func(ctx context.Context, in *struct {
		EventID string `query:"event_id"`
	}) (*struct{ Body []volunteer.OpportunityDetail }, error) {
		if in.EventID != "" {
			out, err := d.Volunteer.OpportunitiesForEvent(ctx, in.EventID)
			if err != nil {
				return nil, err
			}
			return &struct{ Body []volunteer.OpportunityDetail }{Body: out}, nil
		}
		opps, err := d.Volunteer.ListOpportunities(ctx)
		if err != nil {
			return nil, err
		}
		out := []volunteer.OpportunityDetail{}
		for _, o := range opps {
			det, err := d.Volunteer.GetOpportunity(ctx, o.ID)
			if err != nil {
				if errors.Is(err, volunteer.ErrNotFound) {
					continue
				}
				return nil, err
			}
			out = append(out, *det)
		}
		return &struct{ Body []volunteer.OpportunityDetail }{Body: out}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "public-volunteer-signup", Method: http.MethodPost, Path: "/public/volunteer-signup",
		Summary: "Sign up as a guest volunteer for a shift", Tags: []string{"public"},
	}, func(ctx context.Context, in *struct {
		Body struct {
			ShiftID      string `json:"shift_id" format:"uuid"`
			Email        string `json:"email" format:"email"`
			FirstName    string `json:"first_name,omitempty"`
			LastName     string `json:"last_name,omitempty"`
			CaptchaToken string `json:"captcha_token,omitempty"`
		}
	}) (*struct{ Body statusBody }, error) {
		if !captcha.VerifyTurnstile(ctx, d.TurnstileSecret, in.Body.CaptchaToken, "") {
			return nil, huma.Error400BadRequest("captcha verification failed")
		}
		if strings.TrimSpace(in.Body.Email) == "" {
			return nil, huma.Error422UnprocessableEntity("email is required")
		}
		if strings.TrimSpace(in.Body.ShiftID) == "" {
			return nil, huma.Error422UnprocessableEntity("shift_id is required")
		}
		contactID, err := d.Contacts.FindOrCreateByEmail(ctx, in.Body.Email, in.Body.FirstName, in.Body.LastName, "")
		if err != nil {
			return nil, err
		}
		if _, err := d.Volunteer.Signup(ctx, in.Body.ShiftID, contactID); err != nil {
			return nil, err
		}
		return &struct{ Body statusBody }{Body: statusBody{Status: "signed_up"}}, nil
	})

	// ---- Constituent auth ----
	huma.Register(api, huma.Operation{
		OperationID: "constituent-register", Method: http.MethodPost, Path: "/public/auth/register",
		Summary: "Register a constituent account", Tags: []string{"public"},
	}, func(ctx context.Context, in *struct {
		Body struct {
			Email        string `json:"email" format:"email"`
			Password     string `json:"password"`
			FirstName    string `json:"first_name,omitempty"`
			LastName     string `json:"last_name,omitempty"`
			CaptchaToken string `json:"captcha_token,omitempty"`
		}
	}) (*struct{ Body constituentTokens }, error) {
		if !captcha.VerifyTurnstile(ctx, d.TurnstileSecret, in.Body.CaptchaToken, "") {
			return nil, huma.Error400BadRequest("captcha verification failed")
		}
		res, err := d.Constituent.Register(ctx, in.Body.Email, in.Body.Password, in.Body.FirstName, in.Body.LastName)
		if err != nil {
			if errors.Is(err, auth.ErrInvalidCredentials) {
				return nil, huma.Error422UnprocessableEntity("email and password required")
			}
			return nil, huma.Error409Conflict("account already exists")
		}
		return &struct{ Body constituentTokens }{Body: constituentTokens{AccessToken: res.AccessToken, RefreshToken: res.RefreshToken}}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "constituent-login", Method: http.MethodPost, Path: "/public/auth/login",
		Summary: "Constituent login", Tags: []string{"public"},
	}, func(ctx context.Context, in *struct {
		Body struct {
			Email        string `json:"email" format:"email"`
			Password     string `json:"password"`
			CaptchaToken string `json:"captcha_token,omitempty"`
		}
	}) (*struct{ Body constituentTokens }, error) {
		// Per-email throttle (cheap, in-memory) before the captcha network call —
		// blunts credential stuffing against one account even from rotating IPs.
		email := strings.TrimSpace(strings.ToLower(in.Body.Email))
		if d.loginLimiter != nil && email != "" && !d.loginLimiter.allow("login:"+email, time.Now()) {
			return nil, huma.Error429TooManyRequests("too many login attempts — please wait a few minutes")
		}
		if !captcha.VerifyTurnstile(ctx, d.TurnstileSecret, in.Body.CaptchaToken, "") {
			return nil, huma.Error400BadRequest("captcha verification failed")
		}
		res, err := d.Constituent.Login(ctx, in.Body.Email, in.Body.Password)
		if err != nil {
			return nil, huma.Error401Unauthorized("invalid credentials")
		}
		return &struct{ Body constituentTokens }{Body: constituentTokens{AccessToken: res.AccessToken, RefreshToken: res.RefreshToken}}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "constituent-refresh", Method: http.MethodPost, Path: "/public/auth/refresh",
		Summary: "Exchange a refresh token for a new access token", Tags: []string{"public"},
	}, func(ctx context.Context, in *struct {
		Body struct {
			RefreshToken string `json:"refresh_token"`
		}
	}) (*struct{ Body constituentTokens }, error) {
		res, err := d.Constituent.Refresh(ctx, in.Body.RefreshToken)
		if err != nil {
			return nil, huma.Error401Unauthorized("invalid refresh token")
		}
		return &struct{ Body constituentTokens }{Body: constituentTokens{AccessToken: res.AccessToken, RefreshToken: res.RefreshToken}}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "constituent-logout", Method: http.MethodPost, Path: "/public/auth/logout",
		Summary: "Revoke a refresh token", Tags: []string{"public"},
	}, func(ctx context.Context, in *struct {
		Body struct {
			RefreshToken string `json:"refresh_token"`
		}
	}) (*struct{ Body statusBody }, error) {
		if err := d.Constituent.Revoke(ctx, in.Body.RefreshToken); err != nil {
			return nil, err
		}
		return &struct{ Body statusBody }{Body: statusBody{Status: "ok"}}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "constituent-verify-email", Method: http.MethodPost, Path: "/public/auth/verify-email",
		Summary: "Confirm an email with a verification token", Tags: []string{"public"},
	}, func(ctx context.Context, in *struct {
		Body struct {
			Token string `json:"token"`
		}
	}) (*struct{ Body statusBody }, error) {
		if err := d.Constituent.VerifyEmail(ctx, in.Body.Token); err != nil {
			return nil, huma.Error400BadRequest("invalid or expired token")
		}
		return &struct{ Body statusBody }{Body: statusBody{Status: "verified"}}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "constituent-resend-verification", Method: http.MethodPost, Path: "/public/auth/resend-verification",
		Summary: "Resend the email verification link", Tags: []string{"public"},
	}, func(ctx context.Context, in *struct {
		Body struct {
			Email        string `json:"email" format:"email"`
			CaptchaToken string `json:"captcha_token,omitempty"`
		}
	}) (*struct{ Body statusBody }, error) {
		if !captcha.VerifyTurnstile(ctx, d.TurnstileSecret, in.Body.CaptchaToken, "") {
			return nil, huma.Error400BadRequest("captcha verification failed")
		}
		_ = d.Constituent.ResendVerification(ctx, in.Body.Email)
		return &struct{ Body statusBody }{Body: statusBody{Status: "sent"}}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "constituent-forgot-password", Method: http.MethodPost, Path: "/public/auth/forgot-password",
		Summary: "Request a password-reset email", Tags: []string{"public"},
	}, func(ctx context.Context, in *struct {
		Body struct {
			Email        string `json:"email" format:"email"`
			CaptchaToken string `json:"captcha_token,omitempty"`
		}
	}) (*struct{ Body statusBody }, error) {
		if !captcha.VerifyTurnstile(ctx, d.TurnstileSecret, in.Body.CaptchaToken, "") {
			return nil, huma.Error400BadRequest("captcha verification failed")
		}
		_ = d.Constituent.RequestPasswordReset(ctx, in.Body.Email)
		return &struct{ Body statusBody }{Body: statusBody{Status: "sent"}}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "constituent-reset-password", Method: http.MethodPost, Path: "/public/auth/reset-password",
		Summary: "Set a new password from a reset token", Tags: []string{"public"},
	}, func(ctx context.Context, in *struct {
		Body struct {
			Token       string `json:"token"`
			NewPassword string `json:"new_password"`
		}
	}) (*struct{ Body statusBody }, error) {
		if err := d.Constituent.ResetPassword(ctx, in.Body.Token, in.Body.NewPassword); err != nil {
			return nil, huma.Error400BadRequest("invalid or expired token")
		}
		return &struct{ Body statusBody }{Body: statusBody{Status: "reset"}}, nil
	})
}

// constituentTokens is the access+refresh pair returned by register/login/refresh.
type constituentTokens struct {
	AccessToken  string `json:"access_token"`
	RefreshToken string `json:"refresh_token"`
}

// statusBody is a simple {status} response for action endpoints.
type statusBody struct {
	Status string `json:"status"`
}

// publicContentItem is the public detail response for one CMS page. HeroImageURL
// is a resolved, fetchable URL when a cloud blob store is wired; HeroImageID is
// always returned so the client can fall back if the URL could not be signed.
type publicContentItem struct {
	Slug         string          `json:"slug"`
	Title        string          `json:"title"`
	Summary      string          `json:"summary,omitempty"`
	Body         json.RawMessage `json:"body"`
	SectionKey   string          `json:"section_key"`
	SectionLabel string          `json:"section_label"`
	HeroImageID  string          `json:"hero_image_id,omitempty"`
	HeroImageURL string          `json:"hero_image_url,omitempty"`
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
		OperationID: "delete-donation-page", Method: http.MethodDelete, Path: "/donation-pages/{id}", DefaultStatus: http.StatusNoContent,
		Summary: "Delete a donation page", Tags: []string{"fundraising"}, Security: sec(),
	}, func(ctx context.Context, in *struct {
		ID string `path:"id" format:"uuid"`
	}) (*struct{}, error) {
		if _, err := requirePermission(ctx, "donations.write"); err != nil {
			return nil, err
		}
		if err := d.Public.DeletePage(ctx, in.ID); err != nil {
			return nil, publicErr(err)
		}
		_ = Audit(ctx, d.DB, "delete", "donation_pages", in.ID, nil)
		return nil, nil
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
		OperationID: "update-p2p", Method: http.MethodPatch, Path: "/p2p/{id}",
		Summary: "Update a peer-to-peer page", Tags: []string{"fundraising"}, Security: sec(),
	}, func(ctx context.Context, in *struct {
		ID   string `path:"id" format:"uuid"`
		Body struct {
			Title      string  `json:"title"`
			Story      *string `json:"story,omitempty"`
			CampaignID string  `json:"campaign_id,omitempty"`
			GoalCents  int64   `json:"goal_cents,omitempty"`
			IsActive   bool    `json:"is_active,omitempty"`
		}
	}) (*struct{ Body publicgiving.P2PPage }, error) {
		if _, err := requirePermission(ctx, "donations.write"); err != nil {
			return nil, err
		}
		p, err := d.Public.UpdateP2P(ctx, in.ID, in.Body.Title, in.Body.Story, in.Body.CampaignID, in.Body.GoalCents, in.Body.IsActive)
		if err != nil {
			return nil, publicErr(err)
		}
		_ = Audit(ctx, d.DB, "update", "p2p_pages", p.ID, nil)
		return &struct{ Body publicgiving.P2PPage }{Body: *p}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "delete-p2p", Method: http.MethodDelete, Path: "/p2p/{id}", DefaultStatus: http.StatusNoContent,
		Summary: "Delete a peer-to-peer page", Tags: []string{"fundraising"}, Security: sec(),
	}, func(ctx context.Context, in *struct {
		ID string `path:"id" format:"uuid"`
	}) (*struct{}, error) {
		if _, err := requirePermission(ctx, "donations.write"); err != nil {
			return nil, err
		}
		if err := d.Public.DeleteP2P(ctx, in.ID); err != nil {
			return nil, publicErr(err)
		}
		_ = Audit(ctx, d.DB, "delete", "p2p_pages", in.ID, nil)
		return nil, nil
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
