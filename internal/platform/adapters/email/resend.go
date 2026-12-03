// Package email holds provider-backed Mailer adapters that sit behind
// ports.Mailer. They are selected at startup by MAIL_ADAPTER so domain code never
// imports a provider directly.
package email

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"time"

	"gitlab.com/gmtech1/chonk/internal/platform/ports"
)

// resendEndpoint is the Resend transactional-email API. Overridable per-instance
// for tests.
const resendEndpoint = "https://api.resend.com/emails"

// ResendMailer sends mail via the Resend HTTP API (https://resend.com). The key
// is a Resend API key (re_…) and from must be an address on a Resend-verified
// sending domain.
type ResendMailer struct {
	apiKey   string
	from     string
	endpoint string
	http     *http.Client
}

// NewResendMailer builds a Resend-backed mailer. from is the default sender used
// when an Email omits its own From.
func NewResendMailer(apiKey, from string) *ResendMailer {
	return &ResendMailer{
		apiKey:   apiKey,
		from:     from,
		endpoint: resendEndpoint,
		http:     &http.Client{Timeout: 15 * time.Second},
	}
}

type resendPayload struct {
	From    string            `json:"from"`
	To      []string          `json:"to"`
	Subject string            `json:"subject"`
	HTML    string            `json:"html,omitempty"`
	Text    string            `json:"text,omitempty"`
	Headers map[string]string `json:"headers,omitempty"`
}

// Send delivers one message. A non-2xx response is returned as an error so
// callers (e.g. River jobs) can retry.
func (m *ResendMailer) Send(ctx context.Context, msg ports.Email) error {
	from := msg.From
	if from == "" {
		from = m.from
	}
	body, err := json.Marshal(resendPayload{
		From:    from,
		To:      msg.To,
		Subject: msg.Subject,
		HTML:    msg.HTML,
		Text:    msg.Text,
		Headers: msg.Headers,
	})
	if err != nil {
		return fmt.Errorf("resend: marshal: %w", err)
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, m.endpoint, bytes.NewReader(body))
	if err != nil {
		return fmt.Errorf("resend: new request: %w", err)
	}
	req.Header.Set("Authorization", "Bearer "+m.apiKey)
	req.Header.Set("Content-Type", "application/json")

	resp, err := m.http.Do(req)
	if err != nil {
		return fmt.Errorf("resend: send: %w", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		b, _ := io.ReadAll(io.LimitReader(resp.Body, 2048))
		return fmt.Errorf("resend: status %d: %s", resp.StatusCode, string(b))
	}
	return nil
}

var _ ports.Mailer = (*ResendMailer)(nil)
