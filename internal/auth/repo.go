package auth

import (
	"context"
	"errors"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// ErrNotFound is returned when a user/identity lookup misses.
var ErrNotFound = errors.New("auth: not found")

// User is the minimal staff account record used for authentication.
type User struct {
	ID           string
	Email        string
	DisplayName  string
	PasswordHash *string
	MFASecret    *string
	MFAEnabled   bool
	IsActive     bool
}

// Authz is the resolved authorization context for a user.
type Authz struct {
	Roles         []string
	Permissions   []string
	ChapterScopes []string // empty => global (no chapter restriction)
}

// Repo provides auth-related database access.
type Repo struct{ db *pgxpool.Pool }

// NewRepo builds a Repo over the given pool.
func NewRepo(db *pgxpool.Pool) *Repo { return &Repo{db: db} }

func (r *Repo) UserByEmail(ctx context.Context, email string) (*User, error) {
	return r.scanUser(ctx, `SELECT id, email, display_name, password_hash, mfa_secret, mfa_enabled, is_active
		FROM users WHERE lower(email) = lower($1)`, email)
}

func (r *Repo) UserByID(ctx context.Context, id string) (*User, error) {
	return r.scanUser(ctx, `SELECT id, email, display_name, password_hash, mfa_secret, mfa_enabled, is_active
		FROM users WHERE id = $1`, id)
}

func (r *Repo) scanUser(ctx context.Context, q string, arg any) (*User, error) {
	var u User
	err := r.db.QueryRow(ctx, q, arg).Scan(
		&u.ID, &u.Email, &u.DisplayName, &u.PasswordHash, &u.MFASecret, &u.MFAEnabled, &u.IsActive)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	return &u, nil
}

// LoadAuthz resolves roles, permissions, and chapter scopes for a user.
func (r *Repo) LoadAuthz(ctx context.Context, userID string) (*Authz, error) {
	a := &Authz{}

	// Effective role ids come from direct assignments AND team memberships.
	const roleIDs = `(
		SELECT role_id FROM role_assignments WHERE user_id = $1
		UNION
		SELECT tr.role_id FROM team_members tm JOIN team_roles tr ON tr.team_id = tm.team_id
		WHERE tm.user_id = $1)`

	rows, err := r.db.Query(ctx, `SELECT DISTINCT ro.name FROM roles ro WHERE ro.id IN `+roleIDs, userID)
	if err != nil {
		return nil, err
	}
	a.Roles, err = collect(rows)
	if err != nil {
		return nil, err
	}

	rows, err = r.db.Query(ctx, `SELECT DISTINCT p.key
		FROM role_permissions rp JOIN permissions p ON p.id = rp.permission_id
		WHERE rp.role_id IN `+roleIDs, userID)
	if err != nil {
		return nil, err
	}
	a.Permissions, err = collect(rows)
	if err != nil {
		return nil, err
	}

	// Global access if any direct assignment OR team is unscoped (chapter_id NULL).
	var hasGlobal bool
	if err := r.db.QueryRow(ctx, `SELECT COALESCE(bool_or(unscoped), false) FROM (
		SELECT chapter_id IS NULL AS unscoped FROM role_assignments WHERE user_id = $1
		UNION ALL
		SELECT t.chapter_id IS NULL FROM team_members tm JOIN teams t ON t.id = tm.team_id
		WHERE tm.user_id = $1) x`, userID).Scan(&hasGlobal); err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return nil, err
	}
	if !hasGlobal {
		rows, err = r.db.Query(ctx, `
			SELECT DISTINCT chapter_id::text FROM (
				SELECT chapter_id FROM role_assignments WHERE user_id = $1 AND chapter_id IS NOT NULL
				UNION
				SELECT t.chapter_id FROM team_members tm JOIN teams t ON t.id = tm.team_id
				WHERE tm.user_id = $1 AND t.chapter_id IS NOT NULL) x`, userID)
		if err != nil {
			return nil, err
		}
		a.ChapterScopes, err = collect(rows)
		if err != nil {
			return nil, err
		}
	}
	return a, nil
}

// UserByIdentity finds the user linked to an external identity.
func (r *Repo) UserByIdentity(ctx context.Context, provider, subject string) (*User, error) {
	var id string
	err := r.db.QueryRow(ctx,
		`SELECT user_id FROM identities WHERE provider = $1 AND subject = $2`,
		provider, subject).Scan(&id)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	return r.UserByID(ctx, id)
}

// UpsertOAuthUser finds-or-creates a user by email and links the identity.
func (r *Repo) UpsertOAuthUser(ctx context.Context, provider, subject, email, name string) (*User, error) {
	u, err := r.UserByEmail(ctx, email)
	if errors.Is(err, ErrNotFound) {
		var id string
		if err := r.db.QueryRow(ctx,
			`INSERT INTO users (email, display_name, is_active) VALUES ($1,$2,true) RETURNING id`,
			email, name).Scan(&id); err != nil {
			return nil, err
		}
		u, err = r.UserByID(ctx, id)
		if err != nil {
			return nil, err
		}
	} else if err != nil {
		return nil, err
	}
	if _, err := r.db.Exec(ctx,
		`INSERT INTO identities (user_id, provider, subject) VALUES ($1,$2,$3)
		 ON CONFLICT (provider, subject) DO NOTHING`,
		u.ID, provider, subject); err != nil {
		return nil, err
	}
	return u, nil
}

func collect(rows pgx.Rows) ([]string, error) {
	defer rows.Close()
	var out []string
	for rows.Next() {
		var s string
		if err := rows.Scan(&s); err != nil {
			return nil, err
		}
		out = append(out, s)
	}
	return out, rows.Err()
}
