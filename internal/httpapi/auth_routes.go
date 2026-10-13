package httpapi

import (
	"context"
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/danielgtaylor/huma/v2"

	"gitlab.com/gmtech1/chonk/internal/auth"
	"gitlab.com/gmtech1/chonk/internal/platform/captcha"
)

// LoginInput carries email/password credentials.
type LoginInput struct {
	Body struct {
		Email        string `json:"email" format:"email" doc:"Staff email"`
		Password     string `json:"password" doc:"Password"`
		CaptchaToken string `json:"captcha_token,omitempty"`
	}
}

// TokenOutput is returned by login and MFA verification.
type TokenOutput struct {
	Body struct {
		AccessToken string `json:"access_token,omitempty" doc:"Bearer token (empty if MFA required)"`
		MFARequired bool   `json:"mfa_required" doc:"True if an MFA code is needed"`
		MFAToken    string `json:"mfa_token,omitempty" doc:"Short-lived token to exchange with an MFA code"`
	}
}

// MFAVerifyInput exchanges an MFA-pending token + TOTP code for an access token.
type MFAVerifyInput struct {
	Body struct {
		MFAToken string `json:"mfa_token"`
		Code     string `json:"code" doc:"6-digit TOTP code"`
	}
}

// MeOutput describes the current principal.
type MeOutput struct {
	Body struct {
		SubjectID     string   `json:"subject_id"`
		Kind          string   `json:"kind"`
		Email         string   `json:"email"`
		Roles         []string `json:"roles"`
		Permissions   []string `json:"permissions"`
		ChapterScopes []string `json:"chapter_scopes"`
	}
}

// RedirectOutput returns a 302 with a Location header.
type RedirectOutput struct {
	Status   int
	Location string `header:"Location"`
}

func registerAuth(api huma.API, d Deps) {
	huma.Register(api, huma.Operation{
		OperationID: "login", Method: http.MethodPost, Path: "/auth/login",
		Summary: "Password login", Tags: []string{"auth"},
	}, func(ctx context.Context, in *LoginInput) (*TokenOutput, error) {
		// Staff login grants the highest privilege in the system, so it gets the
		// same protection as the public forms: a per-email throttle then captcha.
		email := strings.TrimSpace(strings.ToLower(in.Body.Email))
		if d.loginLimiter != nil && email != "" && !d.loginLimiter.allow("stafflogin:"+email, time.Now()) {
			return nil, huma.Error429TooManyRequests("too many login attempts — please wait a few minutes")
		}
		if !captcha.VerifyTurnstile(ctx, d.TurnstileSecret, in.Body.CaptchaToken, "") {
			return nil, huma.Error400BadRequest("captcha verification failed")
		}
		res, err := d.Auth.Login(ctx, in.Body.Email, in.Body.Password)
		if err != nil {
			return nil, loginError(err)
		}
		return tokenOutput(res), nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "mfa-verify", Method: http.MethodPost, Path: "/auth/mfa/verify",
		Summary: "Verify MFA code", Tags: []string{"auth"},
	}, func(ctx context.Context, in *MFAVerifyInput) (*TokenOutput, error) {
		res, err := d.Auth.VerifyMFA(ctx, in.Body.MFAToken, in.Body.Code)
		if err != nil {
			return nil, loginError(err)
		}
		return tokenOutput(res), nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "me", Method: http.MethodGet, Path: "/me",
		Summary: "Current principal", Tags: []string{"auth"},
	}, func(ctx context.Context, _ *struct{}) (*MeOutput, error) {
		p, err := requirePrincipal(ctx)
		if err != nil {
			return nil, err
		}
		out := &MeOutput{}
		out.Body.SubjectID = p.SubjectID
		out.Body.Kind = p.Kind
		out.Body.Email = p.Email
		out.Body.Roles = p.Roles
		out.Body.Permissions = p.Permissions
		out.Body.ChapterScopes = p.ChapterScopes
		return out, nil
	})

	// Google OAuth (functional only when configured).
	huma.Register(api, huma.Operation{
		OperationID: "google-start", Method: http.MethodGet, Path: "/auth/google/start",
		Summary: "Begin Google OAuth", Tags: []string{"auth"},
	}, func(_ context.Context, _ *struct{}) (*RedirectOutput, error) {
		if d.Google == nil || !d.Google.Enabled() {
			return nil, huma.Error501NotImplemented("google oauth not configured")
		}
		state, err := d.Auth.IssueOAuthState()
		if err != nil {
			return nil, err
		}
		url, err := d.Google.AuthCodeURL(state)
		if err != nil {
			return nil, err
		}
		return &RedirectOutput{Status: http.StatusFound, Location: url}, nil
	})

	type callbackInput struct {
		Code  string `query:"code"`
		State string `query:"state"`
	}
	huma.Register(api, huma.Operation{
		OperationID: "google-callback", Method: http.MethodGet, Path: "/auth/google/callback",
		Summary: "Google OAuth callback", Tags: []string{"auth"},
	}, func(ctx context.Context, in *callbackInput) (*TokenOutput, error) {
		if d.Google == nil || !d.Google.Enabled() {
			return nil, huma.Error501NotImplemented("google oauth not configured")
		}
		if !d.Auth.ValidOAuthState(in.State) {
			return nil, huma.Error400BadRequest("invalid oauth state")
		}
		gu, err := d.Google.Exchange(ctx, in.Code)
		if err != nil {
			return nil, huma.Error401Unauthorized("google exchange failed", err)
		}
		u, err := d.Auth.UpsertOAuthUser(ctx, "google", gu.Subject, gu.Email, gu.Name)
		if err != nil {
			return nil, err
		}
		res, err := d.Auth.TokenForUser(u)
		if err != nil {
			return nil, err
		}
		return tokenOutput(res), nil
	})
}

func tokenOutput(res *auth.LoginResult) *TokenOutput {
	out := &TokenOutput{}
	out.Body.AccessToken = res.AccessToken
	out.Body.MFARequired = res.MFARequired
	out.Body.MFAToken = res.MFAToken
	return out
}

func loginError(err error) error {
	switch {
	case errors.Is(err, auth.ErrInvalidCredentials), errors.Is(err, auth.ErrMFAInvalid):
		return huma.Error401Unauthorized("invalid credentials")
	case errors.Is(err, auth.ErrInactive):
		return huma.Error403Forbidden("account inactive")
	default:
		return err
	}
}
