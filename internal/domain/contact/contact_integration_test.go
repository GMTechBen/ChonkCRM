//go:build integration

package contact

import (
	"context"
	"testing"

	"gitlab.com/gmtech1/opencrm/internal/testutil"
)

func ptr[T any](v T) *T { return &v }

// TestContactCreateUpdateWithComms covers creating a contact with emails +
// addresses + birth date, then updating (replacing emails, changing lifecycle).
func TestContactCreateUpdateWithComms(t *testing.T) {
	pool := testutil.Pool(t)
	ctx := context.Background()
	s := NewService(pool)

	email := "c-" + testutil.Rand() + "@example.com"
	c, err := s.Create(ctx, Input{
		Kind:        "person",
		FirstName:   ptr("Ada"),
		LastName:    ptr("Test"),
		DisplayName: ptr("Ada Test"),
		BirthDate:   ptr("1990-05-15"),
		Emails:      &[]Email{{Address: email, IsPrimary: true}},
		Addresses:   &[]Address{{Line1: "1 Trail Rd", Line2: "Apt 2", City: "Bend", Region: "OR", PostalCode: "97701", Country: "US"}},
	})
	if err != nil {
		t.Fatalf("Create: %v", err)
	}
	t.Cleanup(func() { _, _ = pool.Exec(ctx, `DELETE FROM contacts WHERE id=$1`, c.ID) })

	got, err := s.Get(ctx, c.ID)
	if err != nil {
		t.Fatalf("Get: %v", err)
	}
	if got.BirthDate == nil || *got.BirthDate != "1990-05-15" {
		t.Errorf("birth_date=%v, want 1990-05-15", got.BirthDate)
	}
	if len(got.Emails) != 1 || got.Emails[0].Address != email {
		t.Errorf("emails=%+v", got.Emails)
	}
	if len(got.Addresses) != 1 || got.Addresses[0].Line2 != "Apt 2" || got.Addresses[0].Country != "US" {
		t.Errorf("addresses=%+v (line2/country not persisted?)", got.Addresses)
	}

	// Update: change lifecycle and replace the email set.
	newEmail := "c2-" + testutil.Rand() + "@example.com"
	if _, err := s.Update(ctx, c.ID, Input{
		LifecycleStage: ptr("donor"),
		Emails:         &[]Email{{Address: newEmail, IsPrimary: true}},
	}); err != nil {
		t.Fatalf("Update: %v", err)
	}
	after, _ := s.Get(ctx, c.ID)
	if after.LifecycleStage == nil || *after.LifecycleStage != "donor" {
		t.Errorf("lifecycle=%v, want donor", after.LifecycleStage)
	}
	if len(after.Emails) != 1 || after.Emails[0].Address != newEmail {
		t.Errorf("emails after replace=%+v, want just %s", after.Emails, newEmail)
	}
}
