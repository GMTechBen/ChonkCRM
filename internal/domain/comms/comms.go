// Package comms is the communications + marketing-automation engine: message
// templates, transactional email/SMS/Slack sends (via the neutral Mailer/
// SmsSender adapters), engagement scoring, preferences/unsubscribe, and a native
// Loops-style journey (drip) engine.
package comms

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"gitlab.com/gmtech1/opencrm/internal/auth"
	"gitlab.com/gmtech1/opencrm/internal/domain/crmcore"
	"gitlab.com/gmtech1/opencrm/internal/platform/ports"
)

// ErrNotFound is returned when an entity is missing.
var ErrNotFound = errors.New("comms: not found")

// ValidationError signals bad input (HTTP 422).
type ValidationError struct{ Msg string }

func (e *ValidationError) Error() string { return e.Msg }

// Service coordinates communications.
type Service struct {
	db        *pgxpool.Pool
	mail      ports.Mailer
	sms       ports.SmsSender
	core      *crmcore.Service
	issuer    *auth.TokenIssuer
	trackBase string
}

// New builds the service. trackBase is the public base URL used to build
// open-pixel and click-through tracking links (e.g. the API's public origin).
func New(db *pgxpool.Pool, mail ports.Mailer, sms ports.SmsSender, core *crmcore.Service, issuer *auth.TokenIssuer, trackBase string) *Service {
	return &Service{db: db, mail: mail, sms: sms, core: core, issuer: issuer, trackBase: trackBase}
}

// Template is a message template. Design holds the visual builder's block tree
// (JSON) so the email builder can round-trip; Body holds the rendered HTML.
type Template struct {
	ID      string          `json:"id"`
	Name    string          `json:"name"`
	Channel string          `json:"channel"`
	Subject *string         `json:"subject,omitempty"`
	Body    string          `json:"body"`
	Design  json.RawMessage `json:"design,omitempty"`
}

// ---------- Templates ----------

func (s *Service) CreateTemplate(ctx context.Context, name, channel, subject, body, design string) (*Template, error) {
	if channel == "" {
		channel = "email"
	}
	if design == "" {
		design = "{}"
	}
	t := &Template{Name: name, Channel: channel, Body: body, Design: json.RawMessage(design)}
	if subject != "" {
		t.Subject = &subject
	}
	err := s.db.QueryRow(ctx, `INSERT INTO message_templates (name, channel, subject, body, design)
		VALUES ($1,$2,NULLIF($3,''),$4,$5::jsonb) RETURNING id::text`, name, channel, subject, body, design).Scan(&t.ID)
	return t, err
}

func (s *Service) ListTemplates(ctx context.Context) ([]Template, error) {
	rows, err := s.db.Query(ctx, `SELECT id::text, name, channel, subject, body, design FROM message_templates ORDER BY created_at DESC`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Template{}
	for rows.Next() {
		var t Template
		if err := rows.Scan(&t.ID, &t.Name, &t.Channel, &t.Subject, &t.Body, &t.Design); err != nil {
			return nil, err
		}
		out = append(out, t)
	}
	return out, rows.Err()
}

func (s *Service) template(ctx context.Context, id string) (*Template, error) {
	var t Template
	err := s.db.QueryRow(ctx, `SELECT id::text, name, channel, subject, body, design FROM message_templates WHERE id=$1`, id).
		Scan(&t.ID, &t.Name, &t.Channel, &t.Subject, &t.Body, &t.Design)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrNotFound
	}
	return &t, err
}

// GetTemplate fetches a single template (public accessor for the detail view).
func (s *Service) GetTemplate(ctx context.Context, id string) (*Template, error) {
	return s.template(ctx, id)
}

// UpdateTemplate edits a template's name/subject/body/design (channel is immutable).
func (s *Service) UpdateTemplate(ctx context.Context, id, name, subject, body, design string) (*Template, error) {
	if design == "" {
		design = "{}"
	}
	ct, err := s.db.Exec(ctx,
		`UPDATE message_templates SET name=$2, subject=NULLIF($3,''), body=$4, design=$5::jsonb, updated_at=now() WHERE id=$1`,
		id, name, subject, body, design)
	if err != nil {
		return nil, err
	}
	if ct.RowsAffected() == 0 {
		return nil, ErrNotFound
	}
	return s.template(ctx, id)
}

// DeleteTemplate removes a template.
func (s *Service) DeleteTemplate(ctx context.Context, id string) error {
	ct, err := s.db.Exec(ctx, `DELETE FROM message_templates WHERE id=$1`, id)
	if err != nil {
		return err
	}
	if ct.RowsAffected() == 0 {
		return ErrNotFound
	}
	return nil
}

// ---------- Contact lookup + rendering ----------

type contactInfo struct {
	first, last, display, email, phone string
	doNotEmail, doNotSMS               bool
}

func (s *Service) contactInfo(ctx context.Context, id string) (*contactInfo, error) {
	ci := &contactInfo{}
	err := s.db.QueryRow(ctx, `SELECT COALESCE(first_name,''), COALESCE(last_name,''), display_name,
		do_not_email, do_not_sms,
		COALESCE((SELECT address FROM emails WHERE contact_id=c.id ORDER BY is_primary DESC LIMIT 1),''),
		COALESCE((SELECT number_e164 FROM phones WHERE contact_id=c.id ORDER BY is_primary DESC LIMIT 1),'')
		FROM contacts c WHERE id=$1 AND deleted_at IS NULL`, id).
		Scan(&ci.first, &ci.last, &ci.display, &ci.doNotEmail, &ci.doNotSMS, &ci.email, &ci.phone)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrNotFound
	}
	return ci, err
}

func render(tmpl string, ci *contactInfo) string {
	r := strings.NewReplacer(
		"{{first_name}}", ci.first,
		"{{last_name}}", ci.last,
		"{{display_name}}", ci.display,
		"{{email}}", ci.email,
	)
	return r.Replace(tmpl)
}

// ---------- Sends ----------

// SendEmailToContact renders + sends a template to a contact's primary email,
// honoring do_not_email + per-topic preferences.
func (s *Service) SendEmailToContact(ctx context.Context, contactID, templateID string) error {
	t, err := s.template(ctx, templateID)
	if err != nil {
		return err
	}
	ci, err := s.contactInfo(ctx, contactID)
	if err != nil {
		return err
	}
	if ci.email == "" {
		return &ValidationError{Msg: "contact has no email"}
	}
	if ci.doNotEmail || !s.subscribed(ctx, contactID, "email") {
		_, _ = s.db.Exec(ctx, `INSERT INTO email_sends (contact_id, template_id, to_email, subject, status)
			VALUES ($1,$2,$3,$4,'suppressed')`, contactID, templateID, ci.email, deref(t.Subject))
		return &ValidationError{Msg: "contact is unsubscribed / do-not-email"}
	}
	subject := render(deref(t.Subject), ci)
	body := render(t.Body, ci)
	// Create the send row first so we have a token to attribute opens/clicks,
	// then rewrite the body to embed the tracking pixel + click-through links.
	var sendID, token string
	if err := s.db.QueryRow(ctx, `INSERT INTO email_sends (contact_id, template_id, to_email, subject, status)
		VALUES ($1,$2,$3,$4,'sending') RETURNING id::text, track_token::text`,
		contactID, templateID, ci.email, subject).Scan(&sendID, &token); err != nil {
		return err
	}
	tracked := s.injectTracking(body, token)
	if err := s.mail.Send(ctx, ports.Email{To: []string{ci.email}, Subject: subject, HTML: tracked}); err != nil {
		_, _ = s.db.Exec(ctx, `UPDATE email_sends SET status='failed' WHERE id=$1`, sendID)
		return err
	}
	_, _ = s.db.Exec(ctx, `UPDATE email_sends SET status='sent' WHERE id=$1`, sendID)
	return nil
}

// SendSMSToContact renders + sends a template via SMS.
func (s *Service) SendSMSToContact(ctx context.Context, contactID, templateID string) error {
	t, err := s.template(ctx, templateID)
	if err != nil {
		return err
	}
	ci, err := s.contactInfo(ctx, contactID)
	if err != nil {
		return err
	}
	if ci.phone == "" {
		return &ValidationError{Msg: "contact has no phone"}
	}
	if ci.doNotSMS {
		return &ValidationError{Msg: "contact is do-not-sms"}
	}
	body := render(t.Body, ci)
	if err := s.sms.Send(ctx, ci.phone, body); err != nil {
		return err
	}
	_, _ = s.db.Exec(ctx, `INSERT INTO sms_sends (contact_id, to_number, body, status) VALUES ($1,$2,$3,'sent')`,
		contactID, ci.phone, body)
	return nil
}

// postSlack posts text to an incoming-webhook URL.
func postSlack(ctx context.Context, webhookURL, text string) error {
	if webhookURL == "" {
		return &ValidationError{Msg: "slack step requires config.webhook_url"}
	}
	body, _ := json.Marshal(map[string]string{"text": text})
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, webhookURL, bytes.NewReader(body))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	resp, err := (&http.Client{Timeout: 10 * time.Second}).Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode >= 300 {
		return fmt.Errorf("slack webhook HTTP %d", resp.StatusCode)
	}
	return nil
}

// ---------- Preferences + unsubscribe + engagement ----------

func (s *Service) subscribed(ctx context.Context, contactID, channel string) bool {
	var sub bool
	err := s.db.QueryRow(ctx,
		`SELECT subscribed FROM communication_preferences WHERE contact_id=$1 AND topic='all' AND channel=$2`,
		contactID, channel).Scan(&sub)
	if errors.Is(err, pgx.ErrNoRows) {
		return true // opted-in by default
	}
	return err == nil && sub
}

// SetPreference upserts a topic/channel preference.
func (s *Service) SetPreference(ctx context.Context, contactID, topic, channel string, subscribed bool) error {
	if topic == "" {
		topic = "all"
	}
	if channel == "" {
		channel = "email"
	}
	_, err := s.db.Exec(ctx, `INSERT INTO communication_preferences (contact_id, topic, channel, subscribed)
		VALUES ($1,$2,$3,$4) ON CONFLICT (contact_id, topic, channel)
		DO UPDATE SET subscribed=EXCLUDED.subscribed, updated_at=now()`, contactID, topic, channel, subscribed)
	return err
}

// Preferences lists a contact's preferences.
func (s *Service) Preferences(ctx context.Context, contactID string) ([]map[string]any, error) {
	rows, err := s.db.Query(ctx, `SELECT topic, channel, subscribed FROM communication_preferences WHERE contact_id=$1`, contactID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []map[string]any{}
	for rows.Next() {
		var topic, channel string
		var sub bool
		if err := rows.Scan(&topic, &channel, &sub); err != nil {
			return nil, err
		}
		out = append(out, map[string]any{"topic": topic, "channel": channel, "subscribed": sub})
	}
	return out, rows.Err()
}

// SuppressionRow is a contact who won't receive email, with the reason.
type SuppressionRow struct {
	ContactID   string     `json:"contact_id"`
	ContactName string     `json:"contact_name"`
	Email       string     `json:"email"`
	Reason      string     `json:"reason"` // do_not_email | unsubscribed | bounced
	At          *time.Time `json:"at,omitempty"`
}

// Resubscribe reverses email suppression for a contact: clears do_not_email and
// re-subscribes the all/email topic. (Bounce events remain in history.)
func (s *Service) Resubscribe(ctx context.Context, contactID string) error {
	if _, err := s.db.Exec(ctx, `UPDATE contacts SET do_not_email=false WHERE id=$1`, contactID); err != nil {
		return err
	}
	return s.SetPreference(ctx, contactID, "all", "email", true)
}

// SuppressionList returns contacts suppressed from email: explicit do-not-email,
// an "all"/email opt-out, or a recorded bounce/unsub event.
func (s *Service) SuppressionList(ctx context.Context) ([]SuppressionRow, error) {
	rows, err := s.db.Query(ctx, `
		WITH suppressed AS (
			SELECT c.id, 'do_not_email'::text AS reason, NULL::timestamptz AS at
			FROM contacts c WHERE c.do_not_email
			UNION
			SELECT cp.contact_id, 'unsubscribed', cp.updated_at
			FROM communication_preferences cp
			WHERE cp.topic='all' AND cp.channel='email' AND cp.subscribed=false
			UNION
			SELECT es.contact_id, ev.type, ev.at
			FROM email_events ev JOIN email_sends es ON es.id=ev.email_send_id
			WHERE ev.type IN ('bounce','unsub') AND es.contact_id IS NOT NULL
		)
		SELECT DISTINCT ON (c.id) c.id::text, c.display_name,
		       COALESCE((SELECT e.address FROM emails e WHERE e.contact_id=c.id AND e.is_primary LIMIT 1),
		                (SELECT e.address FROM emails e WHERE e.contact_id=c.id LIMIT 1), ''),
		       s.reason, s.at
		FROM suppressed s JOIN contacts c ON c.id=s.id
		ORDER BY c.id, s.at DESC NULLS LAST
		LIMIT 500`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []SuppressionRow{}
	for rows.Next() {
		var r SuppressionRow
		var reason string
		if err := rows.Scan(&r.ContactID, &r.ContactName, &r.Email, &reason, &r.At); err != nil {
			return nil, err
		}
		r.Reason = normalizeSuppressionReason(reason)
		out = append(out, r)
	}
	return out, rows.Err()
}

// normalizeSuppressionReason maps the raw event type to a human-facing reason.
// Pure — unit-tested.
func normalizeSuppressionReason(reason string) string {
	switch reason {
	case "bounce":
		return "bounced"
	case "unsub":
		return "unsubscribed"
	default:
		return reason
	}
}

// UnsubscribeToken returns a signed token for a one-click unsubscribe link.
func (s *Service) UnsubscribeToken(contactID string) (string, error) {
	return s.issuer.IssueWithTTL(contactID, "unsub", "", 365*24*time.Hour)
}

// Unsubscribe verifies a token and opts the contact out of email.
func (s *Service) Unsubscribe(ctx context.Context, token string) error {
	claims, err := s.issuer.Parse(token)
	if err != nil || claims.Kind != "unsub" {
		return &ValidationError{Msg: "invalid unsubscribe token"}
	}
	if err := s.SetPreference(ctx, claims.Subject, "all", "email", false); err != nil {
		return err
	}
	_, err = s.db.Exec(ctx, `UPDATE contacts SET do_not_email=true, updated_at=now() WHERE id=$1`, claims.Subject)
	return err
}

// BumpEngagement adjusts a contact's engagement score.
func (s *Service) BumpEngagement(ctx context.Context, contactID string, delta int) {
	_, _ = s.db.Exec(ctx, `INSERT INTO engagement_scores (contact_id, score) VALUES ($1,$2)
		ON CONFLICT (contact_id) DO UPDATE SET score=engagement_scores.score+$2, updated_at=now()`, contactID, delta)
}

func deref(s *string) string {
	if s == nil {
		return ""
	}
	return *s
}
