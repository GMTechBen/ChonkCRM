//go:build integration

package auth

import (
	"context"
	"testing"

	"gitlab.com/gmtech1/chonk/internal/testutil"
)

// TestAPIKeyVerifyResolvesOwner locks in the fix for the actor-attribution bug:
// an API key's principal SubjectID must be the staff user who owns the key
// (api_keys.created_by), so actor-written FK columns (notes.author_id,
// tasks.assignee_id, …) reference a real users row — not the api-key id.
func TestAPIKeyVerifyResolvesOwner(t *testing.T) {
	pool := testutil.Pool(t)
	ctx := context.Background()
	auth := NewAPIKeyAuth(pool)

	// A staff user to own the key.
	var uid string
	if err := pool.QueryRow(ctx, `INSERT INTO users (email, display_name) VALUES ($1,'ITest Owner') RETURNING id::text`,
		"itest-"+testutil.Rand()+"@example.com").Scan(&uid); err != nil {
		t.Fatalf("insert user: %v", err)
	}
	t.Cleanup(func() { _, _ = pool.Exec(ctx, `DELETE FROM users WHERE id=$1`, uid) })

	// Owned key → SubjectID resolves to the owner user.
	keyID, raw, err := auth.Generate(ctx, "itest owned", []string{"contacts.read"}, "", uid, nil)
	if err != nil {
		t.Fatalf("generate: %v", err)
	}
	t.Cleanup(func() { _, _ = pool.Exec(ctx, `DELETE FROM api_keys WHERE id=$1`, keyID) })

	p, err := auth.Verify(ctx, raw)
	if err != nil {
		t.Fatalf("verify: %v", err)
	}
	if p.SubjectID != uid {
		t.Errorf("SubjectID=%q, want owner user %q (the api-key id would break FK writes)", p.SubjectID, uid)
	}
	if p.Kind != "apikey" {
		t.Errorf("Kind=%q, want apikey", p.Kind)
	}
	if len(p.Permissions) != 1 || p.Permissions[0] != "contacts.read" {
		t.Errorf("Permissions=%v, want [contacts.read] (scope must come from the key, unchanged)", p.Permissions)
	}

	// Ownerless key → SubjectID empty (falls back to NULL in FK writes, no error).
	keyID2, raw2, err := auth.Generate(ctx, "itest ownerless", []string{"contacts.read"}, "", "", nil)
	if err != nil {
		t.Fatalf("generate ownerless: %v", err)
	}
	t.Cleanup(func() { _, _ = pool.Exec(ctx, `DELETE FROM api_keys WHERE id=$1`, keyID2) })
	p2, err := auth.Verify(ctx, raw2)
	if err != nil {
		t.Fatalf("verify ownerless: %v", err)
	}
	if p2.SubjectID != "" {
		t.Errorf("ownerless key SubjectID=%q, want empty", p2.SubjectID)
	}
}
