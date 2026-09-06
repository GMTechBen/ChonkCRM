package community

import (
	"context"
	"encoding/json"
	"time"

	"github.com/jackc/pgx/v5"
)

// BadgeDef is a badge definition (the catalog entry).
type BadgeDef struct {
	ID            string          `json:"id"`
	Slug          string          `json:"slug"`
	Name          string          `json:"name"`
	Description   string          `json:"description,omitempty"`
	Icon          string          `json:"icon"`
	Category      string          `json:"category"`
	Criteria      json.RawMessage `json:"criteria"`
	Tier          string          `json:"tier"`
	Points        int             `json:"points"`
	PublicDefault bool            `json:"public_default"`
	IsActive      bool            `json:"is_active"`
	Sort          int             `json:"sort"`
}

// EarnedBadge is a badge a contact has been awarded, joined with its definition.
type EarnedBadge struct {
	Slug        string    `json:"slug"`
	Name        string    `json:"name"`
	Description string    `json:"description,omitempty"`
	Icon        string    `json:"icon"`
	Category    string    `json:"category"`
	Tier        string    `json:"tier"`
	Points      int       `json:"points"`
	AwardedAt   time.Time `json:"awarded_at"`
	Auto        bool      `json:"auto"`
}

const badgeDefCols = `id::text, slug, name, description, icon, category, criteria, tier, points, public_default, is_active, sort`

func scanBadgeDef(row pgx.Row) (BadgeDef, error) {
	var b BadgeDef
	err := row.Scan(&b.ID, &b.Slug, &b.Name, &b.Description, &b.Icon, &b.Category, &b.Criteria,
		&b.Tier, &b.Points, &b.PublicDefault, &b.IsActive, &b.Sort)
	return b, err
}

// ListBadgeDefs returns the badge catalog (active + inactive), ordered for display.
func (s *Service) ListBadgeDefs(ctx context.Context) ([]BadgeDef, error) {
	rows, err := s.db.Query(ctx, `SELECT `+badgeDefCols+` FROM badges ORDER BY sort, name`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []BadgeDef{}
	for rows.Next() {
		b, err := scanBadgeDef(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, b)
	}
	return out, rows.Err()
}

// UpsertBadgeDef creates or updates a badge definition by slug.
func (s *Service) UpsertBadgeDef(ctx context.Context, b BadgeDef) (BadgeDef, error) {
	if len(b.Criteria) == 0 {
		b.Criteria = json.RawMessage(`{"type":"manual"}`)
	}
	if b.Icon == "" {
		b.Icon = "award"
	}
	if b.Tier == "" {
		b.Tier = "bronze"
	}
	if b.Category == "" {
		b.Category = "milestone"
	}
	return scanBadgeDef(s.db.QueryRow(ctx, `
		INSERT INTO badges (slug, name, description, icon, category, criteria, tier, points, public_default, is_active, sort)
		VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
		ON CONFLICT (slug) DO UPDATE SET name=EXCLUDED.name, description=EXCLUDED.description,
			icon=EXCLUDED.icon, category=EXCLUDED.category, criteria=EXCLUDED.criteria, tier=EXCLUDED.tier,
			points=EXCLUDED.points, public_default=EXCLUDED.public_default, is_active=EXCLUDED.is_active, sort=EXCLUDED.sort
		RETURNING `+badgeDefCols,
		b.Slug, b.Name, b.Description, b.Icon, b.Category, b.Criteria, b.Tier, b.Points, b.PublicDefault, b.IsActive, b.Sort))
}

// DeleteBadgeDef removes a badge definition (and its awards, via cascade).
func (s *Service) DeleteBadgeDef(ctx context.Context, id string) error {
	_, err := s.db.Exec(ctx, `DELETE FROM badges WHERE id=$1`, id)
	return err
}

// EarnedBadges returns a contact's awarded badges, newest first.
func (s *Service) EarnedBadges(ctx context.Context, contactID string) ([]EarnedBadge, error) {
	rows, err := s.db.Query(ctx, `
		SELECT b.slug, b.name, b.description, b.icon, b.category, b.tier, b.points, cb.awarded_at, cb.awarded_by IS NULL
		FROM contact_badges cb JOIN badges b ON b.id=cb.badge_id
		WHERE cb.contact_id=$1 ORDER BY cb.awarded_at DESC`, contactID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []EarnedBadge{}
	for rows.Next() {
		var e EarnedBadge
		if err := rows.Scan(&e.Slug, &e.Name, &e.Description, &e.Icon, &e.Category, &e.Tier, &e.Points, &e.AwardedAt, &e.Auto); err != nil {
			return nil, err
		}
		out = append(out, e)
	}
	return out, rows.Err()
}

// AwardManual grants a badge to a contact by badge id (staff action). Idempotent.
func (s *Service) AwardManual(ctx context.Context, contactID, badgeID, awardedBy string) error {
	var by any
	if awardedBy != "" {
		by = awardedBy
	}
	_, err := s.db.Exec(ctx, `
		INSERT INTO contact_badges (contact_id, badge_id, awarded_by, source)
		VALUES ($1,$2,$3,'manual') ON CONFLICT (contact_id, badge_id) DO NOTHING`, contactID, badgeID, by)
	return err
}

// RevokeBadge removes a badge award from a contact.
func (s *Service) RevokeBadge(ctx context.Context, contactID, badgeID string) error {
	_, err := s.db.Exec(ctx, `DELETE FROM contact_badges WHERE contact_id=$1 AND badge_id=$2`, contactID, badgeID)
	return err
}

// badgeCriteria is the parsed form of a badge's criteria JSON.
type badgeCriteria struct {
	Type  string `json:"type"`
	Value int64  `json:"value"`
}

// Evaluate auto-awards every criteria-based badge the contact now qualifies for
// (idempotent). Returns the number of newly-awarded badges. "manual" badges are
// never touched. This is safe to call often (e.g. on dashboard load).
func (s *Service) Evaluate(ctx context.Context, contactID string) (int, error) {
	// Aggregate the facts the criteria engine needs, in one round-trip.
	var hours, giftCount, givingCents, activeMember int64
	if err := s.db.QueryRow(ctx, `
		SELECT
		  COALESCE((SELECT ROUND(SUM(hours)) FROM hours_log WHERE contact_id=$1),0),
		  COALESCE((SELECT COUNT(*) FROM orders WHERE contact_id=$1 AND status='completed'),0),
		  COALESCE((SELECT SUM(total_cents) FROM orders WHERE contact_id=$1 AND status='completed'),0),
		  (SELECT COUNT(*) FROM memberships WHERE contact_id=$1 AND (end_date IS NULL OR end_date >= current_date))
		`, contactID).Scan(&hours, &giftCount, &givingCents, &activeMember); err != nil {
		return 0, err
	}
	var events int64
	if err := s.db.QueryRow(ctx, `
		SELECT COUNT(*) FROM registrations WHERE contact_id=$1 AND status='attended'`, contactID).Scan(&events); err != nil {
		return 0, err
	}

	defs, err := s.ListBadgeDefs(ctx)
	if err != nil {
		return 0, err
	}

	awarded := 0
	for _, d := range defs {
		if !d.IsActive {
			continue
		}
		var c badgeCriteria
		if err := json.Unmarshal(d.Criteria, &c); err != nil {
			continue // skip malformed criteria
		}
		qualifies := false
		switch c.Type {
		case "hours_gte":
			qualifies = hours >= c.Value
		case "events_gte":
			qualifies = events >= c.Value
		case "gifts_gte":
			qualifies = giftCount >= c.Value
		case "giving_cents_gte":
			qualifies = givingCents >= c.Value
		case "member":
			qualifies = activeMember > 0
		default: // manual or unknown → never auto-award
			continue
		}
		if !qualifies {
			continue
		}
		ct, err := s.db.Exec(ctx, `
			INSERT INTO contact_badges (contact_id, badge_id, source)
			VALUES ($1,$2,'auto') ON CONFLICT (contact_id, badge_id) DO NOTHING`, contactID, d.ID)
		if err != nil {
			return awarded, err
		}
		awarded += int(ct.RowsAffected())
	}
	return awarded, nil
}

// RecomputeAll re-evaluates criteria badges for every contact that has any giving,
// volunteering, event, or membership activity. Returns total newly-awarded.
func (s *Service) RecomputeAll(ctx context.Context) (int, error) {
	rows, err := s.db.Query(ctx, `
		SELECT DISTINCT contact_id::text FROM (
			SELECT contact_id FROM orders WHERE status='completed'
			UNION SELECT contact_id FROM hours_log
			UNION SELECT contact_id FROM registrations WHERE status='attended'
			UNION SELECT contact_id FROM memberships
		) a`)
	if err != nil {
		return 0, err
	}
	var ids []string
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			rows.Close()
			return 0, err
		}
		ids = append(ids, id)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return 0, err
	}
	total := 0
	for _, id := range ids {
		n, err := s.Evaluate(ctx, id)
		if err != nil {
			return total, err
		}
		total += n
	}
	return total, nil
}

// Level maps total badge points to a community level name + the points needed for
// the next level (0 if max). These are the gamified tiers shown on the dashboard.
func Level(points int) (name string, next int) {
	tiers := []struct {
		min  int
		name string
	}{
		{0, "Trailhead"}, {50, "Trailblazer"}, {150, "Trail Steward"}, {300, "Trail Guardian"}, {600, "Trail Legend"},
	}
	name = tiers[0].name
	for i, t := range tiers {
		if points >= t.min {
			name = t.name
			if i+1 < len(tiers) {
				next = tiers[i+1].min
			} else {
				next = 0
			}
		}
	}
	return name, next
}
