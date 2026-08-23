package auth

import (
	"context"
	"strings"

	"gitlab.com/gmtech1/opencrm/internal/platform/ports"
)

// Provider verifies bearer JWTs and resolves the full Principal from the DB.
// It implements ports.AuthProvider.
type Provider struct {
	issuer *TokenIssuer
	repo   *Repo
}

// NewProvider wires the token issuer and repo.
func NewProvider(issuer *TokenIssuer, repo *Repo) *Provider {
	return &Provider{issuer: issuer, repo: repo}
}

// Verify parses the token and loads roles/permissions/chapter scopes.
func (p *Provider) Verify(ctx context.Context, bearer string) (*ports.Principal, error) {
	token := strings.TrimSpace(strings.TrimPrefix(bearer, "Bearer "))
	claims, err := p.issuer.Parse(token)
	if err != nil {
		return nil, err
	}
	authz, err := p.repo.LoadAuthz(ctx, claims.Subject)
	if err != nil {
		return nil, err
	}
	return &ports.Principal{
		SubjectID:     claims.Subject,
		Kind:          claims.Kind,
		Email:         claims.Email,
		Roles:         authz.Roles,
		Permissions:   authz.Permissions,
		ChapterScopes: authz.ChapterScopes,
		MFAVerified:   true, // MFA is enforced at login before a token is issued
	}, nil
}

var _ ports.AuthProvider = (*Provider)(nil)
