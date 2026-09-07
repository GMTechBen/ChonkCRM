//go:build integration

package comms

import (
	"context"
	"testing"

	"gitlab.com/gmtech1/opencrm/internal/testutil"
)

// TestSuppressionList verifies the three suppression sources are all surfaced with
// the correct human reason, and that a contact suppressed by more than one source
// appears exactly once (dedup).
func TestSuppressionList(t *testing.T) {
	pool := testutil.Pool(t)
	ctx := context.Background()
	svc := &Service{db: pool} // SuppressionList only touches the DB.

	mkContact := func(dne bool) string {
		var id string
		if err := pool.QueryRow(ctx,
			`INSERT INTO contacts (kind, display_name, do_not_email, source) VALUES ('person','ITest Supp',$1,'itest') RETURNING id::text`,
			dne).Scan(&id); err != nil {
			t.Fatalf("insert contact: %v", err)
		}
		t.Cleanup(func() { _, _ = pool.Exec(ctx, `DELETE FROM contacts WHERE id=$1`, id) })
		// give each a primary email so the roster shows an address
		_, _ = pool.Exec(ctx, `INSERT INTO emails (contact_id, address, is_primary) VALUES ($1,$2,true)`, id, "supp-"+testutil.Rand()+"@example.com")
		return id
	}
	addBounce := func(cid string) {
		var sendID string
		if err := pool.QueryRow(ctx,
			`INSERT INTO email_sends (contact_id, to_email, status) VALUES ($1,'x@example.com','sent') RETURNING id::text`, cid).Scan(&sendID); err != nil {
			t.Fatalf("insert email_send: %v", err)
		}
		testutil.Exec(t, pool, `INSERT INTO email_events (email_send_id, type) VALUES ($1,'bounce')`, sendID)
	}

	cDNE := mkContact(true)   // do_not_email
	cUnsub := mkContact(false) // all/email pref off
	testutil.Exec(t, pool, `INSERT INTO communication_preferences (contact_id, topic, channel, subscribed) VALUES ($1,'all','email',false)`, cUnsub)
	cBounce := mkContact(false)
	addBounce(cBounce)
	cBoth := mkContact(true) // do_not_email AND a bounce → must appear once
	addBounce(cBoth)

	rows, err := svc.SuppressionList(ctx)
	if err != nil {
		t.Fatalf("SuppressionList: %v", err)
	}
	byContact := map[string][]string{}
	for _, r := range rows {
		byContact[r.ContactID] = append(byContact[r.ContactID], r.Reason)
	}
	want := map[string]string{cDNE: "do_not_email", cUnsub: "unsubscribed", cBounce: "bounced"}
	for cid, reason := range want {
		got := byContact[cid]
		if len(got) != 1 {
			t.Errorf("contact %s: got reasons %v, want exactly [%s]", cid, got, reason)
			continue
		}
		if got[0] != reason {
			t.Errorf("contact %s: reason %q, want %q", cid, got[0], reason)
		}
	}
	// Dedup: the doubly-suppressed contact appears exactly once.
	if n := len(byContact[cBoth]); n != 1 {
		t.Errorf("doubly-suppressed contact appears %d times, want 1 (dedup broken)", n)
	}
}
