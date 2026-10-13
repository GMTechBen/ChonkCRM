package auth

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"gitlab.com/gmtech1/chonk/internal/platform/ports"
)

// APIKeyAuth issues and verifies scoped API keys (machine credentials). The full
// secret is shown once at creation; only its SHA-256 hash is stored.
type APIKeyAuth struct{ db *pgxpool.Pool }

// NewAPIKeyAuth builds the service.
func NewAPIKeyAuth(db *pgxpool.Pool) *APIKeyAuth { return &APIKeyAuth{db: db} }

// APIKeyInfo is a non-secret view of a key.
type APIKeyInfo struct {
	ID          string     `json:"id"`
	Name        string     `json:"name"`
	Prefix      string     `json:"prefix"`
	Permissions []string   `json:"permissions"`
	Revoked     bool       `json:"revoked"`
	ExpiresAt   *time.Time `json:"expires_at,omitempty"`
}

func hashKey(raw string) string {
	sum := sha256.Sum256([]byte(raw))
	return hex.EncodeToString(sum[:])
}

// Generate creates a key and returns (id, fullSecret). The secret is not stored.
// expiresAt is optional; nil means the key never expires.
func (a *APIKeyAuth) Generate(ctx context.Context, name string, permissions []string, chapterID, createdBy string, expiresAt *time.Time) (string, string, error) {
	b := make([]byte, 24)
	if _, err := rand.Read(b); err != nil {
		return "", "", err
	}
	full := "ocrm_" + hex.EncodeToString(b)
	prefix := full[:13]
	if permissions == nil {
		permissions = []string{}
	}
	var id string
	err := a.db.QueryRow(ctx, `INSERT INTO api_keys (name, prefix, key_hash, permissions, chapter_id, created_by, expires_at)
		VALUES ($1,$2,$3,$4,NULLIF($5,'')::uuid,NULLIF($6,'')::uuid,$7) RETURNING id::text`,
		name, prefix, hashKey(full), permissions, chapterID, createdBy, expiresAt).Scan(&id)
	if err != nil {
		return "", "", err
	}
	return id, full, nil
}

// Verify resolves a raw API key to a Principal. The principal's SubjectID is the
// staff user who owns the key (api_keys.created_by), not the key id itself — so
// actor-attributed writes (notes.author_id, tasks.assignee_id, activities.
// created_by, …) reference a real users row. When a key has no owner, SubjectID
// is empty and those FK columns fall back to NULL (all such inserts use
// NULLIF(...,'')).
func (a *APIKeyAuth) Verify(ctx context.Context, raw string) (*ports.Principal, error) {
	var id, chapterID, ownerID string
	var perms []string
	err := a.db.QueryRow(ctx,
		`SELECT id::text, permissions, COALESCE(chapter_id::text,''), COALESCE(created_by::text,'') FROM api_keys
		 WHERE key_hash=$1 AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > now())`,
		hashKey(raw)).Scan(&id, &perms, &chapterID, &ownerID)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrInvalidCredentials
	}
	if err != nil {
		return nil, err
	}
	_, _ = a.db.Exec(ctx, `UPDATE api_keys SET last_used_at=now() WHERE id=$1`, id)
	p := &ports.Principal{SubjectID: ownerID, Kind: "apikey", Permissions: perms, MFAVerified: true}
	if chapterID != "" {
		p.ChapterScopes = []string{chapterID}
	}
	return p, nil
}

// List returns non-secret key info.
func (a *APIKeyAuth) List(ctx context.Context) ([]APIKeyInfo, error) {
	rows, err := a.db.Query(ctx,
		`SELECT id::text, name, prefix, permissions, revoked_at IS NOT NULL, expires_at FROM api_keys ORDER BY created_at DESC`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []APIKeyInfo{}
	for rows.Next() {
		var k APIKeyInfo
		if err := rows.Scan(&k.ID, &k.Name, &k.Prefix, &k.Permissions, &k.Revoked, &k.ExpiresAt); err != nil {
			return nil, err
		}
		out = append(out, k)
	}
	return out, rows.Err()
}

// Revoke disables a key.
func (a *APIKeyAuth) Revoke(ctx context.Context, id string) error {
	_, err := a.db.Exec(ctx, `UPDATE api_keys SET revoked_at=now() WHERE id=$1`, id)
	return err
}
