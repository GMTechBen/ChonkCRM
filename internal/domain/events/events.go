// Package events implements events, occurrences, pricing, promo codes, and
// registrations (with capacity/waitlist handling and check-in).
package events

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"gitlab.com/gmtech1/chonk/internal/domain/contact"
	"gitlab.com/gmtech1/chonk/internal/domain/crmcore"
	"gitlab.com/gmtech1/chonk/internal/domain/fundraising"
)

// ErrNotFound is returned when an entity is missing.
var ErrNotFound = errors.New("events: not found")

// ValidationError signals bad input (HTTP 422).
type ValidationError struct{ Msg string }

func (e *ValidationError) Error() string { return e.Msg }

// Enqueuer submits a lifecycle job (confirmation / waitlist-promotion email) to
// the background queue. Satisfied by the River client's Insert. Kept as a tiny
// local interface so the domain never imports River directly; nil-safe (no
// enqueuer configured = lifecycle emails simply don't fire).
type Enqueuer interface {
	Enqueue(ctx context.Context, args LifecycleJob) error
}

// LifecycleJob is a river.JobArgs produced by this package (EventConfirmationArgs
// or EventWaitlistPromotedArgs in internal/jobs). It is the adapter boundary: the
// events package knows only that it hands an opaque job to the Enqueuer.
type LifecycleJob interface {
	Kind() string
}

// Service coordinates events.
type Service struct {
	db       *pgxpool.Pool
	fr       *fundraising.Service
	core     *crmcore.Service
	contacts *contact.Service
	enq      Enqueuer
	newConfirm func(registrationID string) LifecycleJob
	newPromote func(registrationID string) LifecycleJob
}

// New builds the service.
func New(db *pgxpool.Pool, fr *fundraising.Service, core *crmcore.Service, contacts *contact.Service) *Service {
	return &Service{db: db, fr: fr, core: core, contacts: contacts}
}

// WithLifecycleEmails wires the background enqueuer plus the two job-constructor
// funcs (confirmation, waitlist-promotion). Called at startup from platform wiring
// so the jobs package (which imports ports + River) stays out of the domain's
// import graph. When unset, registration/cancel still work — they just skip the
// transactional emails. Returns the service for chaining.
func (s *Service) WithLifecycleEmails(enq Enqueuer, newConfirm, newPromote func(registrationID string) LifecycleJob) *Service {
	s.enq = enq
	s.newConfirm = newConfirm
	s.newPromote = newPromote
	return s
}

// enqueueConfirmation fires a confirmation email job (best-effort; never fails
// the registration). No-op when lifecycle emails aren't wired.
func (s *Service) enqueueConfirmation(ctx context.Context, registrationID string) {
	if s.enq == nil || s.newConfirm == nil {
		return
	}
	_ = s.enq.Enqueue(ctx, s.newConfirm(registrationID))
}

// Event is a happening people can register for.
type Event struct {
	ID          string     `json:"id"`
	Slug        string     `json:"slug"`
	Title       string     `json:"title"`
	EventType   *string    `json:"event_type,omitempty"`
	Description *string    `json:"description,omitempty"`
	ChapterID   *string    `json:"chapter_id,omitempty"`
	Status      string     `json:"status"`
	IsPublic    bool       `json:"is_public"`
	Capacity    int        `json:"capacity"`
	HasWaitlist bool       `json:"has_waitlist"`
	StartAt     *time.Time `json:"start_at,omitempty"`
	EndAt       *time.Time `json:"end_at,omitempty"`
	Location    *string    `json:"location,omitempty"`
	ImageUrl    *string    `json:"image_url,omitempty"`
	Images      []string   `json:"images"`
	// Tags are the event's labels (rows in `tags` with used_for='event', linked via
	// taggables). Always serialized as a non-nil array (empty = []).
	Tags        []crmcore.Tag `json:"tags"`
	Prices      []Price       `json:"prices,omitempty"`
	Registered  int           `json:"registered"`
	// Config carries the raw event config JSONB (holds registration_fields). Occurrences
	// are the dated sessions for multi-day events (camps, class series). Both are loaded
	// on detail/upcoming fetches, not on the plain admin list.
	Config      json.RawMessage `json:"config,omitempty"`
	Occurrences []Occurrence    `json:"occurrences,omitempty"`
}

// Price is a fee level.
type Price struct {
	ID          string `json:"id"`
	Label       string `json:"label"`
	AmountCents int64  `json:"amount_cents"`
	Currency    string `json:"currency"`
}

// Occurrence is one dated session of a multi-day event.
type Occurrence struct {
	ID       string     `json:"id"`
	StartAt  time.Time  `json:"start_at"`
	EndAt    *time.Time `json:"end_at,omitempty"`
	Capacity int        `json:"capacity"`
	Location *string    `json:"location,omitempty"`
}

// OccurrenceInput adds a session.
type OccurrenceInput struct {
	StartAt  time.Time  `json:"start_at"`
	EndAt    *time.Time `json:"end_at,omitempty"`
	Capacity int        `json:"capacity,omitempty"`
	Location *string    `json:"location,omitempty"`
}

// FormField is one custom registration-form field (same shape as survey fields).
type FormField struct {
	ID    string         `json:"id"`
	Type  string         `json:"type"`
	Props map[string]any `json:"props,omitempty"`
}

// Registration is a participant record. ContactID/ContactName are the ATTENDEE
// (who the registration is for). RegisteredBy is the member who made the booking
// (equals ContactID for self-registration; the parent/guardian for a family member).
type Registration struct {
	ID           string          `json:"id"`
	EventID      string          `json:"event_id"`
	OccurrenceID *string         `json:"occurrence_id,omitempty"`
	ContactID    string          `json:"contact_id"`
	ContactName  string          `json:"contact_name,omitempty"`
	RegisteredBy *string         `json:"registered_by,omitempty"`
	Status       string          `json:"status"`
	Role         string          `json:"role"`
	AmountCents  int64           `json:"amount_cents"`
	Answers      json.RawMessage `json:"answers,omitempty"`
	CheckedInAt  *time.Time      `json:"checked_in_at,omitempty"`
	CreatedAt    time.Time       `json:"created_at"`
}

// EventInput creates/updates an event.
type EventInput struct {
	Slug        string     `json:"slug"`
	Title       string     `json:"title"`
	EventType   *string    `json:"event_type,omitempty"`
	Description *string    `json:"description,omitempty"`
	ChapterID   *string    `json:"chapter_id,omitempty"`
	Capacity    int        `json:"capacity,omitempty"`
	HasWaitlist *bool      `json:"has_waitlist,omitempty"`
	StartAt     *time.Time `json:"start_at,omitempty"`
	EndAt       *time.Time `json:"end_at,omitempty"`
	Location    *string    `json:"location,omitempty"`
	ImageUrl    *string    `json:"image_url,omitempty"`
	Images      []string   `json:"images,omitempty"`
	Status      *string    `json:"status,omitempty" enum:"draft,active,cancelled,completed"`
	// TagIDs, when non-nil, replaces the event's tags with exactly this set (empty
	// array clears them; omitted = leave existing tags untouched).
	TagIDs      []string   `json:"tag_ids,omitempty"`
}

// coverOf returns the first non-empty gallery URL (the cover) or "". Used to keep
// the scalar image_url in sync with images[0].
func coverOf(images []string) string {
	for _, u := range images {
		if u != "" {
			return u
		}
	}
	return ""
}

// RegisterInput registers a contact.
type RegisterInput struct {
	ContactID    string          `json:"contact_id"`
	RegisteredBy string          `json:"registered_by,omitempty"` // member who made the booking (payer); empty = same as ContactID
	EventID      string          `json:"event_id,omitempty"`      // set from the path on the staff route
	OccurrenceID string          `json:"occurrence_id,omitempty"`
	PriceID      string          `json:"price_id,omitempty"`
	Role         string          `json:"role,omitempty"`
	PromoCode    string          `json:"promo_code,omitempty"`
	Method       string          `json:"method,omitempty"`
	Token        string          `json:"token,omitempty"`
	Source       string          `json:"source,omitempty"`
	Answers      json.RawMessage `json:"answers,omitempty"` // {field_id: value}
}

// ---------- Events ----------

// CreateEvent inserts an event.
func (s *Service) CreateEvent(ctx context.Context, in EventInput) (*Event, error) {
	if in.Slug == "" || in.Title == "" {
		return nil, &ValidationError{Msg: "slug and title are required"}
	}
	waitlist := in.HasWaitlist == nil || *in.HasWaitlist
	// image_url stays in sync with the gallery: it's always images[0] (the cover).
	// images is NOT NULL ('{}' default) — a nil slice must go in as an empty array,
	// not SQL NULL (explicit NULL bypasses the column default → 23502).
	cover := nonEmpty(coverOf(in.Images))
	images := nonNilStrs(in.Images)
	var id string
	err := s.db.QueryRow(ctx, `INSERT INTO events
		(slug, title, event_type, description, chapter_id, capacity, has_waitlist, start_at, end_at, location, image_url, images)
		VALUES ($1,$2,$3,$4,NULLIF($5,'')::uuid,$6,$7,$8,$9,$10,$11,$12) RETURNING id::text`,
		in.Slug, in.Title, in.EventType, in.Description, deref(in.ChapterID), in.Capacity, waitlist,
		in.StartAt, in.EndAt, in.Location, cover, images).Scan(&id)
	if err != nil {
		return nil, err
	}
	if in.TagIDs != nil {
		if err := s.syncTags(ctx, id, in.TagIDs); err != nil {
			return nil, err
		}
	}
	return s.GetEvent(ctx, id)
}

// UpdateEvent updates a mutable event's fields (from the edit form).
// DeleteEvent removes an event (and its dependent rows via FK cascade).
func (s *Service) DeleteEvent(ctx context.Context, id string) error {
	ct, err := s.db.Exec(ctx, `DELETE FROM events WHERE id=$1`, id)
	if err != nil {
		return err
	}
	if ct.RowsAffected() == 0 {
		return ErrNotFound
	}
	return nil
}

func (s *Service) UpdateEvent(ctx context.Context, id string, in EventInput) (*Event, error) {
	if in.Slug == "" || in.Title == "" {
		return nil, &ValidationError{Msg: "slug and title are required"}
	}
	waitlist := in.HasWaitlist == nil || *in.HasWaitlist
	// image_url stays in sync with the gallery: it's always images[0] (the cover).
	// images is NOT NULL — normalize a nil slice to an empty array (see CreateEvent).
	cover := nonEmpty(coverOf(in.Images))
	images := nonNilStrs(in.Images)
	tag, err := s.db.Exec(ctx, `UPDATE events SET
		slug=$2, title=$3, event_type=$4, description=$5,
		chapter_id=NULLIF($6,'')::uuid, capacity=$7, has_waitlist=$8,
		start_at=$9, end_at=$10, location=$11, status=COALESCE($12, status),
		image_url=$13, images=$14, updated_at=now()
		WHERE id=$1`,
		id, in.Slug, in.Title, in.EventType, in.Description, deref(in.ChapterID), in.Capacity, waitlist,
		in.StartAt, in.EndAt, in.Location, in.Status, cover, images)
	if err != nil {
		return nil, err
	}
	if tag.RowsAffected() == 0 {
		return nil, ErrNotFound
	}
	if in.TagIDs != nil {
		if err := s.syncTags(ctx, id, in.TagIDs); err != nil {
			return nil, err
		}
	}
	return s.GetEvent(ctx, id)
}

// AddPrice adds a fee level.
func (s *Service) AddPrice(ctx context.Context, eventID, label string, amountCents int64) (*Price, error) {
	p := &Price{Label: label, AmountCents: amountCents, Currency: "USD"}
	err := s.db.QueryRow(ctx,
		`INSERT INTO event_prices (event_id, label, amount_cents) VALUES ($1,$2,$3) RETURNING id::text`,
		eventID, label, amountCents).Scan(&p.ID)
	return p, err
}

// ListEvents returns events (optionally only upcoming/public).
func (s *Service) ListEvents(ctx context.Context, publicOnly bool) ([]Event, error) {
	q := `SELECT id::text, slug, title, event_type, description, chapter_id::text, status, is_public,
		capacity, has_waitlist, start_at, end_at, location, image_url, images FROM events`
	if publicOnly {
		q += ` WHERE is_public AND status='active'`
	}
	q += ` ORDER BY start_at DESC NULLS LAST, created_at DESC`
	rows, err := s.db.Query(ctx, q)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Event{}
	for rows.Next() {
		e, err := scanEvent(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, *e)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	for i := range out {
		_ = s.loadTags(ctx, &out[i])
		out[i].Registered = s.registeredCount(ctx, out[i].ID)
	}
	return out, nil
}

// ListUpcoming returns public, active events that haven't ended yet — soonest
// first, with prices + registered count loaded. Powers the public events index
// and the member portal's browse-and-register.
func (s *Service) ListUpcoming(ctx context.Context) ([]Event, error) {
	rows, err := s.db.Query(ctx,
		`SELECT id::text, slug, title, event_type, description, chapter_id::text, status, is_public,
		 capacity, has_waitlist, start_at, end_at, location, image_url, images FROM events
		 WHERE is_public AND status='active'
		   AND (coalesce(end_at, start_at) IS NULL OR coalesce(end_at, start_at) >= now())
		 ORDER BY start_at ASC NULLS LAST, created_at DESC`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Event{}
	for rows.Next() {
		e, err := scanEvent(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, *e)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	for i := range out {
		_ = s.loadPrices(ctx, &out[i])
		_ = s.loadConfig(ctx, &out[i])
		_ = s.loadOccurrences(ctx, &out[i])
		_ = s.loadTags(ctx, &out[i])
		out[i].Registered = s.registeredCount(ctx, out[i].ID)
	}
	return out, nil
}

// IsRegistered reports whether a contact already holds a live (non-cancelled)
// registration for an event — used to block duplicate self-registrations.
func (s *Service) IsRegistered(ctx context.Context, eventID, contactID string) (bool, error) {
	var exists bool
	err := s.db.QueryRow(ctx,
		`SELECT EXISTS(SELECT 1 FROM registrations WHERE event_id=$1 AND contact_id=$2 AND status<>'cancelled')`,
		eventID, contactID).Scan(&exists)
	return exists, err
}

// GetEvent returns an event with prices + registered count.
func (s *Service) GetEvent(ctx context.Context, id string) (*Event, error) {
	e, err := scanEvent(s.db.QueryRow(ctx,
		`SELECT id::text, slug, title, event_type, description, chapter_id::text, status, is_public,
		 capacity, has_waitlist, start_at, end_at, location, image_url, images FROM events WHERE id=$1`, id))
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	if err := s.loadPrices(ctx, e); err != nil {
		return nil, err
	}
	_ = s.loadConfig(ctx, e)
	_ = s.loadOccurrences(ctx, e)
	_ = s.loadTags(ctx, e)
	e.Registered = s.registeredCount(ctx, e.ID)
	return e, nil
}

// GetEventBySlug is the public fetch.
func (s *Service) GetEventBySlug(ctx context.Context, slug string) (*Event, error) {
	var id string
	err := s.db.QueryRow(ctx, `SELECT id::text FROM events WHERE slug=$1 AND is_public`, slug).Scan(&id)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	return s.GetEvent(ctx, id)
}

func (s *Service) loadPrices(ctx context.Context, e *Event) error {
	rows, err := s.db.Query(ctx,
		`SELECT id::text, label, amount_cents, currency FROM event_prices
		 WHERE event_id=$1 AND is_active ORDER BY weight, amount_cents`, e.ID)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var p Price
		if err := rows.Scan(&p.ID, &p.Label, &p.AmountCents, &p.Currency); err != nil {
			return err
		}
		e.Prices = append(e.Prices, p)
	}
	return rows.Err()
}

func (s *Service) registeredCount(ctx context.Context, eventID string) int {
	var n int
	_ = s.db.QueryRow(ctx,
		`SELECT count(*) FROM registrations WHERE event_id=$1 AND status IN ('registered','attended')`,
		eventID).Scan(&n)
	return n
}

func scanEvent(row pgx.Row) (*Event, error) {
	var e Event
	if err := row.Scan(&e.ID, &e.Slug, &e.Title, &e.EventType, &e.Description, &e.ChapterID,
		&e.Status, &e.IsPublic, &e.Capacity, &e.HasWaitlist, &e.StartAt, &e.EndAt, &e.Location, &e.ImageUrl, &e.Images); err != nil {
		return nil, err
	}
	if e.Images == nil {
		e.Images = []string{}
	}
	e.Tags = []crmcore.Tag{}
	return &e, nil
}

// loadTags fills e.Tags with the event's active tags (rows in `tags` with
// used_for='event', joined through taggables). e.Tags is always a non-nil slice.
func (s *Service) loadTags(ctx context.Context, e *Event) error {
	e.Tags = []crmcore.Tag{}
	rows, err := s.db.Query(ctx, `SELECT t.id::text, t.name, t.label, t.parent_id::text, t.color, t.used_for
		FROM tags t JOIN taggables tg ON tg.tag_id = t.id
		WHERE tg.entity_type='event' AND tg.entity_id=$1::uuid AND t.is_active
		ORDER BY t.label`, e.ID)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var t crmcore.Tag
		if err := rows.Scan(&t.ID, &t.Name, &t.Label, &t.ParentID, &t.Color, &t.UsedFor); err != nil {
			return err
		}
		e.Tags = append(e.Tags, t)
	}
	return rows.Err()
}

// syncTags sets an event's tags to exactly tagIDs: clears the existing taggables
// for the event, then re-attaches each id via the generic crmcore tag linker.
func (s *Service) syncTags(ctx context.Context, eventID string, tagIDs []string) error {
	if _, err := s.db.Exec(ctx,
		`DELETE FROM taggables WHERE entity_type='event' AND entity_id=$1::uuid`, eventID); err != nil {
		return err
	}
	for _, id := range tagIDs {
		if id == "" {
			continue
		}
		if err := s.core.AttachTag(ctx, id, "event", eventID); err != nil {
			return err
		}
	}
	return nil
}

// ---------- Promo codes ----------

// CreatePromoCode inserts a promo code.
func (s *Service) CreatePromoCode(ctx context.Context, code, discountType string, value int64, maxUses int) (string, error) {
	var id string
	err := s.db.QueryRow(ctx, `INSERT INTO promo_codes (code, discount_type, discount_value, max_uses)
		VALUES ($1,$2,$3,$4) RETURNING id::text`, code, discountType, value, maxUses).Scan(&id)
	return id, err
}

type promo struct {
	id           string
	discountType string
	value        int64
}

func (s *Service) resolvePromo(ctx context.Context, code string) (*promo, error) {
	if code == "" {
		return nil, nil
	}
	var p promo
	var maxUses, used int
	err := s.db.QueryRow(ctx, `SELECT id::text, discount_type, discount_value, max_uses, used_count
		FROM promo_codes WHERE code=$1 AND is_active
		  AND (active_from IS NULL OR active_from <= current_date)
		  AND (active_to IS NULL OR active_to >= current_date)`, code).
		Scan(&p.id, &p.discountType, &p.value, &maxUses, &used)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, &ValidationError{Msg: "invalid or expired promo code"}
	}
	if err != nil {
		return nil, err
	}
	if maxUses > 0 && used >= maxUses {
		return nil, &ValidationError{Msg: "promo code usage limit reached"}
	}
	return &p, nil
}

func applyDiscount(amount int64, p *promo) int64 {
	if p == nil {
		return amount
	}
	if p.discountType == "percent" {
		d := amount * p.value / 100
		return maxZero(amount - d)
	}
	return maxZero(amount - p.value)
}

// ---------- Registration ----------

// Register enrolls a contact, handling capacity/waitlist, promo codes, and payment.
func (s *Service) Register(ctx context.Context, in RegisterInput, actorID string) (*Registration, error) {
	if in.ContactID == "" || in.EventID == "" {
		return nil, &ValidationError{Msg: "contact_id and event_id are required"}
	}
	e, err := s.GetEvent(ctx, in.EventID)
	if err != nil {
		return nil, err
	}

	// Determine fee.
	var amount int64
	var priceID any
	if in.PriceID != "" {
		if err := s.db.QueryRow(ctx,
			`SELECT amount_cents FROM event_prices WHERE id=$1 AND event_id=$2`,
			in.PriceID, in.EventID).Scan(&amount); err != nil {
			return nil, &ValidationError{Msg: "invalid price for event"}
		}
		priceID = in.PriceID
	}

	// Promo.
	pr, err := s.resolvePromo(ctx, in.PromoCode)
	if err != nil {
		return nil, err
	}
	amount = applyDiscount(amount, pr)

	// Capacity -> waitlist.
	status := "registered"
	if e.Capacity > 0 && s.registeredCount(ctx, e.ID) >= e.Capacity {
		if !e.HasWaitlist {
			return nil, &ValidationError{Msg: "event is full"}
		}
		status = "waitlisted"
	}

	role := in.Role
	if role == "" {
		role = "attendee"
	}

	// Payment for paid, non-waitlisted registrations. The charge is attributed to
	// the PAYER — the member who made the booking (RegisteredBy) when set, else the
	// attendee themselves (self-registration).
	payerID := in.RegisteredBy
	if payerID == "" {
		payerID = in.ContactID
	}
	var orderID any
	if status == "registered" && amount > 0 && in.Method != "" {
		order, err := s.fr.RecordDonation(ctx, fundraising.DonationInput{
			ContactID: payerID, AmountCents: amount, Method: in.Method, Token: in.Token,
			Source: "event", ChapterID: e.ChapterID,
		}, actorID)
		if err != nil {
			return nil, err
		}
		orderID = order.ID
	}

	var promoID any
	if pr != nil {
		promoID = pr.id
	}
	answers := string(in.Answers)
	if answers == "" {
		answers = "{}"
	}
	var id string
	err = s.db.QueryRow(ctx, `INSERT INTO registrations
		(event_id, occurrence_id, contact_id, registered_by_contact_id, status, role, price_id, amount_cents, order_id, promo_code_id, source, answers)
		VALUES ($1,NULLIF($2,'')::uuid,$3,NULLIF($4,'')::uuid,$5,$6,$7,$8,$9,$10,$11,$12::jsonb) RETURNING id::text`,
		in.EventID, in.OccurrenceID, in.ContactID, in.RegisteredBy, status, role, priceID, amount, orderID, promoID, nzStr(in.Source, "manual"), answers).Scan(&id)
	if err != nil {
		return nil, err
	}
	if pr != nil {
		_, _ = s.db.Exec(ctx, `UPDATE promo_codes SET used_count=used_count+1 WHERE id=$1`, pr.id)
	}
	subj := fmt.Sprintf("Registered: %s (%s)", e.Title, status)
	_, _ = s.core.CreateActivity(ctx, crmcore.Activity{
		ContactID: in.ContactID, Type: "event_registration", Subject: &subj, CreatedBy: nonEmpty(actorID),
	})
	s.enqueueConfirmation(ctx, id)
	return s.getRegistration(ctx, id)
}

// SeatCheck is the result of pre-validating an event seat during a mixed-cart
// checkout: the server-priced fee and whether the seat lands as 'registered' or
// 'waitlisted'. It is computed BEFORE the cart is charged so we never take money
// for a seat we can't grant (a full event with no waitlist returns an error here).
type SeatCheck struct {
	EventID      string
	OccurrenceID string
	PriceID      string
	AmountCents  int64
	Status       string // registered | waitlisted
	Answers      json.RawMessage
}

// PriceSeat resolves an event's seat for a mixed-cart checkout: it validates the
// event+price, computes the fee server-side (clients never set event prices), and
// determines registered-vs-waitlisted from current capacity. It writes NOTHING —
// it only decides, so the caller can abort (no charge) on a full event. Call this
// for every event line BEFORE fundraising.PlaceOrder.
func (s *Service) PriceSeat(ctx context.Context, eventID, occurrenceID, priceID string, answers json.RawMessage) (*SeatCheck, error) {
	if eventID == "" {
		return nil, &ValidationError{Msg: "event_id is required"}
	}
	e, err := s.GetEvent(ctx, eventID)
	if err != nil {
		return nil, err
	}
	var amount int64
	if priceID != "" {
		if err := s.db.QueryRow(ctx,
			`SELECT amount_cents FROM event_prices WHERE id=$1 AND event_id=$2`,
			priceID, eventID).Scan(&amount); err != nil {
			return nil, &ValidationError{Msg: "invalid price for event"}
		}
	}
	status := "registered"
	if e.Capacity > 0 && s.registeredCount(ctx, e.ID) >= e.Capacity {
		if !e.HasWaitlist {
			return nil, &ValidationError{Msg: fmt.Sprintf("event is full: %s", e.Title)}
		}
		status = "waitlisted"
	}
	return &SeatCheck{
		EventID: eventID, OccurrenceID: occurrenceID, PriceID: priceID,
		AmountCents: amount, Status: status, Answers: answers,
	}, nil
}

// MaterializeSeat writes the registration row for a pre-priced seat, linking it to
// an already-placed order. It does NOT charge — the cart's single payment (via
// fundraising.PlaceOrder) already covers the fee. ContactID is both the attendee
// and payer (guest self-registration). Call this AFTER the order is placed and the
// charge succeeded. Returns the created registration (status = the pre-checked
// registered/waitlisted value).
func (s *Service) MaterializeSeat(ctx context.Context, sc *SeatCheck, contactID, orderID, source string) (*Registration, error) {
	if source == "" {
		source = "public-checkout"
	}
	var priceID any
	if sc.PriceID != "" {
		priceID = sc.PriceID
	}
	var orderIDArg any
	if orderID != "" {
		orderIDArg = orderID
	}
	answers := string(sc.Answers)
	if answers == "" {
		answers = "{}"
	}
	var id string
	err := s.db.QueryRow(ctx, `INSERT INTO registrations
		(event_id, occurrence_id, contact_id, registered_by_contact_id, status, role, price_id, amount_cents, order_id, source, answers)
		VALUES ($1,NULLIF($2,'')::uuid,$3,$3,$4,'attendee',$5,$6,$7,$8,$9::jsonb) RETURNING id::text`,
		sc.EventID, sc.OccurrenceID, contactID, sc.Status, priceID, sc.AmountCents, orderIDArg, source, answers).Scan(&id)
	if err != nil {
		return nil, err
	}
	subj := fmt.Sprintf("Registered (%s)", sc.Status)
	_, _ = s.core.CreateActivity(ctx, crmcore.Activity{
		ContactID: contactID, Type: "event_registration", Subject: &subj,
	})
	s.enqueueConfirmation(ctx, id)
	return s.getRegistration(ctx, id)
}

// PublicRegister is the guest signup path.
func (s *Service) PublicRegister(ctx context.Context, email, first, last, eventSlug, priceID, promoCode, method, token, occurrenceID string, answers json.RawMessage) (*Registration, error) {
	e, err := s.GetEventBySlug(ctx, eventSlug)
	if err != nil {
		return nil, err
	}
	contactID, err := s.contacts.FindOrCreateByEmail(ctx, email, first, last, "")
	if err != nil {
		return nil, err
	}
	m := method
	if m == "" {
		m = "card"
	}
	return s.Register(ctx, RegisterInput{
		ContactID: contactID, EventID: e.ID, OccurrenceID: occurrenceID, PriceID: priceID, PromoCode: promoCode,
		Method: m, Token: token, Source: "public", Answers: answers,
	}, "")
}

// CheckIn marks a registration attended.
func (s *Service) CheckIn(ctx context.Context, registrationID string) (*Registration, error) {
	ct, err := s.db.Exec(ctx,
		`UPDATE registrations SET status='attended', checked_in_at=now(), updated_at=now()
		 WHERE id=$1 AND status IN ('registered','waitlisted')`, registrationID)
	if err != nil {
		return nil, err
	}
	if ct.RowsAffected() == 0 {
		return nil, ErrNotFound
	}
	return s.getRegistration(ctx, registrationID)
}

// Cancel cancels a registration. If the cancellation frees a seat on a
// capacity-limited event that runs a waitlist, it promotes the oldest waitlisted
// registration(s) to 'registered' (up to the number of freed seats) and enqueues
// a "a spot opened" email for each promoted attendee.
func (s *Service) Cancel(ctx context.Context, registrationID string) error {
	// Find the event + whether this cancellation actually frees a live seat. Only
	// 'registered'/'attended' rows count toward capacity, so cancelling an already
	// cancelled or waitlisted row does not free anything.
	var eventID, prevStatus string
	err := s.db.QueryRow(ctx,
		`SELECT event_id::text, status FROM registrations WHERE id=$1`, registrationID).
		Scan(&eventID, &prevStatus)
	if errors.Is(err, pgx.ErrNoRows) {
		return ErrNotFound
	}
	if err != nil {
		return err
	}

	ct, err := s.db.Exec(ctx,
		`UPDATE registrations SET status='cancelled', updated_at=now() WHERE id=$1`, registrationID)
	if err != nil {
		return err
	}
	if ct.RowsAffected() == 0 {
		return ErrNotFound
	}

	// Only a formerly-counted seat frees capacity for the waitlist.
	if prevStatus == "registered" || prevStatus == "attended" {
		s.promoteWaitlist(ctx, eventID)
	}
	return nil
}

// promoteWaitlist fills any freed seats from the waitlist. For each open seat it
// locks and promotes the OLDEST waitlisted registration (FIFO by created_at) in a
// transaction with FOR UPDATE SKIP LOCKED, so concurrent cancellations never
// promote the same row twice or over-fill the event. Best-effort: a failure to
// promote one seat is logged via the activity feed only (no error propagates to
// the cancel caller).
func (s *Service) promoteWaitlist(ctx context.Context, eventID string) {
	e, err := s.GetEvent(ctx, eventID)
	if err != nil || !e.HasWaitlist || e.Capacity <= 0 {
		return
	}
	// Promote one at a time, re-checking capacity each loop (registeredCount is
	// recomputed after each promotion). Bound the loop by current free seats.
	for {
		if s.registeredCount(ctx, eventID) >= e.Capacity {
			return
		}
		promotedID, ok := s.promoteOne(ctx, eventID)
		if !ok {
			return // waitlist empty
		}
		if s.enq != nil && s.newPromote != nil {
			_ = s.enq.Enqueue(ctx, s.newPromote(promotedID))
		}
		var cid string
		if s.db.QueryRow(ctx, `SELECT contact_id::text FROM registrations WHERE id=$1`, promotedID).Scan(&cid) == nil {
			subj := fmt.Sprintf("Promoted from waitlist: %s", e.Title)
			_, _ = s.core.CreateActivity(ctx, crmcore.Activity{
				ContactID: cid, Type: "event_registration", Subject: &subj,
			})
		}
	}
}

// promoteOne atomically moves the single oldest waitlisted registration to
// 'registered' and returns its id. ok=false when the waitlist is empty. Uses
// FOR UPDATE SKIP LOCKED so two concurrent cancels promote two DIFFERENT rows.
func (s *Service) promoteOne(ctx context.Context, eventID string) (string, bool) {
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return "", false
	}
	defer tx.Rollback(ctx)

	var regID string
	err = tx.QueryRow(ctx, `
		SELECT id::text FROM registrations
		WHERE event_id=$1 AND status='waitlisted'
		ORDER BY created_at
		FOR UPDATE SKIP LOCKED
		LIMIT 1`, eventID).Scan(&regID)
	if errors.Is(err, pgx.ErrNoRows) || err != nil {
		return "", false
	}
	if _, err := tx.Exec(ctx,
		`UPDATE registrations SET status='registered', updated_at=now() WHERE id=$1`, regID); err != nil {
		return "", false
	}
	if err := tx.Commit(ctx); err != nil {
		return "", false
	}
	return regID, true
}

// Participants lists an event's registrations.
func (s *Service) Participants(ctx context.Context, eventID string) ([]Registration, error) {
	rows, err := s.db.Query(ctx, `SELECT r.id::text, r.event_id::text, r.occurrence_id::text, r.contact_id::text,
		c.display_name, r.status, r.role, r.amount_cents, r.answers, r.checked_in_at, r.created_at
		FROM registrations r JOIN contacts c ON c.id=r.contact_id
		WHERE r.event_id=$1 ORDER BY r.created_at`, eventID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Registration{}
	for rows.Next() {
		var r Registration
		if err := rows.Scan(&r.ID, &r.EventID, &r.OccurrenceID, &r.ContactID, &r.ContactName, &r.Status, &r.Role,
			&r.AmountCents, &r.Answers, &r.CheckedInAt, &r.CreatedAt); err != nil {
			return nil, err
		}
		out = append(out, r)
	}
	return out, rows.Err()
}

// ForContact lists a contact's registrations with event titles (attendee == contactID).
func (s *Service) ForContact(ctx context.Context, contactID string) ([]Registration, error) {
	rows, err := s.db.Query(ctx, `SELECT r.id::text, r.event_id::text, r.contact_id::text, r.registered_by_contact_id::text,
		e.title, r.status, r.role, r.amount_cents, r.checked_in_at, r.created_at
		FROM registrations r JOIN events e ON e.id=r.event_id
		WHERE r.contact_id=$1 ORDER BY r.created_at DESC`, contactID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Registration{}
	for rows.Next() {
		var r Registration
		if err := rows.Scan(&r.ID, &r.EventID, &r.ContactID, &r.RegisteredBy, &r.ContactName, &r.Status, &r.Role,
			&r.AmountCents, &r.CheckedInAt, &r.CreatedAt); err != nil {
			return nil, err
		}
		out = append(out, r)
	}
	return out, rows.Err()
}

// ForMember lists registrations the member is involved in — their own
// (contact_id) plus any they booked for family members
// (registered_by_contact_id). ContactName is always the ATTENDEE's name. Same
// shape/ordering as ForContact.
func (s *Service) ForMember(ctx context.Context, memberID string) ([]Registration, error) {
	rows, err := s.db.Query(ctx, `SELECT r.id::text, r.event_id::text, r.contact_id::text, r.registered_by_contact_id::text,
		e.title, r.status, r.role, r.amount_cents, r.checked_in_at, r.created_at
		FROM registrations r JOIN events e ON e.id=r.event_id
		WHERE r.contact_id=$1 OR r.registered_by_contact_id=$1 ORDER BY r.created_at DESC`, memberID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Registration{}
	for rows.Next() {
		var r Registration
		if err := rows.Scan(&r.ID, &r.EventID, &r.ContactID, &r.RegisteredBy, &r.ContactName, &r.Status, &r.Role,
			&r.AmountCents, &r.CheckedInAt, &r.CreatedAt); err != nil {
			return nil, err
		}
		out = append(out, r)
	}
	return out, rows.Err()
}

func (s *Service) getRegistration(ctx context.Context, id string) (*Registration, error) {
	var r Registration
	err := s.db.QueryRow(ctx, `SELECT r.id::text, r.event_id::text, r.occurrence_id::text, r.contact_id::text, r.registered_by_contact_id::text,
		c.display_name, r.status, r.role, r.amount_cents, r.answers, r.checked_in_at, r.created_at
		FROM registrations r JOIN contacts c ON c.id=r.contact_id WHERE r.id=$1`, id).
		Scan(&r.ID, &r.EventID, &r.OccurrenceID, &r.ContactID, &r.RegisteredBy, &r.ContactName, &r.Status, &r.Role,
			&r.AmountCents, &r.Answers, &r.CheckedInAt, &r.CreatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrNotFound
	}
	return &r, err
}

// loadConfig loads the raw event config JSONB (holds registration_fields).
func (s *Service) loadConfig(ctx context.Context, e *Event) error {
	return s.db.QueryRow(ctx, `SELECT config FROM events WHERE id=$1`, e.ID).Scan(&e.Config)
}

// loadOccurrences loads an event's dated sessions.
func (s *Service) loadOccurrences(ctx context.Context, e *Event) error {
	rows, err := s.db.Query(ctx,
		`SELECT id::text, start_at, end_at, capacity, location FROM event_occurrences
		 WHERE event_id=$1 ORDER BY start_at`, e.ID)
	if err != nil {
		return err
	}
	defer rows.Close()
	e.Occurrences = []Occurrence{}
	for rows.Next() {
		var o Occurrence
		if err := rows.Scan(&o.ID, &o.StartAt, &o.EndAt, &o.Capacity, &o.Location); err != nil {
			return err
		}
		e.Occurrences = append(e.Occurrences, o)
	}
	return rows.Err()
}

// AddOccurrence adds a dated session to an event.
func (s *Service) AddOccurrence(ctx context.Context, eventID string, in OccurrenceInput) (*Occurrence, error) {
	var o Occurrence
	err := s.db.QueryRow(ctx,
		`INSERT INTO event_occurrences (event_id, start_at, end_at, capacity, location)
		 VALUES ($1,$2,$3,$4,$5) RETURNING id::text, start_at, end_at, capacity, location`,
		eventID, in.StartAt, in.EndAt, in.Capacity, in.Location).Scan(&o.ID, &o.StartAt, &o.EndAt, &o.Capacity, &o.Location)
	return &o, err
}

// DeleteOccurrence removes a session.
func (s *Service) DeleteOccurrence(ctx context.Context, id string) error {
	ct, err := s.db.Exec(ctx, `DELETE FROM event_occurrences WHERE id=$1`, id)
	if err != nil {
		return err
	}
	if ct.RowsAffected() == 0 {
		return ErrNotFound
	}
	return nil
}

// SetRegistrationForm stores the custom registration fields in the event config.
func (s *Service) SetRegistrationForm(ctx context.Context, eventID string, fields []FormField) error {
	fj, err := json.Marshal(fields)
	if err != nil {
		return err
	}
	ct, err := s.db.Exec(ctx,
		`UPDATE events SET config = config || jsonb_build_object('registration_fields', $2::jsonb), updated_at=now() WHERE id=$1`,
		eventID, string(fj))
	if err != nil {
		return err
	}
	if ct.RowsAffected() == 0 {
		return ErrNotFound
	}
	return nil
}

// --- helpers ---

func deref(s *string) string {
	if s == nil {
		return ""
	}
	return *s
}
func nzStr(s, def string) string {
	if s == "" {
		return def
	}
	return s
}
func nonEmpty(s string) *string {
	if s == "" {
		return nil
	}
	return &s
}

// nonNilStrs returns s, or an empty (non-nil) slice when s is nil — so a missing
// gallery is written as the array '{}' rather than SQL NULL into a NOT NULL column.
func nonNilStrs(s []string) []string {
	if s == nil {
		return []string{}
	}
	return s
}
func maxZero(v int64) int64 {
	if v < 0 {
		return 0
	}
	return v
}
