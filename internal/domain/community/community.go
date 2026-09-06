// Package community powers the constituent-facing "Community Hub": access grants,
// the catalog of gate-able audiences, and (in later phases) the member dashboard
// stats aggregator. It reads across existing domains but stores only its own
// access_grants rows; membership- and chapter-derived entitlements are computed
// on the fly (see auth.ConstituentAuth.Entitlements).
package community

import (
	"context"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Service coordinates community access.
type Service struct{ db *pgxpool.Pool }

// New builds the service.
func New(db *pgxpool.Pool) *Service { return &Service{db: db} }

// AccessGrant is an explicit, ad-hoc entitlement assigned to a contact (e.g.
// "board", "youth-camp") independent of membership. (Named AccessGrant to avoid a
// Huma schema-name collision with grants.Grant.)
type AccessGrant struct {
	ID          string     `json:"id"`
	ContactID   string     `json:"contact_id"`
	Entitlement string     `json:"entitlement"`
	Source      string     `json:"source"`
	Note        string     `json:"note,omitempty"`
	ExpiresAt   *time.Time `json:"expires_at,omitempty"`
	CreatedAt   time.Time  `json:"created_at"`
}

// Audience is a gate-able entitlement string offered to content authors, with a
// human label and its origin so the admin UI can group the picker.
type Audience struct {
	Entitlement string `json:"entitlement"`
	Label       string `json:"label"`
	Kind        string `json:"kind"` // base | membership | chapter | grant
}

// ListGrants returns a contact's explicit access grants (newest first).
func (s *Service) ListGrants(ctx context.Context, contactID string) ([]AccessGrant, error) {
	rows, err := s.db.Query(ctx, `
		SELECT id::text, contact_id::text, entitlement, source, COALESCE(note,''), expires_at, created_at
		FROM access_grants WHERE contact_id=$1 ORDER BY created_at DESC`, contactID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []AccessGrant{}
	for rows.Next() {
		var g AccessGrant
		if err := rows.Scan(&g.ID, &g.ContactID, &g.Entitlement, &g.Source, &g.Note, &g.ExpiresAt, &g.CreatedAt); err != nil {
			return nil, err
		}
		out = append(out, g)
	}
	return out, rows.Err()
}

// AddGrant creates (or updates the expiry/note of) an explicit grant. grantedBy
// is the staff user id ("" for automated grants).
func (s *Service) AddGrant(ctx context.Context, contactID, entitlement, note, grantedBy string, expiresAt *time.Time) (AccessGrant, error) {
	var by any
	if grantedBy != "" {
		by = grantedBy
	}
	var g AccessGrant
	err := s.db.QueryRow(ctx, `
		INSERT INTO access_grants (contact_id, entitlement, source, granted_by, note, expires_at)
		VALUES ($1,$2,'manual',$3,NULLIF($4,''),$5)
		ON CONFLICT (contact_id, entitlement)
		DO UPDATE SET note=EXCLUDED.note, expires_at=EXCLUDED.expires_at, granted_by=EXCLUDED.granted_by
		RETURNING id::text, contact_id::text, entitlement, source, COALESCE(note,''), expires_at, created_at`,
		contactID, entitlement, by, note, expiresAt).
		Scan(&g.ID, &g.ContactID, &g.Entitlement, &g.Source, &g.Note, &g.ExpiresAt, &g.CreatedAt)
	return g, err
}

// RevokeGrant deletes an explicit grant by id.
func (s *Service) RevokeGrant(ctx context.Context, id string) error {
	_, err := s.db.Exec(ctx, `DELETE FROM access_grants WHERE id=$1`, id)
	return err
}

// Audiences lists every entitlement string that content can be gated to: the base
// "community", each membership tier, each active chapter, and any custom grant/tag
// audiences already in use. This drives the content audience picker.
func (s *Service) Audiences(ctx context.Context) ([]Audience, error) {
	out := []Audience{
		{Entitlement: "community", Label: "All registered community", Kind: "base"},
		{Entitlement: "member", Label: "Any active member", Kind: "membership"},
	}

	// Membership tiers -> "member:<tier>".
	if err := s.appendRows(ctx, &out, "membership", `
		SELECT DISTINCT 'member:'||COALESCE(NULLIF(tier,''), lower(name)), name
		FROM membership_types WHERE is_active ORDER BY 1`); err != nil {
		return nil, err
	}
	// Chapters -> "chapter:<slug>".
	if err := s.appendRows(ctx, &out, "chapter", `
		SELECT 'chapter:'||slug, name FROM chapters WHERE is_active ORDER BY name`); err != nil {
		return nil, err
	}
	// Custom audiences already granted or tagged.
	if err := s.appendRows(ctx, &out, "grant", `
		SELECT DISTINCT entitlement, entitlement FROM access_grants
		UNION
		SELECT DISTINCT name, label FROM tags
		WHERE is_active AND name LIKE 'audience:%'
		ORDER BY 1`); err != nil {
		return nil, err
	}
	return out, nil
}

// ---------- Dashboard stats ----------

// CommunityStats is the constituent's self-service dashboard rollup, composed from
// giving, volunteering, events, membership, and skills/certifications. (Flat, and
// prefixed Community* to avoid Huma schema-name collisions with other domains.)
type CommunityStats struct {
	GivingLifetimeCents int64      `json:"giving_lifetime_cents"`
	GivingYtdCents      int64      `json:"giving_ytd_cents"`
	GiftCount           int64      `json:"gift_count"`
	RecurringActive     bool       `json:"recurring_active"`
	RecurringAmountCents int64     `json:"recurring_amount_cents,omitempty"`
	NextChargeAt        *time.Time `json:"next_charge_at,omitempty"`

	VolunteerHours int64 `json:"volunteer_hours"`
	TrailDays      int64 `json:"trail_days"`
	UpcomingShifts int64 `json:"upcoming_shifts"`

	EventsAttended int64 `json:"events_attended"`
	EventsUpcoming int64 `json:"events_upcoming"`

	MembershipStatus   string     `json:"membership_status,omitempty"`
	MembershipTier     string     `json:"membership_tier,omitempty"`
	MembershipRenewsOn *time.Time `json:"membership_renews_on,omitempty"`
	DaysToExpiry       *int       `json:"days_to_expiry,omitempty"`

	Skills         []string        `json:"skills"`
	Certifications []CommunityCert `json:"certifications"`

	Badges          []EarnedBadge `json:"badges"`
	Points          int           `json:"points"`
	Level           string        `json:"level"`
	NextLevelPoints int           `json:"next_level_points"`
}

// CommunityCert is one earned certification with its optional expiry.
type CommunityCert struct {
	Name      string     `json:"name"`
	ExpiresAt *time.Time `json:"expires_at,omitempty"`
}

// Stats computes the dashboard rollup for one contact. Each source is queried
// independently; a contact with no activity yields zeroed counters (never an error).
func (s *Service) Stats(ctx context.Context, contactID string) (CommunityStats, error) {
	var st CommunityStats
	st.Skills = []string{}
	st.Certifications = []CommunityCert{}
	st.Badges = []EarnedBadge{}

	// Self-healing: award any newly-earned criteria badges before reading them, so
	// simply viewing the dashboard keeps gamification current. Best-effort.
	_, _ = s.Evaluate(ctx, contactID)

	// Giving: lifetime + year-to-date + gift count from completed orders.
	if err := s.db.QueryRow(ctx, `
		SELECT COALESCE(SUM(total_cents),0),
		       COALESCE(SUM(total_cents) FILTER (WHERE created_at >= date_trunc('year', now())),0),
		       COUNT(*)
		FROM orders WHERE contact_id=$1 AND status='completed'`, contactID).
		Scan(&st.GivingLifetimeCents, &st.GivingYtdCents, &st.GiftCount); err != nil {
		return st, err
	}

	// Recurring: the soonest active plan (if any).
	var amt int64
	var next *time.Time
	err := s.db.QueryRow(ctx, `
		SELECT amount_cents, next_run_at FROM recurring_plans
		WHERE contact_id=$1 AND status='active'
		ORDER BY next_run_at NULLS LAST LIMIT 1`, contactID).Scan(&amt, &next)
	if err == nil {
		st.RecurringActive = true
		st.RecurringAmountCents = amt
		st.NextChargeAt = next
	} else if !errors.Is(err, pgx.ErrNoRows) {
		return st, err
	}

	// Volunteering: total hours + distinct active days + upcoming signed-up shifts.
	if err := s.db.QueryRow(ctx, `
		SELECT COALESCE(ROUND(SUM(hours)),0), COUNT(DISTINCT date(created_at))
		FROM hours_log WHERE contact_id=$1`, contactID).
		Scan(&st.VolunteerHours, &st.TrailDays); err != nil {
		return st, err
	}
	if err := s.db.QueryRow(ctx, `
		SELECT COUNT(*) FROM volunteer_signups vs JOIN volunteer_shifts sh ON sh.id=vs.shift_id
		WHERE vs.contact_id=$1 AND vs.status='signed_up' AND sh.start_at >= now()`, contactID).
		Scan(&st.UpcomingShifts); err != nil {
		return st, err
	}

	// Events: attended count + upcoming registered/waitlisted.
	if err := s.db.QueryRow(ctx, `
		SELECT COUNT(*) FILTER (WHERE r.status='attended'),
		       COUNT(*) FILTER (WHERE r.status IN ('registered','waitlisted')
		                        AND COALESCE(oc.start_at, ev.start_at) >= now())
		FROM registrations r
		JOIN events ev ON ev.id=r.event_id
		LEFT JOIN event_occurrences oc ON oc.id=r.occurrence_id
		WHERE r.contact_id=$1`, contactID).
		Scan(&st.EventsAttended, &st.EventsUpcoming); err != nil {
		return st, err
	}

	// Membership: the current one (longest-dated), with computed status/expiry.
	var tier, override string
	var endDate *time.Time
	err = s.db.QueryRow(ctx, `
		SELECT COALESCE(NULLIF(mt.tier,''), mt.name), m.end_date, COALESCE(m.status_override,'')
		FROM memberships m JOIN membership_types mt ON mt.id=m.type_id
		WHERE m.contact_id=$1 AND (m.end_date IS NULL OR m.end_date >= current_date)
		ORDER BY m.end_date DESC NULLS FIRST LIMIT 1`, contactID).Scan(&tier, &endDate, &override)
	if err == nil {
		st.MembershipTier = tier
		st.MembershipRenewsOn = endDate
		switch {
		case override != "":
			st.MembershipStatus = override
		case endDate == nil:
			st.MembershipStatus = "lifetime"
		default:
			st.MembershipStatus = "current"
			d := int(time.Until(*endDate).Hours() / 24)
			st.DaysToExpiry = &d
		}
	} else if !errors.Is(err, pgx.ErrNoRows) {
		return st, err
	}

	// Skills.
	srows, err := s.db.Query(ctx, `
		SELECT s.name FROM contact_skills cs JOIN skills s ON s.id=cs.skill_id
		WHERE cs.contact_id=$1 ORDER BY s.name`, contactID)
	if err != nil {
		return st, err
	}
	for srows.Next() {
		var n string
		if err := srows.Scan(&n); err != nil {
			srows.Close()
			return st, err
		}
		st.Skills = append(st.Skills, n)
	}
	srows.Close()
	if err := srows.Err(); err != nil {
		return st, err
	}

	// Certifications.
	crows, err := s.db.Query(ctx, `
		SELECT c.name, cc.expires_at FROM contact_certifications cc
		JOIN certifications c ON c.id=cc.certification_id
		WHERE cc.contact_id=$1 ORDER BY c.name`, contactID)
	if err != nil {
		return st, err
	}
	for crows.Next() {
		var cert CommunityCert
		if err := crows.Scan(&cert.Name, &cert.ExpiresAt); err != nil {
			crows.Close()
			return st, err
		}
		st.Certifications = append(st.Certifications, cert)
	}
	crows.Close()
	if err := crows.Err(); err != nil {
		return st, err
	}

	// Badges + points + level.
	badges, err := s.EarnedBadges(ctx, contactID)
	if err != nil {
		return st, err
	}
	st.Badges = badges
	for _, b := range badges {
		st.Points += b.Points
	}
	st.Level, st.NextLevelPoints = Level(st.Points)
	return st, nil
}

// appendRows runs sql (returning entitlement, label) and appends each as an Audience.
func (s *Service) appendRows(ctx context.Context, out *[]Audience, kind, sql string) error {
	rows, err := s.db.Query(ctx, sql)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var ent, label string
		if err := rows.Scan(&ent, &label); err != nil {
			return err
		}
		if label == "" {
			label = ent
		}
		*out = append(*out, Audience{Entitlement: ent, Label: label, Kind: kind})
	}
	return rows.Err()
}
