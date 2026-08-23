package local

import (
	"context"
	"fmt"
	"log/slog"
	"net/smtp"
	"os"
	"strings"

	"gitlab.com/gmtech1/opencrm/internal/platform/ports"
)

// SecretStore reads secrets from environment variables.
type SecretStore struct{}

func NewSecretStore() *SecretStore { return &SecretStore{} }

func (s *SecretStore) Get(_ context.Context, name string) (string, bool) {
	v, ok := os.LookupEnv(name)
	return v, ok
}

var _ ports.SecretStore = (*SecretStore)(nil)

// SMTPMailer sends mail via a plain SMTP server (MailHog in local dev).
type SMTPMailer struct {
	addr string // host:port
	from string
}

func NewSMTPMailer(addr, from string) *SMTPMailer {
	return &SMTPMailer{addr: addr, from: from}
}

func (m *SMTPMailer) Send(_ context.Context, msg ports.Email) error {
	from := msg.From
	if from == "" {
		from = m.from
	}
	var b strings.Builder
	fmt.Fprintf(&b, "From: %s\r\n", from)
	fmt.Fprintf(&b, "To: %s\r\n", strings.Join(msg.To, ", "))
	fmt.Fprintf(&b, "Subject: %s\r\n", msg.Subject)
	for k, v := range msg.Headers {
		fmt.Fprintf(&b, "%s: %s\r\n", k, v)
	}
	if msg.HTML != "" {
		b.WriteString("MIME-Version: 1.0\r\nContent-Type: text/html; charset=UTF-8\r\n\r\n")
		b.WriteString(msg.HTML)
	} else {
		b.WriteString("\r\n")
		b.WriteString(msg.Text)
	}
	// MailHog accepts unauthenticated SMTP; auth is nil.
	return smtp.SendMail(m.addr, nil, from, msg.To, []byte(b.String()))
}

var _ ports.Mailer = (*SMTPMailer)(nil)

// LogSMS "sends" SMS by logging it — the default dev/no-op SMS sender.
type LogSMS struct{ log *slog.Logger }

func NewLogSMS(log *slog.Logger) *LogSMS { return &LogSMS{log: log} }

func (s *LogSMS) Send(_ context.Context, to, body string) error {
	s.log.Info("sms.send (log adapter)", "to", to, "body", body)
	return nil
}

var _ ports.SmsSender = (*LogSMS)(nil)
