package jobs

import (
	"context"
	"fmt"
	"html"
	"log/slog"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/riverqueue/river"

	"gitlab.com/gmtech1/chonk/internal/domain/events"
	"gitlab.com/gmtech1/chonk/internal/platform/ports"
)

// EventEnqueuer adapts a River insert client to the events.Enqueuer port so the
// events domain can fire lifecycle-email jobs without importing River. It also
// supplies the two job constructors the domain hands back opaquely.
type EventEnqueuer struct {
	River *river.Client[pgx.Tx]
}

// Enqueue inserts the given lifecycle job (EventConfirmationArgs /
// EventWaitlistPromotedArgs — both river.JobArgs).
func (e EventEnqueuer) Enqueue(ctx context.Context, args events.LifecycleJob) error {
	ja, ok := args.(river.JobArgs)
	if !ok {
		return fmt.Errorf("jobs: %T is not a river.JobArgs", args)
	}
	_, err := e.River.Insert(ctx, ja, nil)
	return err
}

// NewEventConfirmation builds a confirmation job for a registration id.
func NewEventConfirmation(registrationID string) events.LifecycleJob {
	return EventConfirmationArgs{RegistrationID: registrationID}
}

// NewEventWaitlistPromoted builds a waitlist-promotion job for a registration id.
func NewEventWaitlistPromoted(registrationID string) events.LifecycleJob {
	return EventWaitlistPromotedArgs{RegistrationID: registrationID}
}

// ---------- Event lifecycle emails ----------
//
// These three job types drive transactional event email: a confirmation when a
// seat is granted, a "you're off the waitlist" note when a cancellation frees a
// seat, and a pre-event reminder. They send via the neutral ports.Mailer (not a
// comms Template) because the content is wholly derived from the registration +
// event, needs no builder round-trip, and must work with zero template setup.
//
// Recipient rule: email goes to the registration's attendee (contact_id); if the
// attendee has no email of their own (e.g. a minor booked by a guardian), it
// falls back to the booking member (registered_by_contact_id).

// regEmailData is the joined registration+event+recipient data all three workers
// load. recipientEmail/recipientName resolve the attendee-or-booker rule.
type regEmailData struct {
	regID          string
	status         string
	amountCents    int64
	eventTitle     string
	eventLocation  string
	startAt        *time.Time
	endAt          *time.Time
	attendeeName   string
	recipientEmail string
	recipientName  string
}

// loadRegEmailData joins the registration to its event and resolves the
// recipient email (attendee's primary email, else the booking member's).
func loadRegEmailData(ctx context.Context, db *pgxpool.Pool, regID string) (*regEmailData, error) {
	d := &regEmailData{regID: regID}
	err := db.QueryRow(ctx, `
		SELECT r.status, r.amount_cents, e.title, COALESCE(e.location,''),
		       e.start_at, e.end_at,
		       c.display_name,
		       COALESCE(
		         (SELECT em.address FROM emails em WHERE em.contact_id=r.contact_id ORDER BY em.is_primary DESC LIMIT 1),
		         (SELECT em.address FROM emails em WHERE em.contact_id=r.registered_by_contact_id ORDER BY em.is_primary DESC LIMIT 1),
		         '') AS recipient_email,
		       -- Greet whoever the email actually reaches: the attendee when they
		       -- have their own address, else the booking member (guardian).
		       CASE WHEN EXISTS (SELECT 1 FROM emails em WHERE em.contact_id=r.contact_id)
		            THEN c.display_name ELSE COALESCE(bc.display_name, c.display_name) END AS recipient_name
		FROM registrations r
		JOIN events e ON e.id = r.event_id
		JOIN contacts c ON c.id = r.contact_id
		LEFT JOIN contacts bc ON bc.id = r.registered_by_contact_id
		WHERE r.id = $1`,
		regID).Scan(&d.status, &d.amountCents, &d.eventTitle, &d.eventLocation,
		&d.startAt, &d.endAt, &d.attendeeName, &d.recipientEmail, &d.recipientName)
	if err != nil {
		return nil, err
	}
	return d, nil
}

// fmtWhen renders the event date/time window for an email line. Empty when no date.
func fmtWhen(start, end *time.Time) string {
	if start == nil {
		return ""
	}
	s := start.Format("Mon, Jan 2, 2006 at 3:04 PM")
	if end != nil && !end.IsZero() {
		if end.Year() == start.Year() && end.YearDay() == start.YearDay() {
			s += " – " + end.Format("3:04 PM")
		} else {
			s += " – " + end.Format("Mon, Jan 2, 2006 at 3:04 PM")
		}
	}
	return s
}

// emailShell wraps body lines in a minimal HTML document with a portal link.
func emailShell(heading string, lines []string, portalBase string) string {
	var b strings.Builder
	b.WriteString(`<!doctype html><html><body style="font-family:system-ui,Arial,sans-serif;color:#1a2e22;line-height:1.5">`)
	fmt.Fprintf(&b, `<h2 style="color:#1f4d36">%s</h2>`, html.EscapeString(heading))
	for _, ln := range lines {
		if ln == "" {
			continue
		}
		fmt.Fprintf(&b, `<p style="margin:8px 0">%s</p>`, ln) // lines are pre-escaped by caller
	}
	if portalBase != "" {
		fmt.Fprintf(&b,
			`<p style="margin:20px 0"><a href="%s/events" style="background:#1f4d36;color:#fff;padding:10px 18px;border-radius:6px;text-decoration:none">View my registrations</a></p>`,
			html.EscapeString(strings.TrimRight(portalBase, "/")))
	}
	b.WriteString(`</body></html>`)
	return b.String()
}

// eventDetailLines builds the shared "what/when/where/price" paragraph set.
func eventDetailLines(d *regEmailData) []string {
	lines := []string{
		fmt.Sprintf("<strong>%s</strong>", html.EscapeString(d.eventTitle)),
	}
	if w := fmtWhen(d.startAt, d.endAt); w != "" {
		lines = append(lines, "When: "+html.EscapeString(w))
	}
	if d.eventLocation != "" {
		lines = append(lines, "Where: "+html.EscapeString(d.eventLocation))
	}
	if d.amountCents > 0 {
		lines = append(lines, fmt.Sprintf("Amount: $%.2f", float64(d.amountCents)/100))
	}
	return lines
}

// EventConfirmationArgs confirms a newly-created registration by email.
type EventConfirmationArgs struct {
	RegistrationID string `json:"registration_id"`
}

func (EventConfirmationArgs) Kind() string { return "event.confirmation" }

// EventConfirmationWorker loads the registration and emails the attendee (or the
// booking member) a confirmation. Sets confirmation_sent_at for best-effort dedup.
type EventConfirmationWorker struct {
	river.WorkerDefaults[EventConfirmationArgs]
	DB         *pgxpool.Pool
	Mail       ports.Mailer
	PortalBase string
	Log        *slog.Logger
}

func (w *EventConfirmationWorker) Work(ctx context.Context, job *river.Job[EventConfirmationArgs]) error {
	d, err := loadRegEmailData(ctx, w.DB, job.Args.RegistrationID)
	if err != nil {
		return err
	}
	if d.recipientEmail == "" {
		if w.Log != nil {
			w.Log.Warn("event confirmation: no recipient email", "registration_id", d.regID)
		}
		return nil // nothing to send to; don't retry forever
	}
	heading := "You're registered!"
	intro := fmt.Sprintf("Hi %s, your registration is confirmed.", html.EscapeString(firstWord(d.recipientName)))
	if d.status == "waitlisted" {
		heading = "You're on the waitlist"
		intro = fmt.Sprintf("Hi %s, you've been added to the waitlist. We'll email you if a spot opens up.", html.EscapeString(firstWord(d.recipientName)))
	}
	lines := append([]string{intro}, eventDetailLines(d)...)
	subject := "Registration confirmed: " + d.eventTitle
	if d.status == "waitlisted" {
		subject = "Waitlisted: " + d.eventTitle
	}
	if err := w.Mail.Send(ctx, ports.Email{
		To:      []string{d.recipientEmail},
		Subject: subject,
		HTML:    emailShell(heading, lines, w.PortalBase),
	}); err != nil {
		return err // River retries
	}
	_, _ = w.DB.Exec(ctx, `UPDATE registrations SET confirmation_sent_at=now() WHERE id=$1`, d.regID)
	return nil
}

// EventWaitlistPromotedArgs notifies an attendee promoted off the waitlist.
type EventWaitlistPromotedArgs struct {
	RegistrationID string `json:"registration_id"`
}

func (EventWaitlistPromotedArgs) Kind() string { return "event.waitlist_promoted" }

// EventWaitlistPromotedWorker emails the newly-promoted attendee that a spot opened.
type EventWaitlistPromotedWorker struct {
	river.WorkerDefaults[EventWaitlistPromotedArgs]
	DB         *pgxpool.Pool
	Mail       ports.Mailer
	PortalBase string
	Log        *slog.Logger
}

func (w *EventWaitlistPromotedWorker) Work(ctx context.Context, job *river.Job[EventWaitlistPromotedArgs]) error {
	d, err := loadRegEmailData(ctx, w.DB, job.Args.RegistrationID)
	if err != nil {
		return err
	}
	if d.recipientEmail == "" {
		if w.Log != nil {
			w.Log.Warn("waitlist promotion: no recipient email", "registration_id", d.regID)
		}
		return nil
	}
	intro := fmt.Sprintf("Good news, %s — a spot opened up and you're now registered!",
		html.EscapeString(firstWord(d.recipientName)))
	lines := append([]string{intro}, eventDetailLines(d)...)
	return w.Mail.Send(ctx, ports.Email{
		To:      []string{d.recipientEmail},
		Subject: "A spot opened — you're in: " + d.eventTitle,
		HTML:    emailShell("You're off the waitlist!", lines, w.PortalBase),
	})
}

// EventReminderArgs triggers the daily reminder sweep.
type EventReminderArgs struct{}

func (EventReminderArgs) Kind() string { return "event.reminder_sweep" }

// EventReminderWorker emails registered attendees whose event starts within the
// next window and who haven't been reminded yet, then stamps reminder_sent_at so
// each registration is reminded at most once.
type EventReminderWorker struct {
	river.WorkerDefaults[EventReminderArgs]
	DB         *pgxpool.Pool
	Mail       ports.Mailer
	PortalBase string
	Log        *slog.Logger
}

// reminderWindow is how far ahead we remind (events starting within this span).
const reminderWindow = 72 * time.Hour

func (w *EventReminderWorker) Work(ctx context.Context, _ *river.Job[EventReminderArgs]) error {
	rows, err := w.DB.Query(ctx, `
		SELECT r.id::text
		FROM registrations r
		JOIN events e ON e.id = r.event_id
		WHERE r.status = 'registered'
		  AND r.reminder_sent_at IS NULL
		  AND e.start_at IS NOT NULL
		  AND e.start_at > now()
		  AND e.start_at <= now() + $1::interval
		  AND e.status = 'active'
		ORDER BY e.start_at
		LIMIT 500`,
		fmt.Sprintf("%d seconds", int(reminderWindow.Seconds())))
	if err != nil {
		return err
	}
	var ids []string
	for rows.Next() {
		var id string
		if rows.Scan(&id) == nil {
			ids = append(ids, id)
		}
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return err
	}

	sent := 0
	for _, id := range ids {
		d, err := loadRegEmailData(ctx, w.DB, id)
		if err != nil {
			if w.Log != nil {
				w.Log.Warn("event reminder: load failed", "registration_id", id, "err", err)
			}
			continue
		}
		if d.recipientEmail == "" {
			// Nothing to send; stamp so we don't re-scan it every day.
			_, _ = w.DB.Exec(ctx, `UPDATE registrations SET reminder_sent_at=now() WHERE id=$1`, id)
			continue
		}
		intro := fmt.Sprintf("Hi %s, this is a reminder for an event you're registered for.",
			html.EscapeString(firstWord(d.recipientName)))
		lines := append([]string{intro}, eventDetailLines(d)...)
		if err := w.Mail.Send(ctx, ports.Email{
			To:      []string{d.recipientEmail},
			Subject: "Reminder: " + d.eventTitle,
			HTML:    emailShell("See you soon!", lines, w.PortalBase),
		}); err != nil {
			if w.Log != nil {
				w.Log.Warn("event reminder: send failed", "registration_id", id, "err", err)
			}
			continue // leave reminder_sent_at NULL so the next sweep retries
		}
		_, _ = w.DB.Exec(ctx, `UPDATE registrations SET reminder_sent_at=now() WHERE id=$1`, id)
		sent++
	}
	if sent > 0 && w.Log != nil {
		w.Log.Info("event reminder sweep", "sent", sent)
	}
	return nil
}

// firstWord returns the first whitespace-delimited token (a friendly first name
// from a display name), or "there" when empty.
func firstWord(s string) string {
	s = strings.TrimSpace(s)
	if s == "" {
		return "there"
	}
	if i := strings.IndexAny(s, " \t"); i > 0 {
		return s[:i]
	}
	return s
}
