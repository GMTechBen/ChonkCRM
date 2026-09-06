// Package membership implements membership types and memberships. Status is
// computed from dates + the type's grace period so it can never drift out of sync.
package membership

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"gitlab.com/gmtech1/opencrm/internal/domain/contact"
	"gitlab.com/gmtech1/opencrm/internal/domain/crmcore"
	"gitlab.com/gmtech1/opencrm/internal/domain/fundraising"
)

// ErrNotFound is returned when a type/membership is missing.
var ErrNotFound = errors.New("membership: not found")

// ValidationError signals bad input (HTTP 422).
type ValidationError struct{ Msg string }

func (e *ValidationError) Error() string { return e.Msg }

// Service coordinates memberships.
type Service struct {
	db       *pgxpool.Pool
	fr       *fundraising.Service
	core     *crmcore.Service
	contacts *contact.Service
}

// New builds the service.
func New(db *pgxpool.Pool, fr *fundraising.Service, core *crmcore.Service, contacts *contact.Service) *Service {
	return &Service{db: db, fr: fr, core: core, contacts: contacts}
}

// PublicJoin is a guest membership signup: match/create the contact by email,
// then join the given type.
func (s *Service) PublicJoin(ctx context.Context, email, first, last, typeID, method, token string) (*Membership, error) {
	if email == "" || typeID == "" {
		return nil, &ValidationError{Msg: "email and type_id are required"}
	}
	contactID, err := s.contacts.FindOrCreateByEmail(ctx, email, first, last, "")
	if err != nil {
		return nil, err
	}
	m := method
	if m == "" {
		m = "card"
	}
	return s.Join(ctx, JoinInput{ContactID: contactID, TypeID: typeID, Method: m, Token: token, Source: "public"}, "")
}

// MembershipType configures a tier.
type MembershipType struct {
	ID               string  `json:"id"`
	Name             string  `json:"name"`
	Tier             *string `json:"tier,omitempty"`
	Description      *string `json:"description,omitempty"`
	PriceCents       int64   `json:"price_cents"`
	Currency         string  `json:"currency"`
	DurationUnit     string  `json:"duration_unit"`
	DurationInterval int     `json:"duration_interval"`
	AutoRenewDefault bool    `json:"auto_renew_default"`
	GraceDays        int     `json:"grace_days"`
	DefaultFundID    *string `json:"default_fund_id,omitempty"`
	IsActive         bool    `json:"is_active"`
}

// Membership is a member's enrollment with a computed status.
type Membership struct {
	ID                string     `json:"id"`
	ContactID         string     `json:"contact_id"`
	TypeID            string     `json:"type_id"`
	TypeName          string     `json:"type_name"`
	Tier              *string    `json:"tier,omitempty"`
	JoinDate          time.Time  `json:"join_date"`
	StartDate         time.Time  `json:"start_date"`
	EndDate           *time.Time `json:"end_date,omitempty"`
	AutoRenew         bool       `json:"auto_renew"`
	OwnerMembershipID *string    `json:"owner_membership_id,omitempty"`
	Status            string     `json:"status"`
	Source            *string    `json:"source,omitempty"`
}

// JoinInput creates a membership.
type JoinInput struct {
	ContactID         string  `json:"contact_id"`
	TypeID            string  `json:"type_id"`
	AutoRenew         *bool   `json:"auto_renew,omitempty"`
	Method            string  `json:"method,omitempty"` // if set + price>0, records payment
	Token             string  `json:"token,omitempty"`
	Source            string  `json:"source,omitempty"`
	OwnerMembershipID *string `json:"owner_membership_id,omitempty"`
}

// ---------- Types ----------

// CreateType inserts a membership type.
func (s *Service) CreateType(ctx context.Context, t MembershipType) (*MembershipType, error) {
	if t.DurationUnit == "" {
		t.DurationUnit = "year"
	}
	if t.DurationInterval <= 0 {
		t.DurationInterval = 1
	}
	if t.GraceDays < 0 {
		t.GraceDays = 30
	}
	err := s.db.QueryRow(ctx, `INSERT INTO membership_types
		(name, tier, description, price_cents, duration_unit, duration_interval,
		 auto_renew_default, grace_days, default_fund_id)
		VALUES ($1,$2,$3,$4,$5,$6,$7,$8,NULLIF($9,'')::uuid) RETURNING id::text`,
		t.Name, t.Tier, t.Description, t.PriceCents, t.DurationUnit, t.DurationInterval,
		t.AutoRenewDefault, t.GraceDays, deref(t.DefaultFundID)).Scan(&t.ID)
	if err != nil {
		return nil, err
	}
	t.Currency = "USD"
	t.IsActive = true
	return &t, nil
}

// ListTypes returns active membership types.
func (s *Service) ListTypes(ctx context.Context) ([]MembershipType, error) {
	rows, err := s.db.Query(ctx, `SELECT id::text, name, tier, description, price_cents, currency,
		duration_unit, duration_interval, auto_renew_default, grace_days, default_fund_id::text, is_active
		FROM membership_types WHERE is_active ORDER BY weight, price_cents`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []MembershipType{}
	for rows.Next() {
		var t MembershipType
		if err := rows.Scan(&t.ID, &t.Name, &t.Tier, &t.Description, &t.PriceCents, &t.Currency,
			&t.DurationUnit, &t.DurationInterval, &t.AutoRenewDefault, &t.GraceDays, &t.DefaultFundID, &t.IsActive); err != nil {
			return nil, err
		}
		out = append(out, t)
	}
	return out, rows.Err()
}

func (s *Service) getType(ctx context.Context, id string) (*MembershipType, error) {
	var t MembershipType
	err := s.db.QueryRow(ctx, `SELECT id::text, name, tier, description, price_cents, currency,
		duration_unit, duration_interval, auto_renew_default, grace_days, default_fund_id::text, is_active
		FROM membership_types WHERE id=$1`, id).
		Scan(&t.ID, &t.Name, &t.Tier, &t.Description, &t.PriceCents, &t.Currency,
			&t.DurationUnit, &t.DurationInterval, &t.AutoRenewDefault, &t.GraceDays, &t.DefaultFundID, &t.IsActive)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrNotFound
	}
	return &t, err
}

// ---------- Join / renew ----------

// Join enrolls a contact in a membership type, computing the end date from the
// type's duration, optionally recording a payment.
func (s *Service) Join(ctx context.Context, in JoinInput, actorID string) (*Membership, error) {
	if in.ContactID == "" || in.TypeID == "" {
		return nil, &ValidationError{Msg: "contact_id and type_id are required"}
	}
	t, err := s.getType(ctx, in.TypeID)
	if err != nil {
		return nil, err
	}
	start := time.Now()
	end := addDuration(start, t.DurationUnit, t.DurationInterval)
	autoRenew := t.AutoRenewDefault
	if in.AutoRenew != nil {
		autoRenew = *in.AutoRenew
	}

	var id string
	err = s.db.QueryRow(ctx, `INSERT INTO memberships
		(contact_id, type_id, join_date, start_date, end_date, auto_renew, owner_membership_id, source)
		VALUES ($1,$2,$3,$4,$5,$6,NULLIF($7,'')::uuid,$8) RETURNING id::text`,
		in.ContactID, in.TypeID, start, start, endOrNil(end, t.DurationUnit), autoRenew,
		deref(in.OwnerMembershipID), nzStr(in.Source, "manual")).Scan(&id)
	if err != nil {
		return nil, err
	}

	// Record payment for paid memberships.
	if t.PriceCents > 0 && in.Method != "" {
		_, _ = s.fr.RecordDonation(ctx, fundraising.DonationInput{
			ContactID: in.ContactID, AmountCents: t.PriceCents, Method: in.Method, Token: in.Token,
			FundID: t.DefaultFundID, Source: "membership",
		}, actorID)
	}
	// Timeline activity.
	subj := fmt.Sprintf("Joined membership: %s", t.Name)
	_, _ = s.core.CreateActivity(ctx, crmcore.Activity{
		ContactID: in.ContactID, Type: "membership", Subject: &subj, CreatedBy: nonEmpty(actorID),
	})
	return s.Get(ctx, id)
}

// Renew extends a membership by one type-duration from the later of today or its
// current end date.
func (s *Service) Renew(ctx context.Context, membershipID, actorID string) (*Membership, error) {
	m, err := s.Get(ctx, membershipID)
	if err != nil {
		return nil, err
	}
	t, err := s.getType(ctx, m.TypeID)
	if err != nil {
		return nil, err
	}
	if t.DurationUnit == "lifetime" {
		return m, nil
	}
	base := time.Now()
	if m.EndDate != nil && m.EndDate.After(base) {
		base = *m.EndDate
	}
	newEnd := addDuration(base, t.DurationUnit, t.DurationInterval)
	if _, err := s.db.Exec(ctx,
		`UPDATE memberships SET end_date=$1, updated_at=now() WHERE id=$2`, newEnd, membershipID); err != nil {
		return nil, err
	}
	if t.PriceCents > 0 {
		_, _ = s.fr.RecordDonation(ctx, fundraising.DonationInput{
			ContactID: m.ContactID, AmountCents: t.PriceCents, Method: "card",
			FundID: t.DefaultFundID, Source: "membership-renewal",
		}, actorID)
	}
	subj := fmt.Sprintf("Renewed membership: %s", m.TypeName)
	_, _ = s.core.CreateActivity(ctx, crmcore.Activity{
		ContactID: m.ContactID, Type: "membership", Subject: &subj, CreatedBy: nonEmpty(actorID),
	})
	return s.Get(ctx, membershipID)
}

// SetTier gives a contact a comped membership of newTypeID (an automation- or
// ladder-driven upgrade/downgrade). It ends only the contact's active memberships
// whose type is in scopeTypeIDs — the "same program" (e.g. a tier ladder's own
// types) — so unrelated memberships (a separate program) are left untouched. When
// scopeTypeIDs is empty, no existing membership is ended (add-only). No-op if the
// contact already holds newTypeID active.
func (s *Service) SetTier(ctx context.Context, contactID, newTypeID string, scopeTypeIDs []string, actorID string) (*Membership, error) {
	if contactID == "" || newTypeID == "" {
		return nil, &ValidationError{Msg: "contact_id and type_id are required"}
	}
	t, err := s.getType(ctx, newTypeID)
	if err != nil {
		return nil, err
	}
	// Already on this tier + active → no-op.
	var existingID string
	err = s.db.QueryRow(ctx, `SELECT id::text FROM memberships
		WHERE contact_id=$1 AND type_id=$2 AND (end_date IS NULL OR end_date >= current_date)
		  AND COALESCE(status_override,'') NOT IN ('cancelled','superseded') LIMIT 1`, contactID, newTypeID).Scan(&existingID)
	if err == nil && existingID != "" {
		return s.Get(ctx, existingID)
	}
	// End active memberships within scope only (leave other programs alone).
	if len(scopeTypeIDs) > 0 {
		_, _ = s.db.Exec(ctx, `UPDATE memberships SET end_date=current_date-1, status_override='superseded', updated_at=now()
			WHERE contact_id=$1 AND type_id = ANY($2::uuid[]) AND (end_date IS NULL OR end_date >= current_date)
			  AND COALESCE(status_override,'') NOT IN ('cancelled','superseded')`, contactID, scopeTypeIDs)
	}
	// Start the new comped tier (no payment).
	start := time.Now()
	end := addDuration(start, t.DurationUnit, t.DurationInterval)
	var id string
	if err := s.db.QueryRow(ctx, `INSERT INTO memberships
		(contact_id, type_id, join_date, start_date, end_date, auto_renew, source)
		VALUES ($1,$2,$3,$4,$5,$6,'automation') RETURNING id::text`,
		contactID, newTypeID, start, start, endOrNil(end, t.DurationUnit), t.AutoRenewDefault).Scan(&id); err != nil {
		return nil, err
	}
	subj := fmt.Sprintf("Membership changed to: %s", t.Name)
	_, _ = s.core.CreateActivity(ctx, crmcore.Activity{
		ContactID: contactID, Type: "membership", Subject: &subj, CreatedBy: nonEmpty(actorID),
	})
	return s.Get(ctx, id)
}

// UpdateMembershipInput carries the editable fields of a single membership
// record. All fields are optional — only non-nil fields are applied. Setting
// TypeID switches the record's tier in place (no comp/supersede logic, unlike
// SetTier which manages a whole tier ladder).
type UpdateMembershipInput struct {
	TypeID         *string    `json:"type_id,omitempty"`
	AutoRenew      *bool      `json:"auto_renew,omitempty"`
	StatusOverride *string    `json:"status_override,omitempty"` // "", active, cancelled, superseded, grace, expired
	StartDate      *time.Time `json:"start_date,omitempty"`
	EndDate        *time.Time `json:"end_date,omitempty"`
	Source         *string    `json:"source,omitempty"`
}

// UpdateMembership applies partial edits to a membership record and returns the
// refreshed row (with recomputed status).
func (s *Service) UpdateMembership(ctx context.Context, id string, in UpdateMembershipInput, actorID string) (*Membership, error) {
	cur, err := s.Get(ctx, id)
	if err != nil {
		return nil, err
	}
	if in.TypeID != nil && *in.TypeID != "" {
		if _, err := s.getType(ctx, *in.TypeID); err != nil {
			return nil, err
		}
	}
	sets := []string{"updated_at=now()"}
	args := []any{}
	add := func(frag string, v any) { args = append(args, v); sets = append(sets, fmt.Sprintf(frag, len(args))) }
	if in.TypeID != nil && *in.TypeID != "" {
		add("type_id=$%d::uuid", *in.TypeID)
	}
	if in.AutoRenew != nil {
		add("auto_renew=$%d", *in.AutoRenew)
	}
	if in.StatusOverride != nil {
		add("status_override=NULLIF($%d,'')", *in.StatusOverride)
	}
	if in.StartDate != nil {
		add("start_date=$%d", *in.StartDate)
	}
	if in.EndDate != nil {
		add("end_date=$%d", *in.EndDate)
	}
	if in.Source != nil {
		add("source=NULLIF($%d,'')", *in.Source)
	}
	args = append(args, id)
	q := fmt.Sprintf("UPDATE memberships SET %s WHERE id=$%d", strings.Join(sets, ", "), len(args))
	if _, err := s.db.Exec(ctx, q, args...); err != nil {
		return nil, err
	}
	subj := fmt.Sprintf("Updated membership: %s", cur.TypeName)
	_, _ = s.core.CreateActivity(ctx, crmcore.Activity{
		ContactID: cur.ContactID, Type: "membership", Subject: &subj, CreatedBy: nonEmpty(actorID),
	})
	return s.Get(ctx, id)
}

// UpdateType applies partial edits to a membership type. Empty/zero fields on the
// input are ignored except IsActive (always written) so a type can be deactivated.
func (s *Service) UpdateType(ctx context.Context, t MembershipType) (*MembershipType, error) {
	if t.ID == "" {
		return nil, &ValidationError{Msg: "id is required"}
	}
	cur, err := s.getType(ctx, t.ID)
	if err != nil {
		return nil, err
	}
	if t.Name != "" {
		cur.Name = t.Name
	}
	cur.Tier = t.Tier
	cur.Description = t.Description
	cur.PriceCents = t.PriceCents
	if t.DurationUnit != "" {
		cur.DurationUnit = t.DurationUnit
	}
	if t.DurationInterval > 0 {
		cur.DurationInterval = t.DurationInterval
	}
	cur.AutoRenewDefault = t.AutoRenewDefault
	if t.GraceDays >= 0 {
		cur.GraceDays = t.GraceDays
	}
	cur.DefaultFundID = t.DefaultFundID
	cur.IsActive = t.IsActive
	if _, err := s.db.Exec(ctx, `UPDATE membership_types SET
		name=$1, tier=$2, description=$3, price_cents=$4, duration_unit=$5,
		duration_interval=$6, auto_renew_default=$7, grace_days=$8,
		default_fund_id=NULLIF($9,'')::uuid, is_active=$10
		WHERE id=$11`,
		cur.Name, cur.Tier, cur.Description, cur.PriceCents, cur.DurationUnit,
		cur.DurationInterval, cur.AutoRenewDefault, cur.GraceDays,
		deref(cur.DefaultFundID), cur.IsActive, t.ID); err != nil {
		return nil, err
	}
	return cur, nil
}

// Get returns a membership with type info + computed status.
func (s *Service) Get(ctx context.Context, id string) (*Membership, error) {
	m, err := s.scan(ctx, `WHERE m.id=$1`, id)
	if err != nil {
		return nil, err
	}
	if len(m) == 0 {
		return nil, ErrNotFound
	}
	return &m[0], nil
}

// ForContact lists a contact's memberships.
func (s *Service) ForContact(ctx context.Context, contactID string) ([]Membership, error) {
	return s.scan(ctx, `WHERE m.contact_id=$1 ORDER BY m.created_at DESC`, contactID)
}

func (s *Service) scan(ctx context.Context, whereClause string, args ...any) ([]Membership, error) {
	rows, err := s.db.Query(ctx, `
		SELECT m.id::text, m.contact_id::text, m.type_id::text, mt.name, mt.tier,
		       m.join_date, m.start_date, m.end_date, m.auto_renew, m.owner_membership_id::text,
		       m.status_override, mt.grace_days, mt.duration_unit, m.source
		FROM memberships m JOIN membership_types mt ON mt.id=m.type_id `+whereClause, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Membership{}
	for rows.Next() {
		var m Membership
		var override *string
		var grace int
		var durUnit string
		if err := rows.Scan(&m.ID, &m.ContactID, &m.TypeID, &m.TypeName, &m.Tier,
			&m.JoinDate, &m.StartDate, &m.EndDate, &m.AutoRenew, &m.OwnerMembershipID,
			&override, &grace, &durUnit, &m.Source); err != nil {
			return nil, err
		}
		m.Status = computeStatus(m.EndDate, grace, durUnit, deref(override))
		out = append(out, m)
	}
	return out, rows.Err()
}

// ExpiringSoon returns memberships whose end_date falls within the next `days`
// (used by the renewal-reminder job).
func (s *Service) ExpiringSoon(ctx context.Context, days int) ([]Membership, error) {
	return s.scan(ctx,
		`WHERE m.end_date IS NOT NULL AND m.end_date >= current_date
		   AND m.end_date <= current_date + ($1 || ' days')::interval
		 ORDER BY m.end_date`, days)
}

// RemindExpiring logs a reminder activity for each soon-to-expire membership and
// returns the count processed.
func (s *Service) RemindExpiring(ctx context.Context, days int) (int, error) {
	list, err := s.ExpiringSoon(ctx, days)
	if err != nil {
		return 0, err
	}
	for _, m := range list {
		subj := fmt.Sprintf("Membership expiring %s: %s", m.EndDate.Format("2006-01-02"), m.TypeName)
		_, _ = s.core.CreateActivity(ctx, crmcore.Activity{
			ContactID: m.ContactID, Type: "membership_reminder", Subject: &subj,
		})
	}
	return len(list), nil
}

// Counts returns current-member counts by type.
func (s *Service) Counts(ctx context.Context) (map[string]int64, error) {
	rows, err := s.db.Query(ctx, `
		SELECT mt.name, count(*)
		FROM memberships m JOIN membership_types mt ON mt.id=m.type_id
		WHERE m.end_date IS NULL OR m.end_date >= current_date
		GROUP BY mt.name ORDER BY count(*) DESC`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[string]int64{}
	for rows.Next() {
		var name string
		var n int64
		if err := rows.Scan(&name, &n); err != nil {
			return nil, err
		}
		out[name] = n
	}
	return out, rows.Err()
}

// --- helpers ---

func computeStatus(end *time.Time, graceDays int, durUnit, override string) string {
	if override != "" {
		return override
	}
	if durUnit == "lifetime" || end == nil {
		return "current"
	}
	today := time.Now().Truncate(24 * time.Hour)
	if !today.After(*end) {
		return "current"
	}
	if !today.After(end.AddDate(0, 0, graceDays)) {
		return "grace"
	}
	return "lapsed"
}

func addDuration(base time.Time, unit string, n int) time.Time {
	if n <= 0 {
		n = 1
	}
	switch unit {
	case "month":
		return base.AddDate(0, n, 0)
	case "lifetime":
		return base
	default:
		return base.AddDate(n, 0, 0)
	}
}

func endOrNil(end time.Time, unit string) any {
	if unit == "lifetime" {
		return nil
	}
	return end
}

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
