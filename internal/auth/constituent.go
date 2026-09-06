package auth

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"sort"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"gitlab.com/gmtech1/opencrm/internal/platform/ports"
)

// ConstituentAuth handles portal login for constituents (donors/members/
// volunteers), separate from staff users. Social login (Google/Facebook) reuses
// the staff OAuth flow and links via constituent_identities (wired in the portal
// phase).
type ConstituentAuth struct {
	db         *pgxpool.Pool
	issuer     *TokenIssuer
	mail       ports.Mailer
	portalBase string
	refreshTTL time.Duration
}

// NewConstituentAuth builds the service. mail + portalBase power verification and
// password-reset emails; refreshTTL is the lifetime of issued refresh tokens.
func NewConstituentAuth(db *pgxpool.Pool, issuer *TokenIssuer, mail ports.Mailer, portalBase string, refreshTTL time.Duration) *ConstituentAuth {
	if refreshTTL <= 0 {
		refreshTTL = 720 * time.Hour
	}
	return &ConstituentAuth{db: db, issuer: issuer, mail: mail, portalBase: strings.TrimRight(portalBase, "/"), refreshTTL: refreshTTL}
}

// AuthResult is what a successful register/login/refresh returns.
type AuthResult struct {
	AccessToken  string
	RefreshToken string
}

// Register creates a contact + constituent and returns access + refresh tokens,
// and emails a verification link (best-effort). If the email already has a
// constituent, it errors.
func (c *ConstituentAuth) Register(ctx context.Context, email, password, first, last string) (AuthResult, error) {
	email = strings.TrimSpace(strings.ToLower(email))
	if email == "" || password == "" {
		return AuthResult{}, ErrInvalidCredentials
	}
	hash, err := HashPassword(password)
	if err != nil {
		return AuthResult{}, err
	}
	tx, err := c.db.Begin(ctx)
	if err != nil {
		return AuthResult{}, err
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
			return AuthResult{}, err
		}
		if _, err := tx.Exec(ctx,
			`INSERT INTO emails (contact_id, address, is_primary) VALUES ($1,$2,true)`,
			contactID, email); err != nil {
			return AuthResult{}, err
		}
	} else if err != nil {
		return AuthResult{}, err
	}

	var constID string
	err = tx.QueryRow(ctx,
		`INSERT INTO constituents (contact_id, email, password_hash) VALUES ($1,$2,$3)
		 RETURNING id::text`, contactID, email, hash).Scan(&constID)
	if err != nil {
		return AuthResult{}, err // unique violation if already registered
	}
	if err := tx.Commit(ctx); err != nil {
		return AuthResult{}, err
	}
	c.sendVerification(ctx, constID, email) // best-effort
	return c.issueSession(ctx, constID, email)
}

// issueSession mints an access token plus a stored, revocable refresh token.
func (c *ConstituentAuth) issueSession(ctx context.Context, constituentID, email string) (AuthResult, error) {
	access, err := c.issuer.Issue(constituentID, "constituent", email)
	if err != nil {
		return AuthResult{}, err
	}
	refresh, err := c.newRefreshToken(ctx, constituentID)
	if err != nil {
		return AuthResult{}, err
	}
	return AuthResult{AccessToken: access, RefreshToken: refresh}, nil
}

// newRefreshToken generates an opaque token, stores only its SHA-256 hash, and
// returns the raw value (shown once, to the client).
func (c *ConstituentAuth) newRefreshToken(ctx context.Context, constituentID string) (string, error) {
	buf := make([]byte, 32)
	if _, err := rand.Read(buf); err != nil {
		return "", err
	}
	raw := base64.RawURLEncoding.EncodeToString(buf)
	if _, err := c.db.Exec(ctx,
		`INSERT INTO constituent_refresh_tokens (constituent_id, token_hash, expires_at)
		 VALUES ($1,$2,$3)`, constituentID, hashToken(raw), time.Now().Add(c.refreshTTL)); err != nil {
		return "", err
	}
	return raw, nil
}

func hashToken(raw string) string {
	sum := sha256.Sum256([]byte(raw))
	return hex.EncodeToString(sum[:])
}

// ContactID resolves the contact a constituent is linked to.
func (c *ConstituentAuth) ContactID(ctx context.Context, constituentID string) (string, error) {
	var id string
	err := c.db.QueryRow(ctx, `SELECT contact_id::text FROM constituents WHERE id=$1`, constituentID).Scan(&id)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", ErrInvalidCredentials
	}
	return id, err
}

// Profile returns the constituent's display name + email.
func (c *ConstituentAuth) Profile(ctx context.Context, constituentID string) (contactID, name, email string, err error) {
	err = c.db.QueryRow(ctx,
		`SELECT cn.contact_id::text, c.display_name, cn.email
		 FROM constituents cn JOIN contacts c ON c.id=cn.contact_id WHERE cn.id=$1`,
		constituentID).Scan(&contactID, &name, &email)
	if errors.Is(err, pgx.ErrNoRows) {
		err = ErrInvalidCredentials
	}
	return
}

// Entitlements computes a contact's access grants from every source, unioned:
//   - "community"          — every registered constituent (base tier)
//   - "member", "member:<tier>" — from active memberships
//   - "chapter:<slug>"     — from the contact's primary chapter
//   - explicit access_grants (e.g. "board", "youth-camp") not past expiry
//   - audience tags: any tag named "audience:<x>" on the contact grants "audience:<x>"
//
// The result is deduplicated and ordered for stable output (community, member,
// member:tier..., chapter:..., then the rest alphabetically). Content gating and
// the gate-worker match a content item's audience list against this set.
func (c *ConstituentAuth) Entitlements(ctx context.Context, contactID string) ([]string, error) {
	set := map[string]struct{}{"community": {}}

	// Membership-derived: "member" + "member:<tier>".
	rows, err := c.db.Query(ctx, `
		SELECT DISTINCT COALESCE(NULLIF(mt.tier,''), lower(mt.name))
		FROM memberships m JOIN membership_types mt ON mt.id=m.type_id
		WHERE m.contact_id=$1 AND (m.end_date IS NULL OR m.end_date >= current_date)`, contactID)
	if err != nil {
		return nil, err
	}
	for rows.Next() {
		var tier string
		if err := rows.Scan(&tier); err != nil {
			rows.Close()
			return nil, err
		}
		set["member"] = struct{}{}
		if tier != "" {
			set["member:"+tier] = struct{}{}
		}
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, err
	}

	// Chapter-derived: "chapter:<slug>" from the contact's primary chapter.
	var chapterSlug string
	err = c.db.QueryRow(ctx, `
		SELECT ch.slug FROM contacts c JOIN chapters ch ON ch.id=c.primary_chapter_id
		WHERE c.id=$1 AND ch.is_active`, contactID).Scan(&chapterSlug)
	if err == nil && chapterSlug != "" {
		set["chapter:"+chapterSlug] = struct{}{}
	} else if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return nil, err
	}

	// Explicit grants (not expired) + audience tags, in one pass each.
	grants, err := c.db.Query(ctx, `
		SELECT entitlement FROM access_grants
		WHERE contact_id=$1 AND (expires_at IS NULL OR expires_at > now())
		UNION
		SELECT t.name FROM taggables tg JOIN tags t ON t.id=tg.tag_id
		WHERE tg.entity_type='contact' AND tg.entity_id=$1
		  AND t.is_active AND t.name LIKE 'audience:%'`, contactID)
	if err != nil {
		return nil, err
	}
	for grants.Next() {
		var e string
		if err := grants.Scan(&e); err != nil {
			grants.Close()
			return nil, err
		}
		if e != "" {
			set[e] = struct{}{}
		}
	}
	grants.Close()
	if err := grants.Err(); err != nil {
		return nil, err
	}

	return orderEntitlements(set), nil
}

// orderEntitlements produces a stable ordering: community, member, member:tier...,
// chapter:..., then everything else alphabetically.
func orderEntitlements(set map[string]struct{}) []string {
	rank := func(e string) int {
		switch {
		case e == "community":
			return 0
		case e == "member":
			return 1
		case strings.HasPrefix(e, "member:"):
			return 2
		case strings.HasPrefix(e, "chapter:"):
			return 3
		default:
			return 4
		}
	}
	out := make([]string, 0, len(set))
	for e := range set {
		out = append(out, e)
	}
	sort.Slice(out, func(i, j int) bool {
		if ri, rj := rank(out[i]), rank(out[j]); ri != rj {
			return ri < rj
		}
		return out[i] < out[j]
	})
	return out
}

// Login authenticates a constituent and returns access + refresh tokens.
func (c *ConstituentAuth) Login(ctx context.Context, email, password string) (AuthResult, error) {
	email = strings.TrimSpace(strings.ToLower(email))
	var id, hash string
	var active bool
	err := c.db.QueryRow(ctx,
		`SELECT id::text, COALESCE(password_hash,''), is_active FROM constituents WHERE lower(email)=lower($1)`,
		email).Scan(&id, &hash, &active)
	if errors.Is(err, pgx.ErrNoRows) {
		return AuthResult{}, ErrInvalidCredentials
	}
	if err != nil {
		return AuthResult{}, err
	}
	if !active || hash == "" || !CheckPassword(hash, password) {
		return AuthResult{}, ErrInvalidCredentials
	}
	return c.issueSession(ctx, id, email)
}
