//go:build integration

// Package testutil provides a Postgres connection + fixtures for integration
// tests. These tests are gated behind the `integration` build tag so the default
// `go test ./...` (DB-less CI) skips them. Run against the dev stack with:
//
//	OPENCRM_TEST_DSN=postgres://opencrm:opencrm@host.docker.internal:5455/opencrm?sslmode=disable \
//	  go test -tags=integration ./...
//
// Every fixture uses a random suffix and is cleaned up via t.Cleanup, so tests
// are isolated and repeatable against a shared (dev/demo) database.
package testutil

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"os"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

const defaultDSN = "postgres://opencrm:opencrm@host.docker.internal:5455/opencrm?sslmode=disable"

// Pool connects to the test database, skipping the test if unreachable.
func Pool(t *testing.T) *pgxpool.Pool {
	t.Helper()
	dsn := os.Getenv("OPENCRM_TEST_DSN")
	if dsn == "" {
		dsn = defaultDSN
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	pool, err := pgxpool.New(ctx, dsn)
	if err != nil {
		t.Skipf("no test DB (%v)", err)
	}
	if err := pool.Ping(ctx); err != nil {
		pool.Close()
		t.Skipf("test DB unreachable at %s (%v)", dsn, err)
	}
	t.Cleanup(pool.Close)
	return pool
}

// Rand returns a short random hex token for unique fixture values.
func Rand() string {
	b := make([]byte, 6)
	_, _ = rand.Read(b)
	return hex.EncodeToString(b)
}

// NewContact inserts a person contact and registers cleanup. Returns its id.
func NewContact(t *testing.T, pool *pgxpool.Pool, name string) string {
	t.Helper()
	ctx := context.Background()
	var id string
	err := pool.QueryRow(ctx,
		`INSERT INTO contacts (kind, first_name, last_name, display_name, source)
		 VALUES ('person',$1,'Test',$1||' Test','itest') RETURNING id::text`, name).Scan(&id)
	if err != nil {
		t.Fatalf("NewContact: %v", err)
	}
	t.Cleanup(func() { _, _ = pool.Exec(ctx, `DELETE FROM contacts WHERE id=$1`, id) })
	return id
}

// Exec runs a statement and fails the test on error (for fixture setup).
func Exec(t *testing.T, pool *pgxpool.Pool, sql string, args ...any) {
	t.Helper()
	if _, err := pool.Exec(context.Background(), sql, args...); err != nil {
		t.Fatalf("exec %q: %v", sql, err)
	}
}
