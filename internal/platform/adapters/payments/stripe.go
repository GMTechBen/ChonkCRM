package payments

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"gitlab.com/gmtech1/opencrm/internal/platform/ports"
)

// Stripe charges via the Stripe REST API using form-encoded requests (no SDK
// dependency). It is functional whenever a secret key is configured.
type Stripe struct {
	secretKey string
	http      *http.Client
	base      string
}

// NewStripe builds the Stripe processor.
func NewStripe(secretKey string) *Stripe {
	return &Stripe{
		secretKey: secretKey,
		http:      &http.Client{Timeout: 20 * time.Second},
		base:      "https://api.stripe.com",
	}
}

func (Stripe) Name() string { return "stripe" }

// Charge creates and confirms a PaymentIntent off-session using a saved
// payment-method token.
func (s *Stripe) Charge(ctx context.Context, req ports.ChargeRequest) (ports.ChargeResult, error) {
	form := url.Values{}
	form.Set("amount", strconv.FormatInt(req.AmountCents, 10))
	form.Set("currency", strings.ToLower(orUSD(req.Currency)))
	form.Set("confirm", "true")
	form.Set("off_session", "true")
	if req.Token != "" {
		form.Set("payment_method", req.Token)
	}
	if req.Description != "" {
		form.Set("description", req.Description)
	}
	for k, v := range req.Metadata {
		form.Set("metadata["+k+"]", v)
	}

	var out struct {
		ID     string `json:"id"`
		Status string `json:"status"`
	}
	if err := s.post(ctx, "/v1/payment_intents", form, &out); err != nil {
		return ports.ChargeResult{}, err
	}
	return ports.ChargeResult{
		ProcessorTxnID: out.ID,
		Status:         mapStatus(out.Status),
		NetCents:       req.AmountCents, // fee resolved via balance-transaction expansion later
	}, nil
}

// Refund refunds a PaymentIntent (full or partial).
func (s *Stripe) Refund(ctx context.Context, req ports.RefundRequest) (ports.RefundResult, error) {
	form := url.Values{}
	form.Set("payment_intent", req.ProcessorTxnID)
	if req.AmountCents > 0 {
		form.Set("amount", strconv.FormatInt(req.AmountCents, 10))
	}
	var out struct {
		ID     string `json:"id"`
		Status string `json:"status"`
	}
	if err := s.post(ctx, "/v1/refunds", form, &out); err != nil {
		return ports.RefundResult{}, err
	}
	return ports.RefundResult{ProcessorRefundID: out.ID, Status: mapStatus(out.Status)}, nil
}

func (s *Stripe) post(ctx context.Context, path string, form url.Values, out any) error {
	r, err := http.NewRequestWithContext(ctx, http.MethodPost, s.base+path, strings.NewReader(form.Encode()))
	if err != nil {
		return err
	}
	r.SetBasicAuth(s.secretKey, "")
	r.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	resp, err := s.http.Do(r)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		var e struct {
			Error struct {
				Message string `json:"message"`
			} `json:"error"`
		}
		_ = json.NewDecoder(resp.Body).Decode(&e)
		return fmt.Errorf("stripe %s: %s", resp.Status, e.Error.Message)
	}
	return json.NewDecoder(resp.Body).Decode(out)
}

func mapStatus(s string) string {
	switch s {
	case "succeeded":
		return "completed"
	case "processing", "requires_capture":
		return "pending"
	case "requires_payment_method", "requires_action", "canceled":
		return "failed"
	default:
		return s
	}
}

func orUSD(c string) string {
	if c == "" {
		return "USD"
	}
	return c
}

var _ ports.PaymentProcessor = (*Stripe)(nil)
