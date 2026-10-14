package httpapi

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"io"
	"net/http"
	"strconv"
	"strings"
	"time"
)

// stripeWebhookHandler ingests Stripe webhook events (payment + subscription status
// sync). It verifies the Stripe-Signature against STRIPE_WEBHOOK_SECRET using Stripe's
// t=,v1= HMAC-SHA256 scheme. Returns 503 until the secret is configured, so it stays
// inert on the default manual processor. Mounted raw (not Huma) so we see the exact
// request bytes the signature covers.
func stripeWebhookHandler(d Deps) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if d.StripeWebhookSecret == "" {
			http.Error(w, "stripe webhooks not configured", http.StatusServiceUnavailable)
			return
		}
		body, err := io.ReadAll(io.LimitReader(r.Body, 1<<20))
		if err != nil {
			http.Error(w, "read error", http.StatusBadRequest)
			return
		}
		if !verifyStripeSig(r.Header.Get("Stripe-Signature"), body, d.StripeWebhookSecret, time.Now()) {
			http.Error(w, "signature verification failed", http.StatusBadRequest)
			return
		}

		var ev struct {
			Type string `json:"type"`
			Data struct {
				Object struct {
					ID            string `json:"id"`
					Status        string `json:"status"`
					PaymentIntent string `json:"payment_intent"` // present on charge.* events
				} `json:"object"`
			} `json:"data"`
		}
		if err := json.Unmarshal(body, &ev); err != nil {
			http.Error(w, "bad json", http.StatusBadRequest)
			return
		}
		ctx := r.Context()
		o := ev.Data.Object
		switch ev.Type {
		case "payment_intent.succeeded":
			_ = d.Fundraising.MarkPaymentByTxn(ctx, o.ID, "completed")
		case "payment_intent.payment_failed":
			_ = d.Fundraising.MarkPaymentByTxn(ctx, o.ID, "failed")
		case "charge.refunded":
			_ = d.Fundraising.MarkPaymentByTxn(ctx, o.PaymentIntent, "refunded")
		case "customer.subscription.updated":
			_ = d.Fundraising.SetRecurringStatusBySubscription(ctx, o.ID, mapSubStatus(o.Status))
		case "customer.subscription.deleted":
			_ = d.Fundraising.SetRecurringStatusBySubscription(ctx, o.ID, "cancelled")
		default:
			if d.Log != nil {
				d.Log.Info("stripe webhook: ignored event", "type", ev.Type)
			}
		}
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte(`{"received":true}`))
	}
}

func mapSubStatus(s string) string {
	switch s {
	case "active", "trialing":
		return "active"
	case "paused":
		return "paused"
	case "canceled":
		return "cancelled"
	case "past_due", "unpaid", "incomplete", "incomplete_expired":
		return "failed"
	default:
		return "active"
	}
}

// verifyStripeSig implements Stripe's signature verification (t=<unix>,v1=<hmac>…),
// including a 5-minute replay-tolerance window.
func verifyStripeSig(header string, payload []byte, secret string, now time.Time) bool {
	if header == "" || secret == "" {
		return false
	}
	var ts string
	var sigs []string
	for _, part := range strings.Split(header, ",") {
		kv := strings.SplitN(strings.TrimSpace(part), "=", 2)
		if len(kv) != 2 {
			continue
		}
		switch kv[0] {
		case "t":
			ts = kv[1]
		case "v1":
			sigs = append(sigs, kv[1])
		}
	}
	if ts == "" || len(sigs) == 0 {
		return false
	}
	if tsi, err := strconv.ParseInt(ts, 10, 64); err == nil {
		if diff := now.Unix() - tsi; diff > 300 || diff < -300 {
			return false
		}
	} else {
		return false
	}
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write([]byte(ts))
	mac.Write([]byte("."))
	mac.Write(payload)
	expected := hex.EncodeToString(mac.Sum(nil))
	for _, sig := range sigs {
		if hmac.Equal([]byte(sig), []byte(expected)) {
			return true
		}
	}
	return false
}
