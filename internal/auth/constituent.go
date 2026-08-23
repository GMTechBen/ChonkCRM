package auth

import (
	"context"
	"errors"
	"strings"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// ConstituentAuth handles portal login for constituents (donors/members/
// volunteers), separate from staff users. Social login (Google/Facebook) reuses
// the staff OAuth flow and links via constituent_identities (wired in the portal
// phase).
type ConstituentAuth struct {
	db     *pgxpool.Pool
	issuer *TokenIssuer
}

// NewConstituentAuth builds the service.
func NewConstituentAuth(db *pgxpool.Pool, issuer *TokenIssuer) *ConstituentAuth {
	return &ConstituentAuth{db: db, issuer: issuer}
}

// Register creates a contact + constituent and returns an access token. If the
// email already has a constituent, it errors.
func (c *ConstituentAuth) Register(ctx context.Context, email, password, first, last string) (string, error) {
	email = strings.TrimSpace(strings.ToLower(email))
	if email == "" || password == "" {
		return "", ErrInvalidCredentials
	}
	hash, err := HashPassword(password)
	if err != nil {
		return "", err
	}
	tx, err := c.db.Begin(ctx)
	if err != nil {
		return "", err
	}
	defer tx.Rollback(ctx)

	// Reuse an existing contact with this email if present, else create one.
	var contactID string
	err = tx.QueryRow(ctx,
		`SELECT c.id::text FROM emails e JOIN contacts c ON c.id=e.contact_id
		 WHERE lower(e.address)=lower($1) AND c.deleted_at IS NULL ORDER BY c.created_at LIMIT 1`,
		email).Scan(&contactID)
	if errors.Is(err, pgx.ErrNoRows) {
		display := strings.TrimSpace(first + " " + last)
		if display == "" {
			display = email
		}
		if err := tx.QueryRow(ctx,
			`INSERT INTO contacts (kind, first_name, last_name, display_name, source)
			 VALUES ('person',NULLIF($1,''),NULLIF($2,''),$3,'portal') RETURNING id::text`,
			first, last, display).Scan(&contactID); err != nil {
			return "", err
		}
		if _, err := tx.Exec(ctx,
			`INSERT INTO emails (contact_id, address, is_primary) VALUES ($1,$2,true)`,
			contactID, email); err != nil {
			return "", err
		}
	} else if err != nil {
		return "", err
	}

	var constID string
	err = tx.QueryRow(ctx,
		`INSERT INTO constituents (contact_id, email, password_hash) VALUES ($1,$2,$3)
		 RETURNING id::text`, contactID, email, hash).Scan(&constID)
	if err != nil {
		return "", err // unique violation if already registered
	}
	if err := tx.Commit(ctx); err != nil {
		return "", err
	}
	return c.issuer.Issue(constID, "constituent", email)
}

// Login authenticates a constituent and returns an access token.
func (c *ConstituentAuth) Login(ctx context.Context, email, password string) (string, error) {
	email = strings.TrimSpace(strings.ToLower(email))
	var id, hash string
	var active bool
	err := c.db.QueryRow(ctx,
		`SELECT id::text, COALESCE(password_hash,''), is_active FROM constituents WHERE lower(email)=lower($1)`,
		email).Scan(&id, &hash, &active)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", ErrInvalidCredentials
	}
	if err != nil {
		return "", err
	}
	if !active || hash == "" || !CheckPassword(hash, password) {
		return "", ErrInvalidCredentials
	}
	return c.issuer.Issue(id, "constituent", email)
}
