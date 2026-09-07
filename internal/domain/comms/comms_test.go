package comms

import "testing"

func TestNormalizeSuppressionReason(t *testing.T) {
	cases := map[string]string{
		"bounce":       "bounced",
		"unsub":        "unsubscribed",
		"do_not_email": "do_not_email", // pass-through
		"":             "",
		"anything":     "anything",
	}
	for in, want := range cases {
		if got := normalizeSuppressionReason(in); got != want {
			t.Errorf("normalizeSuppressionReason(%q)=%q, want %q", in, got, want)
		}
	}
}
