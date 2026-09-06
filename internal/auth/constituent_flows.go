package auth

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"gitlab.com/gmtech1/opencrm/internal/platform/ports"
)

// Token purposes encoded in the JWT Kind field for single-purpose links.
const (
	purposeVerifyEmail = "verify_email"
	purposeResetPass   = "reset_password"
)

// ErrInvalidToken is returned for an expired, malformed, or wrong-purpose token.
var ErrInvalidToken = errors.New("invalid or expired token")

// sendVerification emails a verification link (best-effort; no-op if no mailer).
func (c *ConstituentAuth) sendVerification(ctx context.Context, constituentID, email string) {
	if c.mail == nil {
		return
	}
	tok, err := c.issuer.IssueWithTTL(constituentID, purposeVerifyEmail, email, 48*time.Hour)
	if err != nil {
		return
	}
	link := fmt.Sprintf("%s/verify?token=%s", c.portalBase, tok)
	html := fmt.Sprintf(
		`<p>Welcome to the Chonk community!</p>
		 <p>Please confirm your email by clicking the link below:</p>
		 <p><a href="%s">Verify my email</a></p>
		 <p>This link expires in 48 hours.</p>`, link)
	_ = c.mail.Send(ctx, ports.Email{To: []string{email}, Subject: "Confirm your email", HTML: html})
}

// VerifyEmail marks the constituent's email verified given a valid token.
func (c *ConstituentAuth) VerifyEmail(ctx context.Context, token string) error {
	claims, err := c.issuer.Parse(token)
	if err != nil || claims.Kind != purposeVerifyEmail || claims.Subject == "" {
		return ErrInvalidToken
	}
	_, err = c.db.Exec(ctx,
		`UPDATE constituents SET verified_at=now(), updated_at=now() WHERE id=$1`, claims.Subject)
	return err
}

// ResendVerification re-sends the verification email if the account exists and is
// not yet verified. Always returns nil (never reveals whether the email exists).
func (c *ConstituentAuth) ResendVerification(ctx context.Context, email string) error {
	email = strings.TrimSpace(strings.ToLower(email))
	var id string
	var verified *time.Time
	err := c.db.QueryRow(ctx,
		`SELECT id::text, verified_at FROM constituents WHERE lower(email)=lower($1)`, email).Scan(&id, &verified)
	if err != nil {
		return nil // includes ErrNoRows — stay silent
	}
	if verified == nil {
		c.sendVerification(ctx, id, email)
	}
	return nil
}

// RequestPasswordReset emails a reset link if the account exists. Always returns
// nil so callers can't probe which emails are registered.
func (c *ConstituentAuth) RequestPasswordReset(ctx context.Context, email string) error {
	email = strings.TrimSpace(strings.ToLower(email))
	var id string
	if err := c.db.QueryRow(ctx,
		`SELECT id::text FROM constituents WHERE lower(email)=lower($1) AND is_active`, email).Scan(&id); err != nil {
		return nil
	}
	if c.mail == nil {
		return nil
	}
	tok, err := c.issuer.IssueWithTTL(id, purposeResetPass, email, time.Hour)
	if err != nil {
		return nil
	}
	link := fmt.Sprintf("%s/reset?token=%s", c.portalBase, tok)
	html := fmt.Sprintf(
		`<p>We received a request to reset your password.</p>
		 <p><a href="%s">Choose a new password</a></p>
		 <p>This link expires in 1 hour. If you didn't request this, you can ignore this email.</p>`, link)
	_ = c.mail.Send(ctx, ports.Email{To: []string{email}, Subject: "Reset your password", HTML: html})
	return nil
}

// ResetPassword sets a new password from a valid reset token and revokes all of
// the constituent's existing refresh tokens.
func (c *ConstituentAuth) ResetPassword(ctx context.Context, token, newPassword string) error {
	if newPassword == "" {
		return ErrInvalidCredentials
	}
	claims, err := c.issuer.Parse(token)
	if err != nil || claims.Kind != purposeResetPass || claims.Subject == "" {
		return ErrInvalidToken
	}
	hash, err := HashPassword(newPassword)
	if err != nil {
		return err
	}
	if _, err := c.db.Exec(ctx,
		`UPDATE constituents SET password_hash=$2, updated_at=now() WHERE id=$1`, claims.Subject, hash); err != nil {
		return err
	}
	_, _ = c.db.Exec(ctx,
		`UPDATE constituent_refresh_tokens SET revoked_at=now() WHERE constituent_id=$1 AND revoked_at IS NULL`, claims.Subject)
	return nil
}

// Refresh exchanges a valid refresh token for a new access token, rotating the
// refresh token (old one revoked, new one issued).
func (c *ConstituentAuth) Refresh(ctx context.Context, rawRefresh string) (AuthResult, error) {
	if rawRefresh == "" {
		return AuthResult{}, ErrInvalidToken
	}
	var id, cid, email string
	err := c.db.QueryRow(ctx, `
		SELECT rt.id::text, rt.constituent_id::text, cn.email
		FROM constituent_refresh_tokens rt JOIN constituents cn ON cn.id=rt.constituent_id
		WHERE rt.token_hash=$1 AND rt.revoked_at IS NULL AND rt.expires_at > now() AND cn.is_active`,
		hashToken(rawRefresh)).Scan(&id, &cid, &email)
	if errors.Is(err, pgx.ErrNoRows) {
		return AuthResult{}, ErrInvalidToken
	}
	if err != nil {
		return AuthResult{}, err
	}
	// Rotate: revoke the presented token, then mint a fresh session.
	if _, err := c.db.Exec(ctx, `UPDATE constituent_refresh_tokens SET revoked_at=now() WHERE id=$1`, id); err != nil {
		return AuthResult{}, err
	}
	return c.issueSession(ctx, cid, email)
}

// Revoke invalidates a single refresh token (logout on this device).
func (c *ConstituentAuth) Revoke(ctx context.Context, rawRefresh string) error {
	if rawRefresh == "" {
		return nil
	}
	_, err := c.db.Exec(ctx,
		`UPDATE constituent_refresh_tokens SET revoked_at=now() WHERE token_hash=$1 AND revoked_at IS NULL`,
		hashToken(rawRefresh))
	return err
}
