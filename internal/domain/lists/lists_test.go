package lists

import (
	"strings"
	"testing"
)

func TestBuildFilterBase(t *testing.T) {
	// Empty filter still excludes soft-deleted rows.
	where, args := buildFilter(map[string]any{})
	if !strings.Contains(where, "deleted_at IS NULL") {
		t.Errorf("base filter missing soft-delete guard: %q", where)
	}
	if len(args) != 0 {
		t.Errorf("empty filter should have no args, got %v", args)
	}
}

func TestBuildFilterChapterAndTag(t *testing.T) {
	where, args := buildFilter(map[string]any{
		"chapter_id": "11111111-1111-1111-1111-111111111111",
		"tag_id":     "22222222-2222-2222-2222-222222222222",
	})
	if !strings.Contains(where, "primary_chapter_id = $") {
		t.Errorf("chapter clause missing: %q", where)
	}
	if !strings.Contains(where, "taggables") {
		t.Errorf("tag clause missing: %q", where)
	}
	if len(args) != 2 {
		t.Errorf("expected 2 args, got %d: %v", len(args), args)
	}
}

func TestBuildFilterVolunteerTargeting(t *testing.T) {
	// The "certified sawyers" use case: has_skill + has_cert (non-expired).
	where, args := buildFilter(map[string]any{
		"has_skill": "33333333-3333-3333-3333-333333333333",
		"has_cert":  "44444444-4444-4444-4444-444444444444",
	})
	if !strings.Contains(where, "contact_skills") {
		t.Errorf("has_skill clause missing: %q", where)
	}
	if !strings.Contains(where, "contact_certifications") {
		t.Errorf("has_cert clause missing: %q", where)
	}
	// Certification must exclude expired badges.
	if !strings.Contains(where, "expires_at") {
		t.Errorf("cert clause must check expiry: %q", where)
	}
	if len(args) != 2 {
		t.Errorf("expected 2 args, got %d", len(args))
	}
}

func TestBuildFilterGiving(t *testing.T) {
	// JSON numbers arrive as float64.
	where, args := buildFilter(map[string]any{
		"giving_total_gte":      float64(100000),
		"gift_count_gte":        float64(3),
		"last_gift_within_days": float64(365),
		"gave_to_campaign":      "11111111-1111-1111-1111-111111111111",
		"gave_to_fund":          "22222222-2222-2222-2222-222222222222",
		"has_recurring":         true,
		"membership_tier":       "gold",
	})
	for _, frag := range []string{
		"sum(p.amount_cents)", "count(DISTINCT o.id)", "::interval",
		"o.campaign_id=$", "oi.fund_id=$", "recurring_plans", "membership_types", "mt.tier=$",
	} {
		if !strings.Contains(where, frag) {
			t.Errorf("giving filter missing %q in: %q", frag, where)
		}
	}
	// Money threshold must be passed as an integer cents value.
	found := false
	for _, a := range args {
		if v, ok := a.(int64); ok && v == 100000 {
			found = true
		}
	}
	if !found {
		t.Errorf("giving_total_gte should pass 100000 cents as int64, got %v", args)
	}
}

func TestBuildFilterNeverGave(t *testing.T) {
	w1, _ := buildFilter(map[string]any{"never_gave": true})
	if !strings.Contains(w1, "NOT ") || !strings.Contains(w1, "EXISTS") {
		t.Errorf("never_gave=true should be NOT EXISTS: %q", w1)
	}
	w2, _ := buildFilter(map[string]any{"never_gave": false})
	if strings.Contains(w2, "NOT ") {
		t.Errorf("never_gave=false should be a plain EXISTS: %q", w2)
	}
}

func TestBuildFilterWindowedThisYear(t *testing.T) {
	where, args := buildFilter(map[string]any{"window": "this_year", "window_giving_gte": float64(50000)})
	if !strings.Contains(where, "date_trunc('year', now())") {
		t.Errorf("this_year predicate missing: %q", where)
	}
	if !strings.Contains(where, "sum(p.amount_cents)") {
		t.Errorf("windowed sum subquery missing: %q", where)
	}
	found := false
	for _, a := range args {
		if v, ok := a.(int64); ok && v == 50000 {
			found = true
		}
	}
	if !found {
		t.Errorf("windowed amount arg missing: %v", args)
	}
}

func TestBuildFilterWindowedCustomArgOrder(t *testing.T) {
	// Custom-window bounds must be appended BEFORE the amount comparison so the
	// placeholders line up ($start, $end, then $amount).
	where, args := buildFilter(map[string]any{
		"window": "custom", "window_start": "2025-01-01", "window_end": "2025-12-31",
		"window_giving_gte": float64(25000),
	})
	if len(args) != 3 {
		t.Fatalf("expected 3 args (start, end, amount), got %d: %v", len(args), args)
	}
	if args[0] != "2025-01-01" || args[1] != "2025-12-31" {
		t.Errorf("custom bounds must come first, got %v", args)
	}
	if v, ok := args[2].(int64); !ok || v != 25000 {
		t.Errorf("amount must be the last arg as int64, got %v", args[2])
	}
	for i := 1; i <= len(args); i++ {
		if !strings.Contains(where, "$"+itoa(i)) {
			t.Errorf("missing placeholder $%d in: %q", i, where)
		}
	}
}

func TestBuildFilterWindowedNoOrphanArgs(t *testing.T) {
	// A window with no amount/count requested must not append orphaned custom-date
	// args (which would break the prepared statement).
	_, args := buildFilter(map[string]any{"window": "custom", "window_start": "2025-01-01"})
	if len(args) != 0 {
		t.Errorf("window without an amount/count should add no args, got %v", args)
	}
}

func TestBuildFilterPlaceholdersAreSequential(t *testing.T) {
	where, args := buildFilter(map[string]any{
		"q":          "trail",
		"chapter_id": "11111111-1111-1111-1111-111111111111",
	})
	// Placeholders should be $1..$N with no gaps/dupes beyond intended reuse.
	for i := 1; i <= len(args); i++ {
		if !strings.Contains(where, "$"+itoa(i)) {
			t.Errorf("missing placeholder $%d in: %q", i, where)
		}
	}
}
