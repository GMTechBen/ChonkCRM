//go:build integration

package integration

import (
	"context"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"gitlab.com/gmtech1/opencrm/internal/auth"
	"gitlab.com/gmtech1/opencrm/internal/httpapi"
	"gitlab.com/gmtech1/opencrm/internal/testutil"
)

// TestHTTPPermissionEnforcement stands up the real Huma router against the test DB
// and fires HTTP requests as differently-scoped API keys, asserting that every
// route is gated by the right permission: unauthenticated → 401, wrong scope →
// 403, correct scope (incl. module wildcard and superuser) → 200.
func TestHTTPPermissionEnforcement(t *testing.T) {
	s := newServices(t)
	ctx := context.Background()

	issuer := auth.NewTokenIssuer("itest-secret", time.Hour)
	repo := auth.NewRepo(s.DB)
	keys := auth.NewAPIKeyAuth(s.DB)

	handler, _ := httpapi.New(httpapi.Deps{
		DB: s.DB, Log: slog.Default(),
		APIKeys:  keys,
		Provider: auth.NewProvider(issuer, repo),
		Auth:     auth.NewService(issuer, repo),
		Contacts: s.Contacts, Core: s.Core, Fundraising: s.Fundraising,
		GiftCards: s.GiftCards, Commerce: s.Commerce, Membership: s.Membership,
		Events: s.Events, Pledges: s.Pledges, Cases: s.Cases, Tasks: s.Tasks,
		Lists: s.Lists, Geo: s.Geo,
	})
	srv := httptest.NewServer(handler)
	t.Cleanup(srv.Close)

	mkKey := func(perms ...string) string {
		id, raw, err := keys.Generate(ctx, "itest "+testutil.Rand(), perms, "", "")
		if err != nil {
			t.Fatalf("generate key: %v", err)
		}
		t.Cleanup(func() { _, _ = s.DB.Exec(ctx, `DELETE FROM api_keys WHERE id=$1`, id) })
		return raw
	}
	readKey := mkKey("contacts.read")   // narrow scope
	commWild := mkKey("commerce.*")     // module wildcard
	adminKey := mkKey("*")              // superuser

	status := func(method, path, key, body string) int {
		var rdr io.Reader = http.NoBody
		if body != "" {
			rdr = strings.NewReader(body)
		}
		r, _ := http.NewRequest(method, srv.URL+path, rdr)
		if key != "" {
			r.Header.Set("X-API-Key", key)
		}
		if body != "" {
			r.Header.Set("Content-Type", "application/json")
		}
		resp, err := http.DefaultClient.Do(r)
		if err != nil {
			t.Fatalf("request %s %s: %v", method, path, err)
		}
		resp.Body.Close()
		return resp.StatusCode
	}

	// A valid contact body so the write test reaches the permission check (rather
	// than failing Huma's input validation first).
	validContact := `{"kind":"person","first_name":"Perm","last_name":"Test","display_name":"Perm Test"}`

	cases := []struct {
		name              string
		method, path, key string
		body              string
		want              int
	}{
		{"unauthenticated is rejected", "GET", "/contacts?q=a", "", "", 401},
		{"contacts.read can read contacts", "GET", "/contacts?q=a", readKey, "", 200},
		{"contacts.read cannot write contacts", "POST", "/contacts", readKey, validContact, 403},
		{"contacts.read cannot read gift cards", "GET", "/gift-cards", readKey, "", 403},
		{"commerce.* wildcard can read gift cards", "GET", "/gift-cards", commWild, "", 200},
		{"commerce.* cannot read donations", "GET", "/reports/dashboard", commWild, "", 403},
		{"superuser can read gift cards", "GET", "/gift-cards", adminKey, "", 200},
		{"superuser can read donations dashboard", "GET", "/reports/dashboard", adminKey, "", 200},
		{"superuser can read funds", "GET", "/funds", adminKey, "", 200},
		{"invalid key is unauthenticated", "GET", "/contacts?q=a", "ocrm_bogus", "", 401},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			if got := status(c.method, c.path, c.key, c.body); got != c.want {
				t.Errorf("%s %s → %d, want %d", c.method, c.path, got, c.want)
			}
		})
	}
}
