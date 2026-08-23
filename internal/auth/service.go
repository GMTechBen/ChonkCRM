package auth

import (
	"context"
	"errors"
	"time"
)

// Common auth errors.
var (
	ErrInvalidCredentials = errors.New("auth: invalid credentials")
	ErrInactive           = errors.New("auth: account inactive")
	ErrMFARequired        = errors.New("auth: mfa required")
	ErrMFAInvalid         = errors.New("auth: invalid mfa code")
)

const (
	kindMFAPending = "mfa_pending"
	kindOAuthState = "oauth_state"
)

// Service orchestrates login, MFA, and token issuance.
type Service struct {
	issuer *TokenIssuer
	repo   *Repo
}

// NewService builds the auth service.
func NewService(issuer *TokenIssuer, repo *Repo) *Service {
	return &Service{issuer: issuer, repo: repo}
}

// LoginResult is returned from a password login attempt.
type LoginResult struct {
	AccessToken  string // set when login is complete
	MFARequired  bool
	MFAToken     string // short-lived token to exchange after MFA
}

// Login authenticates with email + password. If MFA is enabled, it returns an
// MFAToken instead of an access token.
func (s *Service) Login(ctx context.Context, email, password string) (*LoginResult, error) {
	u, err := s.repo.UserByEmail(ctx, email)
	if errors.Is(err, ErrNotFound) {
		return nil, ErrInvalidCredentials
	}
	if err != nil {
		return nil, err
	}
	if !u.IsActive {
		return nil, ErrInactive
	}
	if u.PasswordHash == nil || !CheckPassword(*u.PasswordHash, password) {
		return nil, ErrInvalidCredentials
	}
	if u.MFAEnabled {
		tok, err := s.issuer.IssueWithTTL(u.ID, kindMFAPending, u.Email, 5*time.Minute)
		if err != nil {
			return nil, err
		}
		return &LoginResult{MFARequired: true, MFAToken: tok}, nil
	}
	return s.issueAccess(u)
}

// VerifyMFA exchanges an MFA-pending token + TOTP code for an access token.
func (s *Service) VerifyMFA(ctx context.Context, mfaToken, code string) (*LoginResult, error) {
	claims, err := s.issuer.Parse(mfaToken)
	if err != nil || claims.Kind != kindMFAPending {
		return nil, ErrInvalidCredentials
	}
	u, err := s.repo.UserByID(ctx, claims.Subject)
	if err != nil {
		return nil, ErrInvalidCredentials
	}
	if u.MFASecret == nil || !ValidateTOTP(*u.MFASecret, code) {
		return nil, ErrMFAInvalid
	}
	return s.issueAccess(u)
}

// TokenForUser issues an access token for an already-authenticated user (used by
// the OAuth callback).
func (s *Service) TokenForUser(u *User) (*LoginResult, error) {
	return s.issueAccess(u)
}

// IssueOAuthState returns a short-lived signed state value for CSRF protection.
func (s *Service) IssueOAuthState() (string, error) {
	return s.issuer.IssueWithTTL("oauth", kindOAuthState, "", 10*time.Minute)
}

// ValidOAuthState verifies a state value produced by IssueOAuthState.
func (s *Service) ValidOAuthState(state string) bool {
	claims, err := s.issuer.Parse(state)
	return err == nil && claims.Kind == kindOAuthState
}

// UpsertOAuthUser finds-or-creates a user for an external identity.
func (s *Service) UpsertOAuthUser(ctx context.Context, provider, subject, email, name string) (*User, error) {
	return s.repo.UpsertOAuthUser(ctx, provider, subject, email, name)
}

func (s *Service) issueAccess(u *User) (*LoginResult, error) {
	tok, err := s.issuer.Issue(u.ID, "staff", u.Email)
	if err != nil {
		return nil, err
	}
	return &LoginResult{AccessToken: tok}, nil
}
