package httpapi

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"testing"
	"time"
)

func stripeSig(secret, ts string, payload []byte) string {
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write([]byte(ts + "." + string(payload)))
	return "t=" + ts + ",v1=" + hex.EncodeToString(mac.Sum(nil))
}

func TestVerifyStripeSig(t *testing.T) {
	secret := "whsec_test"
	payload := []byte(`{"type":"payment_intent.succeeded"}`)
	now := time.Unix(1_700_000_000, 0)
	ts := "1700000000"

	if !verifyStripeSig(stripeSig(secret, ts, payload), payload, secret, now) {
		t.Error("a valid signature should verify")
	}
	if verifyStripeSig(stripeSig("whsec_wrong", ts, payload), payload, secret, now) {
		t.Error("a wrong-secret signature must fail")
	}
	if verifyStripeSig(stripeSig(secret, ts, payload), []byte(`{"type":"evil"}`), secret, now) {
		t.Error("a tampered payload must fail")
	}
	if verifyStripeSig(stripeSig(secret, ts, payload), payload, secret, now.Add(10*time.Minute)) {
		t.Error("a stale timestamp (>5m) must fail")
	}
	if verifyStripeSig("", payload, secret, now) {
		t.Error("an empty header must fail")
	}
	if verifyStripeSig("t=1700000000", payload, secret, now) {
		t.Error("a header with no v1 signature must fail")
	}
}

func TestMapSubStatus(t *testing.T) {
	cases := map[string]string{"active": "active", "trialing": "active", "paused": "paused", "canceled": "cancelled", "past_due": "failed", "unpaid": "failed"}
	for in, want := range cases {
		if got := mapSubStatus(in); got != want {
			t.Errorf("mapSubStatus(%q)=%q want %q", in, got, want)
		}
	}
}
