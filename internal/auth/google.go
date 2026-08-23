package auth

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"

	"golang.org/x/oauth2"
	"golang.org/x/oauth2/google"
)

// ErrOAuthDisabled indicates Google OAuth is not configured.
var ErrOAuthDisabled = errors.New("auth: google oauth not configured")

// GoogleOAuth wraps the Google authorization-code flow. It is functional only
// when a client id/secret are configured; otherwise it reports ErrOAuthDisabled.
type GoogleOAuth struct {
	cfg     *oauth2.Config
	enabled bool
}

// NewGoogleOAuth builds the flow. redirectURL is the app's callback endpoint.
func NewGoogleOAuth(clientID, clientSecret, redirectURL string) *GoogleOAuth {
	if clientID == "" || clientSecret == "" {
		return &GoogleOAuth{enabled: false}
	}
	return &GoogleOAuth{
		enabled: true,
		cfg: &oauth2.Config{
			ClientID:     clientID,
			ClientSecret: clientSecret,
			RedirectURL:  redirectURL,
			Endpoint:     google.Endpoint,
			Scopes:       []string{"openid", "email", "profile"},
		},
	}
}

// Enabled reports whether Google OAuth is configured.
func (g *GoogleOAuth) Enabled() bool { return g.enabled }

// AuthCodeURL returns the URL to redirect the user to, carrying an anti-CSRF state.
func (g *GoogleOAuth) AuthCodeURL(state string) (string, error) {
	if !g.enabled {
		return "", ErrOAuthDisabled
	}
	return g.cfg.AuthCodeURL(state, oauth2.AccessTypeOffline), nil
}

// GoogleUser is the subset of the userinfo response we consume.
type GoogleUser struct {
	Subject string `json:"id"`
	Email   string `json:"email"`
	Name    string `json:"name"`
	Verified bool  `json:"verified_email"`
}

// Exchange swaps an authorization code for the authenticated user's profile.
func (g *GoogleOAuth) Exchange(ctx context.Context, code string) (*GoogleUser, error) {
	if !g.enabled {
		return nil, ErrOAuthDisabled
	}
	tok, err := g.cfg.Exchange(ctx, code)
	if err != nil {
		return nil, err
	}
	client := g.cfg.Client(ctx, tok)
	resp, err := client.Get("https://www.googleapis.com/oauth2/v2/userinfo")
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil, errors.New("auth: google userinfo request failed")
	}
	var gu GoogleUser
	if err := json.NewDecoder(resp.Body).Decode(&gu); err != nil {
		return nil, err
	}
	return &gu, nil
}
