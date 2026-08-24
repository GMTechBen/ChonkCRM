// Package volunteer implements volunteer management: skills, certification
// badges, roles, opportunities/shifts/signups, direct event role assignment, and
// an hours ledger fed by attendance/check-in.
package volunteer

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"gitlab.com/gmtech1/opencrm/internal/domain/crmcore"
)

// ErrNotFound is returned when an entity is missing.
var ErrNotFound = errors.New("volunteer: not found")

// ValidationError signals bad input (HTTP 422).
type ValidationError struct{ Msg string }

func (e *ValidationError) Error() string { return e.Msg }

// Service coordinates volunteer management.
type Service struct {
	db   *pgxpool.Pool
	core *crmcore.Service
}

// New builds the service.
func New(db *pgxpool.Pool, core *crmcore.Service) *Service { return &Service{db: db, core: core} }

// Named is a simple id+name row (skills, certs, roles).
type Named struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}

// ContactCert is an issued certification with computed status.
type ContactCert struct {
	ID        string     `json:"id"`
	Name      string     `json:"name"`
	IssuedAt  time.Time  `json:"issued_at"`
	ExpiresAt *time.Time `json:"expires_at,omitempty"`
	Status    string     `json:"status"` // active | expired
}

// VolunteerSummary is a contact's volunteer snapshot.
type VolunteerSummary struct {
	Skills     []Named       `json:"skills"`
	Certs      []ContactCert `json:"certs"`
	HoursTotal float64       `json:"hours_total"`
}

// ---------- Skills ----------

func (s *Service) CreateSkill(ctx context.Context, name, category string) (*Named, error) {
	n := &Named{Name: name}
	err := s.db.QueryRow(ctx, `INSERT INTO skills (name, category) VALUES ($1, NULLIF($2,''))
		ON CONFLICT (name) DO UPDATE SET category=EXCLUDED.category RETURNING id::text`, name, category).Scan(&n.ID)
	return n, err
}

func (s *Service) ListSkills(ctx context.Context) ([]Named, error) {
	return s.listNamed(ctx, `SELECT id::text, name FROM skills ORDER BY name`)
}

func (s *Service) AttachSkill(ctx context.Context, contactID, skillID string) error {
	_, err := s.db.Exec(ctx, `INSERT INTO contact_skills (contact_id, skill_id) VALUES ($1,$2)
		ON CONFLICT DO NOTHING`, contactID, skillID)
	return err
}

func (s *Service) RemoveSkill(ctx context.Context, contactID, skillID string) error {
	_, err := s.db.Exec(ctx, `DELETE FROM contact_skills WHERE contact_id=$1 AND skill_id=$2`, contactID, skillID)
	return err
}

// ---------- Certifications ----------

func (s *Service) CreateCertification(ctx context.Context, name, description string, validMonths int) (*Named, error) {
	n := &Named{Name: name}
	err := s.db.QueryRow(ctx, `INSERT INTO certifications (name, description, valid_months)
		VALUES ($1,NULLIF($2,''),$3)
		ON CONFLICT (name) DO UPDATE SET description=EXCLUDED.description, valid_months=EXCLUDED.valid_months
		RETURNING id::text`, name, description, validMonths).Scan(&n.ID)
	return n, err
}

func (s *Service) ListCertifications(ctx context.Context) ([]Named, error) {
	return s.listNamed(ctx, `SELECT id::text, name FROM certifications ORDER BY name`)
}

// IssueCert grants a certification to a contact, computing expiry from the
// certification's valid_months. source lets callers record training provenance.
func (s *Service) IssueCert(ctx context.Context, contactID, certID, source, verifiedBy string) error {
	var validMonths int
	var name string
	if err := s.db.QueryRow(ctx, `SELECT valid_months, name FROM certifications WHERE id=$1`, certID).
		Scan(&validMonths, &name); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrNotFound
		}
		return err
	}
	var expires any
	if validMonths > 0 {
		expires = time.Now().AddDate(0, validMonths, 0)
	}
	if _, err := s.db.Exec(ctx, `INSERT INTO contact_certifications
		(contact_id, certification_id, expires_at, source, verified_by)
		VALUES ($1,$2,$3,NULLIF($4,''),NULLIF($5,'')::uuid)`,
		contactID, certID, expires, source, verifiedBy); err != nil {
		return err
	}
	subj := fmt.Sprintf("Certification issued: %s", name)
	_, _ = s.core.CreateActivity(ctx, crmcore.Activity{ContactID: contactID, Type: "certification", Subject: &subj})
	return nil
}

func (s *Service) contactCerts(ctx context.Context, contactID string) ([]ContactCert, error) {
	rows, err := s.db.Query(ctx, `SELECT cc.id::text, c.name, cc.issued_at, cc.expires_at
		FROM contact_certifications cc JOIN certifications c ON c.id=cc.certification_id
		WHERE cc.contact_id=$1 ORDER BY cc.issued_at DESC`, contactID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []ContactCert{}
	today := time.Now().Truncate(24 * time.Hour)
	for rows.Next() {
		var c ContactCert
		if err := rows.Scan(&c.ID, &c.Name, &c.IssuedAt, &c.ExpiresAt); err != nil {
			return nil, err
		}
		c.Status = "active"
		if c.ExpiresAt != nil && today.After(*c.ExpiresAt) {
			c.Status = "expired"
		}
		out = append(out, c)
	}
	return out, rows.Err()
}

// ---------- Roles ----------

func (s *Service) CreateRole(ctx context.Context, name, description string) (*Named, error) {
	n := &Named{Name: name}
	err := s.db.QueryRow(ctx, `INSERT INTO volunteer_roles (name, description) VALUES ($1,NULLIF($2,''))
		ON CONFLICT (name) DO UPDATE SET description=EXCLUDED.description RETURNING id::text`, name, description).Scan(&n.ID)
	return n, err
}

func (s *Service) ListRoles(ctx context.Context) ([]Named, error) {
	return s.listNamed(ctx, `SELECT id::text, name FROM volunteer_roles ORDER BY name`)
}

// AssignToEvent puts a volunteer in a role at an event (one-screen add-volunteer).
func (s *Service) AssignToEvent(ctx context.Context, contactID, eventID, roleID string) (string, error) {
	var id string
	err := s.db.QueryRow(ctx, `INSERT INTO volunteer_assignments (contact_id, event_id, role_id)
		VALUES ($1,$2,NULLIF($3,'')::uuid) RETURNING id::text`, contactID, eventID, roleID).Scan(&id)
	return id, err
}

// CheckInAssignment marks an assignment attended and logs hours.
func (s *Service) CheckInAssignment(ctx context.Context, assignmentID string, hours float64) error {
	var contactID, eventID string
	err := s.db.QueryRow(ctx, `UPDATE volunteer_assignments SET status='attended', checked_in_at=now()
		WHERE id=$1 RETURNING contact_id::text, coalesce(event_id::text,'')`, assignmentID).Scan(&contactID, &eventID)
	if errors.Is(err, pgx.ErrNoRows) {
		return ErrNotFound
	}
	if err != nil {
		return err
	}
	if hours > 0 {
		return s.LogHours(ctx, contactID, hours, "event", eventID, "", "")
	}
	return nil
}

// ---------- Opportunities / shifts / signups ----------

// Opportunity is a volunteer opportunity.
type Opportunity struct {
	ID          string  `json:"id"`
	Title       string  `json:"title"`
	Type        string  `json:"type"`
	ChapterID   *string `json:"chapter_id,omitempty"`
	Location    *string `json:"location,omitempty"`
	NeededCount int     `json:"needed_count"`
	IsActive    bool    `json:"is_active"`
}

func (s *Service) CreateOpportunity(ctx context.Context, title, typ string, chapterID, location *string, needed int) (*Opportunity, error) {
	if title == "" {
		return nil, &ValidationError{Msg: "title is required"}
	}
	if typ == "" {
		typ = "trail_day"
	}
	o := &Opportunity{Title: title, Type: typ, ChapterID: chapterID, Location: location, NeededCount: needed, IsActive: true}
	err := s.db.QueryRow(ctx, `INSERT INTO volunteer_opportunities (title, type, chapter_id, location, needed_count)
		VALUES ($1,$2,NULLIF($3,'')::uuid,$4,$5) RETURNING id::text`,
		title, typ, deref(chapterID), location, needed).Scan(&o.ID)
	return o, err
}

func (s *Service) ListOpportunities(ctx context.Context) ([]Opportunity, error) {
	rows, err := s.db.Query(ctx, `SELECT id::text, title, type, chapter_id::text, location, needed_count, is_active
		FROM volunteer_opportunities WHERE is_active ORDER BY starts_on DESC NULLS LAST, created_at DESC`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Opportunity{}
	for rows.Next() {
		var o Opportunity
		if err := rows.Scan(&o.ID, &o.Title, &o.Type, &o.ChapterID, &o.Location, &o.NeededCount, &o.IsActive); err != nil {
			return nil, err
		}
		out = append(out, o)
	}
	return out, rows.Err()
}

func (s *Service) AddShift(ctx context.Context, opportunityID string, startAt time.Time, endAt *time.Time, capacity int, roleID string) (string, error) {
	var id string
	err := s.db.QueryRow(ctx, `INSERT INTO volunteer_shifts (opportunity_id, start_at, end_at, capacity, role_id)
		VALUES ($1,$2,$3,$4,NULLIF($5,'')::uuid) RETURNING id::text`,
		opportunityID, startAt, endAt, capacity, roleID).Scan(&id)
	return id, err
}

// Signup registers a contact for a shift (self-signup).
func (s *Service) Signup(ctx context.Context, shiftID, contactID string) (string, error) {
	var id string
	err := s.db.QueryRow(ctx, `INSERT INTO volunteer_signups (shift_id, contact_id) VALUES ($1,$2)
		ON CONFLICT (shift_id, contact_id) DO UPDATE SET status='signed_up' RETURNING id::text`,
		shiftID, contactID).Scan(&id)
	return id, err
}

// Signup roster row.
type SignupRow struct {
	ID          string     `json:"id"`
	ContactID   string     `json:"contact_id"`
	ContactName string     `json:"contact_name"`
	Status      string     `json:"status"`
	CheckedInAt *time.Time `json:"checked_in_at,omitempty"`
}

func (s *Service) ShiftSignups(ctx context.Context, shiftID string) ([]SignupRow, error) {
	rows, err := s.db.Query(ctx, `SELECT su.id::text, su.contact_id::text, c.display_name, su.status, su.checked_in_at
		FROM volunteer_signups su JOIN contacts c ON c.id=su.contact_id
		WHERE su.shift_id=$1 ORDER BY su.created_at`, shiftID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []SignupRow{}
	for rows.Next() {
		var r SignupRow
		if err := rows.Scan(&r.ID, &r.ContactID, &r.ContactName, &r.Status, &r.CheckedInAt); err != nil {
			return nil, err
		}
		out = append(out, r)
	}
	return out, rows.Err()
}

// CheckInSignup marks a signup attended and logs hours.
func (s *Service) CheckInSignup(ctx context.Context, signupID string, hours float64) error {
	var contactID, shiftID, oppType string
	err := s.db.QueryRow(ctx, `UPDATE volunteer_signups SET status='attended', checked_in_at=now()
		WHERE id=$1 RETURNING contact_id::text, shift_id::text`, signupID).Scan(&contactID, &shiftID)
	if errors.Is(err, pgx.ErrNoRows) {
		return ErrNotFound
	}
	if err != nil {
		return err
	}
	_ = s.db.QueryRow(ctx, `SELECT o.type FROM volunteer_shifts sh
		JOIN volunteer_opportunities o ON o.id=sh.opportunity_id WHERE sh.id=$1`, shiftID).Scan(&oppType)
	src := "shift"
	if oppType == "trail_day" || oppType == "training" || oppType == "education" {
		src = map[string]string{"trail_day": "trail_day", "training": "training", "education": "training"}[oppType]
	}
	if hours > 0 {
		return s.LogHours(ctx, contactID, hours, src, shiftID, "", "")
	}
	return nil
}

// ---------- Hours ----------

// LogHours appends to the hours ledger.
func (s *Service) LogHours(ctx context.Context, contactID string, hours float64, source, sourceID, verifiedBy, note string) error {
	if hours <= 0 {
		return &ValidationError{Msg: "hours must be positive"}
	}
	_, err := s.db.Exec(ctx, `INSERT INTO hours_log (contact_id, hours, source, source_id, verified_by, note)
		VALUES ($1,$2,$3,NULLIF($4,'')::uuid,NULLIF($5,'')::uuid,NULLIF($6,''))`,
		contactID, hours, source, sourceID, verifiedBy, note)
	if err != nil {
		return err
	}
	subj := fmt.Sprintf("Logged %.1f volunteer hours", hours)
	_, _ = s.core.CreateActivity(ctx, crmcore.Activity{ContactID: contactID, Type: "volunteer_hours", Subject: &subj})
	return nil
}

func (s *Service) HoursTotal(ctx context.Context, contactID string) (float64, error) {
	var total float64
	err := s.db.QueryRow(ctx, `SELECT COALESCE(sum(hours),0) FROM hours_log WHERE contact_id=$1`, contactID).Scan(&total)
	return total, err
}

// Summary returns a contact's skills, certs, and hours total.
func (s *Service) Summary(ctx context.Context, contactID string) (*VolunteerSummary, error) {
	sk, err := s.listNamed(ctx, `SELECT s.id::text, s.name FROM contact_skills cs
		JOIN skills s ON s.id=cs.skill_id WHERE cs.contact_id=$1 ORDER BY s.name`, contactID)
	if err != nil {
		return nil, err
	}
	certs, err := s.contactCerts(ctx, contactID)
	if err != nil {
		return nil, err
	}
	total, err := s.HoursTotal(ctx, contactID)
	if err != nil {
		return nil, err
	}
	return &VolunteerSummary{Skills: sk, Certs: certs, HoursTotal: total}, nil
}

// MonthHours is total logged hours in a month (YYYY-MM).
type MonthHours struct {
	Month string  `json:"month"`
	Hours float64 `json:"hours"`
}

// SkillCount is how many contacts hold a skill.
type SkillCount struct {
	Name  string `json:"name"`
	Count int64  `json:"count"`
}

// TopVolunteer is a contact ranked by logged hours.
type TopVolunteer struct {
	ContactID string  `json:"contact_id"`
	Name      string  `json:"name"`
	Hours     float64 `json:"hours"`
}

// Stats is the volunteer-program rollup for the module dashboard.
type Stats struct {
	TotalHours       float64        `json:"total_hours"`
	ActiveVolunteers int64          `json:"active_volunteers"`
	HoursByMonth     []MonthHours   `json:"hours_by_month"`
	TopSkills        []SkillCount   `json:"top_skills"`
	TopVolunteers    []TopVolunteer `json:"top_volunteers"`
}

// Stats computes program-wide volunteer metrics.
func (s *Service) Stats(ctx context.Context) (*Stats, error) {
	st := &Stats{HoursByMonth: []MonthHours{}, TopSkills: []SkillCount{}, TopVolunteers: []TopVolunteer{}}
	_ = s.db.QueryRow(ctx,
		`SELECT COALESCE(sum(hours),0), count(distinct contact_id) FROM hours_log`).Scan(&st.TotalHours, &st.ActiveVolunteers)
	rows, err := s.db.Query(ctx, `
		SELECT to_char(m, 'YYYY-MM'), COALESCE(sum(h.hours),0)
		FROM generate_series(date_trunc('month', now()) - interval '11 months', date_trunc('month', now()), interval '1 month') m
		LEFT JOIN hours_log h ON date_trunc('month', h.activity_date) = m
		GROUP BY m ORDER BY m`)
	if err == nil {
		for rows.Next() {
			var mh MonthHours
			if rows.Scan(&mh.Month, &mh.Hours) == nil {
				st.HoursByMonth = append(st.HoursByMonth, mh)
			}
		}
		rows.Close()
	}
	srows, err := s.db.Query(ctx, `
		SELECT sk.name, count(*) FROM contact_skills cs JOIN skills sk ON sk.id=cs.skill_id
		GROUP BY sk.name ORDER BY count(*) DESC LIMIT 8`)
	if err == nil {
		for srows.Next() {
			var sc SkillCount
			if srows.Scan(&sc.Name, &sc.Count) == nil {
				st.TopSkills = append(st.TopSkills, sc)
			}
		}
		srows.Close()
	}

	vrows, err := s.db.Query(ctx, `
		SELECT h.contact_id::text, c.display_name, COALESCE(sum(h.hours),0)
		FROM hours_log h JOIN contacts c ON c.id=h.contact_id
		GROUP BY h.contact_id, c.display_name ORDER BY 3 DESC LIMIT 8`)
	if err == nil {
		for vrows.Next() {
			var tv TopVolunteer
			if vrows.Scan(&tv.ContactID, &tv.Name, &tv.Hours) == nil {
				st.TopVolunteers = append(st.TopVolunteers, tv)
			}
		}
		vrows.Close()
	}
	return st, nil
}

// UpsertProfile sets waiver/emergency info.
func (s *Service) UpsertProfile(ctx context.Context, contactID string, waiverSigned bool, interests string) error {
	var waiver any
	if waiverSigned {
		waiver = time.Now()
	}
	_, err := s.db.Exec(ctx, `INSERT INTO volunteer_profiles (contact_id, interests, waiver_signed_at)
		VALUES ($1,NULLIF($2,''),$3)
		ON CONFLICT (contact_id) DO UPDATE SET interests=EXCLUDED.interests,
		  waiver_signed_at=COALESCE(EXCLUDED.waiver_signed_at, volunteer_profiles.waiver_signed_at), updated_at=now()`,
		contactID, interests, waiver)
	return err
}

// --- helpers ---

func (s *Service) listNamed(ctx context.Context, q string, args ...any) ([]Named, error) {
	rows, err := s.db.Query(ctx, q, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Named{}
	for rows.Next() {
		var n Named
		if err := rows.Scan(&n.ID, &n.Name); err != nil {
			return nil, err
		}
		out = append(out, n)
	}
	return out, rows.Err()
}

func deref(s *string) string {
	if s == nil {
		return ""
	}
	return *s
}
