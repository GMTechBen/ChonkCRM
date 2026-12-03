package email

import (
	"context"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"

	"gitlab.com/gmtech1/chonk/internal/platform/ports"
)

// defaultMailgunBaseURL is the US region. EU accounts set MAILGUN_BASE_URL to
// https://api.eu.mailgun.net/v3.
const defaultMailgunBaseURL = "https://api.mailgun.net/v3"

// MailgunMailer sends mail via the Mailgun HTTP API (https://mailgun.com). It
// authenticates with HTTP Basic auth (user "api", password = API key) and posts
// form-encoded messages to <baseURL>/<domain>/messages.
type MailgunMailer struct {
	apiKey  string
	domain  string // the Mailgun sending domain, e.g. mg.chonkcrm.com
	from    string
	baseURL string
	http    *http.Client
}

// NewMailgunMailer builds a Mailgun-backed mailer. baseURL may be empty to use
// the US region. from must be an address on the Mailgun sending domain.
func NewMailgunMailer(apiKey, domain, from, baseURL string) *MailgunMailer {
	if baseURL == "" {
		baseURL = defaultMailgunBaseURL
	}
	return &MailgunMailer{
		apiKey:  apiKey,
		domain:  domain,
		from:    from,
		baseURL: strings.TrimRight(baseURL, "/"),
		http:    &http.Client{Timeout: 15 * time.Second},
	}
}

// Send delivers one message. A non-2xx response is returned as an error so
// callers (e.g. River jobs) can retry.
func (m *MailgunMailer) Send(ctx context.Context, msg ports.Email) error {
	from := msg.From
	if from == "" {
		from = m.from
	}
	form := url.Values{}
	form.Set("from", from)
	for _, to := range msg.To {
		form.Add("to", to)
	}
	form.Set("subject", msg.Subject)
	if msg.HTML != "" {
		form.Set("html", msg.HTML)
	}
	if msg.Text != "" {
		form.Set("text", msg.Text)
	}
	for k, v := range msg.Headers {
		form.Set("h:"+k, v) // Mailgun custom headers use the h: prefix
	}

	endpoint := m.baseURL + "/" + m.domain + "/messages"
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, strings.NewReader(form.Encode()))
	if err != nil {
		return fmt.Errorf("mailgun: new request: %w", err)
	}
	req.SetBasicAuth("api", m.apiKey)
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")

	resp, err := m.http.Do(req)
	if err != nil {
		return fmt.Errorf("mailgun: send: %w", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		b, _ := io.ReadAll(io.LimitReader(resp.Body, 2048))
		return fmt.Errorf("mailgun: status %d: %s", resp.StatusCode, string(b))
	}
	return nil
}

var _ ports.Mailer = (*MailgunMailer)(nil)
