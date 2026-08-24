package importer

import "testing"

// greenReport builds a report where every pair reconciles, for tweaking in tests.
func greenReport() *Report {
	p := Pair{Source: 1, Target: 1}
	return &Report{
		Contacts: p, Emails: p, Phones: p, Addresses: p, Tags: p, Funds: p,
		Contributions: p, Recurring: p, StripeSubs: p, DonationPages: p, P2PPages: p,
		MembershipTypes: p, Memberships: p, Events: p, Registrations: p, PromoCodes: p,
		Products: p, Opportunities: p,
		SourceContributedCents: 40000, TargetContributedCents: 40000,
	}
}

func TestParityGatePasses(t *testing.T) {
	c := greenReport().Check()
	if !c.OK {
		var bad []string
		for _, l := range c.Lines {
			if !l.OK {
				bad = append(bad, l.Name)
			}
		}
		t.Fatalf("expected PASS, failed lines: %v", bad)
	}
}

func TestParityGateFailsOnEntityMismatch(t *testing.T) {
	r := greenReport()
	r.Contacts.Target = 9253 // one contact lost
	r.Contacts.Source = 9254
	c := r.Check()
	if c.OK {
		t.Fatal("expected FAIL when contacts mismatch")
	}
	found := false
	for _, l := range c.Lines {
		if l.Name == "contacts" {
			found = true
			if l.OK {
				t.Error("contacts line should be marked not-OK")
			}
		}
	}
	if !found {
		t.Error("contacts line missing from check")
	}
}

func TestParityGateFailsOnMoneyMismatch(t *testing.T) {
	r := greenReport()
	r.TargetContributedCents = 39999 // one cent off
	if r.Check().OK {
		t.Fatal("expected FAIL on money mismatch")
	}
}

func TestParityGateFailsOnStripeMismatch(t *testing.T) {
	r := greenReport()
	r.StripeSubs.Source = 5 // 5 stripe recurs but only 1 adopted
	r.StripeSubs.Target = 1
	c := r.Check()
	if c.OK {
		t.Fatal("expected FAIL when stripe subs not fully adopted")
	}
	for _, l := range c.Lines {
		if l.Name == "stripe_subs_adopted" && l.OK {
			t.Error("stripe_subs_adopted should be not-OK")
		}
	}
}

func TestCiviRecurStatus(t *testing.T) {
	cases := map[int64]string{1: "completed", 3: "cancelled", 4: "failed", 5: "active", 99: "active", 0: "active"}
	for id, want := range cases {
		if got := civiRecurStatus(id); got != want {
			t.Errorf("civiRecurStatus(%d) = %q, want %q", id, got, want)
		}
	}
}

func TestCiviFrequency(t *testing.T) {
	// Known units pass through; anything else falls back to month.
	for in, want := range map[string]string{
		"month": "month", "year": "year", "week": "week", "day": "day", "fortnight": "month", "": "month",
	} {
		if got := civiFrequency(in); got != want {
			t.Errorf("civiFrequency(%q) = %q, want %q", in, got, want)
		}
	}
}

func TestCiviContribStatus(t *testing.T) {
	if civiContribStatus(1) != "completed" {
		t.Errorf("status 1 should be completed, got %q", civiContribStatus(1))
	}
	// A non-completed status must not equal completed (so money reconciliation
	// only counts completed gifts).
	if civiContribStatus(2) == "completed" {
		t.Error("status 2 (pending) must not be completed")
	}
}

func TestKindFromCivi(t *testing.T) {
	for in, want := range map[string]string{
		"Organization": "organization", "Household": "household",
		"Individual": "person", "": "person",
	} {
		if got := kindFromCivi(in); got != want {
			t.Errorf("kindFromCivi(%q) = %q, want %q", in, got, want)
		}
	}
}

func TestSlugify(t *testing.T) {
	s := slugify("General Donation!", 7)
	if s == "" {
		t.Fatal("slug empty")
	}
	// Slug should be lowercased and free of spaces.
	for _, r := range s {
		if r >= 'A' && r <= 'Z' {
			t.Errorf("slug has uppercase: %q", s)
			break
		}
	}
	if containsSpace(s) {
		t.Errorf("slug has space: %q", s)
	}
}

func TestFirstNonEmptyPtr(t *testing.T) {
	a, b := "", "sub_123"
	if got := firstNonEmptyPtr(&a, &b); got != "sub_123" {
		t.Errorf("got %q, want sub_123", got)
	}
	if got := firstNonEmptyPtr(nil, nil); got != "" {
		t.Errorf("got %q, want empty", got)
	}
	sp := "  trimmed  "
	if got := firstNonEmptyPtr(&sp); got != "trimmed" {
		t.Errorf("got %q, want trimmed", got)
	}
}

func containsSpace(s string) bool {
	for _, r := range s {
		if r == ' ' {
			return true
		}
	}
	return false
}
