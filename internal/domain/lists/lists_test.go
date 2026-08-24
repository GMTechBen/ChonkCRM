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
