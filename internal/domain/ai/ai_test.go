package ai

import (
	"strings"
	"testing"
)

func ptr(i int) *int { return &i }

func TestRFMScore(t *testing.T) {
	tests := []struct {
		name       string
		freq       int
		lifetime   int64
		recency    *int
		wantScore  int
		wantTier   string
	}{
		{"never given", 0, 0, nil, 0, "New"},
		{"one small recent gift", 1, 2500, ptr(10), 40 + 5 + 5, "Loyal"},       // 50
		{"champion: frequent, large, recent", 12, 250000, ptr(5), 100, "Champion"}, // 40+30+30=100
		{"lapsed big donor", 1, 120000, ptr(900), 5 + 5 + 30, "Promising"},   // 40
		{"dormant tiny old", 1, 500, ptr(800), 5 + 5 + 5, "Dormant"},         // 15
		{"mid frequency mid money", 5, 60000, ptr(100), 25 + 20 + 20, "Loyal"}, // 65
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			score, tier := rfmScore(tc.freq, tc.lifetime, tc.recency)
			if score != tc.wantScore {
				t.Errorf("score = %d, want %d", score, tc.wantScore)
			}
			if tier != tc.wantTier {
				t.Errorf("tier = %q, want %q", tier, tc.wantTier)
			}
		})
	}
}

func TestRFMScoreCappedAt100(t *testing.T) {
	// Max of each band sums to exactly 100; ensure never exceeds.
	score, tier := rfmScore(9999, 9_999_999, ptr(0))
	if score != 100 {
		t.Fatalf("score = %d, want 100", score)
	}
	if tier != "Champion" {
		t.Fatalf("tier = %q, want Champion", tier)
	}
}

func TestRFMTierBoundaries(t *testing.T) {
	// recency 200 -> 25, freq 2 -> 12, money 10000 -> 10 = 47 -> Promising.
	score, tier := rfmScore(2, 10000, ptr(200))
	if score != 47 {
		t.Fatalf("score = %d, want 47", score)
	}
	if tier != "Promising" {
		t.Errorf("tier = %q, want Promising", tier)
	}
}

func TestVecLiteral(t *testing.T) {
	got := vecLiteral([]float32{0.5, -1, 2.25})
	want := "[0.5,-1,2.25]"
	if got != want {
		t.Errorf("vecLiteral = %q, want %q", got, want)
	}
	if vecLiteral(nil) != "[]" {
		t.Errorf("empty vecLiteral = %q, want []", vecLiteral(nil))
	}
}

func TestSnippet(t *testing.T) {
	if got := snippet("hello\nworld", 100); got != "hello · world" {
		t.Errorf("snippet newline = %q", got)
	}
	long := snippet("abcdefghij", 5)
	if long != "abcde…" {
		t.Errorf("snippet truncate = %q, want abcde…", long)
	}
}

func TestParseDraft(t *testing.T) {
	d := parseDraft("Subject: Hello there\n\nBody line one\nBody line two", "Dana")
	if d.Subject != "Hello there" {
		t.Errorf("subject = %q", d.Subject)
	}
	if d.Body != "Body line one\nBody line two" {
		t.Errorf("body = %q", d.Body)
	}

	// No subject line -> whole text is the body.
	d2 := parseDraft("Just a body with no subject", "Dana")
	if d2.Subject != "" || d2.Body != "Just a body with no subject" {
		t.Errorf("no-subject parse = %+v", d2)
	}
}

func TestContactContent(t *testing.T) {
	c := contactContent("Dana Rider", "person", "donor", "dana@example.org", "sawyer, volunteer", "signed waiver")
	for _, want := range []string{"Dana Rider", "donor", "dana@example.org", "sawyer", "signed waiver"} {
		if !strings.Contains(c, want) {
			t.Errorf("content missing %q: %s", want, c)
		}
	}
	// person kind is not annotated (only non-person kinds).
	if strings.Contains(c, "(person)") {
		t.Errorf("person kind should not be annotated: %s", c)
	}
	org := contactContent("Cascade Org", "organization", "", "", "", "")
	if !strings.Contains(org, "(organization)") {
		t.Errorf("org kind should be annotated: %s", org)
	}
}
