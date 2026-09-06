// Package geo provides geographic/chapter rollups — per-chapter membership,
// giving, and volunteer engagement — for the chapter analytics dashboard.
package geo

import (
	"context"
	"errors"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

// ErrNotFound is returned when a chapter does not exist.
var ErrNotFound = errors.New("geo: chapter not found")

// Service coordinates chapter analytics.
type Service struct{ db *pgxpool.Pool }

// New builds the service.
func New(db *pgxpool.Pool) *Service { return &Service{db: db} }

// ChapterStat is one chapter's rollup. Giving/volunteering are attributed via the
// contact's primary chapter so they aggregate meaningfully even when an individual
// gift isn't chapter-tagged.
type ChapterStat struct {
	ChapterID        string  `json:"chapter_id"`
	Slug             string  `json:"slug"`
	Name             string  `json:"name"`
	Region           string  `json:"region"`
	Contacts         int64   `json:"contacts"`
	Members          int64   `json:"members"`
	Donors           int64   `json:"donors"`
	RevenueCents     int64   `json:"revenue_cents"`
	VolunteerHours   float64 `json:"volunteer_hours"`
	Gifts            int64   `json:"gifts"`             // completed gift count (for avg gift size)
	Registrations    int64   `json:"registrations"`    // event registrations for this chapter's events
	Events           int64   `json:"events"`           // events hosted by the chapter
	Classes          int64   `json:"classes"`          // classes/camps/education events
	TotalMemberships int64   `json:"total_memberships"` // all-time membership rows (for retention)
	ActiveVolunteers int64   `json:"active_volunteers"` // distinct contacts with logged hours
	Sustainers       int64   `json:"sustainers"`        // distinct contacts with an active recurring plan
	NewMembers       int64   `json:"new_members"`       // memberships joined in the last 12 months
}

// Chapters returns per-chapter rollups for all active chapters, with enough raw
// counts for the comparison dashboard to compute per-capita KPIs and rates.
func (s *Service) Chapters(ctx context.Context) ([]ChapterStat, error) {
	rows, err := s.db.Query(ctx, `
		SELECT ch.id::text, ch.slug, ch.name, COALESCE(ch.region,''),
			(SELECT count(*) FROM contacts c WHERE c.primary_chapter_id=ch.id AND c.deleted_at IS NULL),
			(SELECT count(*) FROM memberships m JOIN contacts c ON c.id=m.contact_id
				WHERE c.primary_chapter_id=ch.id
				  AND (m.end_date IS NULL OR m.end_date >= current_date)
				  AND COALESCE(m.status_override,'') NOT IN ('cancelled','expired','lapsed')),
			(SELECT count(DISTINCT o.contact_id) FROM orders o JOIN contacts c ON c.id=o.contact_id
				WHERE c.primary_chapter_id=ch.id AND o.status='completed'),
			(SELECT COALESCE(sum(o.total_cents),0) FROM orders o JOIN contacts c ON c.id=o.contact_id
				WHERE c.primary_chapter_id=ch.id AND o.status='completed'),
			(SELECT COALESCE(sum(h.hours),0) FROM hours_log h JOIN contacts c ON c.id=h.contact_id
				WHERE c.primary_chapter_id=ch.id),
			(SELECT count(*) FROM orders o JOIN contacts c ON c.id=o.contact_id
				WHERE c.primary_chapter_id=ch.id AND o.status='completed'),
			(SELECT count(*) FROM registrations r JOIN events e ON e.id=r.event_id WHERE e.chapter_id=ch.id),
			(SELECT count(*) FROM events e WHERE e.chapter_id=ch.id),
			(SELECT count(*) FROM events e WHERE e.chapter_id=ch.id AND e.event_type IN ('class','camp','education')),
			(SELECT count(*) FROM memberships m JOIN contacts c ON c.id=m.contact_id WHERE c.primary_chapter_id=ch.id),
			(SELECT count(DISTINCT h.contact_id) FROM hours_log h JOIN contacts c ON c.id=h.contact_id WHERE c.primary_chapter_id=ch.id),
			(SELECT count(DISTINCT rp.contact_id) FROM recurring_plans rp JOIN contacts c ON c.id=rp.contact_id
				WHERE c.primary_chapter_id=ch.id AND rp.status='active'),
			(SELECT count(*) FROM memberships m JOIN contacts c ON c.id=m.contact_id
				WHERE c.primary_chapter_id=ch.id AND m.join_date >= current_date - 365)
		FROM chapters ch
		WHERE ch.is_active
		ORDER BY ch.name`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []ChapterStat{}
	for rows.Next() {
		var c ChapterStat
		if err := rows.Scan(&c.ChapterID, &c.Slug, &c.Name, &c.Region, &c.Contacts, &c.Members,
			&c.Donors, &c.RevenueCents, &c.VolunteerHours, &c.Gifts, &c.Registrations, &c.Events,
			&c.Classes, &c.TotalMemberships, &c.ActiveVolunteers, &c.Sustainers, &c.NewMembers); err != nil {
			return nil, err
		}
		out = append(out, c)
	}
	return out, rows.Err()
}

// NamedRef is an id + display label.
type NamedRef struct {
	ID    string `json:"id"`
	Name  string `json:"name"`
	Extra string `json:"extra,omitempty"`
}

// ChapterGift is a recent gift within a chapter.
type ChapterGift struct {
	OrderID     string    `json:"order_id"`
	ContactID   string    `json:"contact_id"`
	ContactName string    `json:"contact_name"`
	AmountCents int64     `json:"amount_cents"`
	CreatedAt   time.Time `json:"created_at"`
}

// ChapterEvent is an upcoming event hosted by a chapter.
type ChapterEvent struct {
	ID      string     `json:"id"`
	Title   string     `json:"title"`
	StartAt *time.Time `json:"start_at,omitempty"`
}

// ChapterDetail is a single chapter's rollup plus recent activity lists.
type ChapterDetail struct {
	Stat           ChapterStat    `json:"stat"`
	RecentGifts    []ChapterGift  `json:"recent_gifts"`
	UpcomingEvents []ChapterEvent `json:"upcoming_events"`
	TopVolunteers  []NamedRef     `json:"top_volunteers"`
	NewMemberList  []NamedRef     `json:"new_member_list"`
}

// Detail returns one chapter's rollup with recent gifts, upcoming events, top
// volunteers, and recent new members.
func (s *Service) Detail(ctx context.Context, chapterID string) (*ChapterDetail, error) {
	all, err := s.Chapters(ctx)
	if err != nil {
		return nil, err
	}
	var stat *ChapterStat
	for i := range all {
		if all[i].ChapterID == chapterID || all[i].Slug == chapterID {
			stat = &all[i]
			break
		}
	}
	if stat == nil {
		return nil, ErrNotFound
	}
	d := &ChapterDetail{Stat: *stat, RecentGifts: []ChapterGift{}, UpcomingEvents: []ChapterEvent{}, TopVolunteers: []NamedRef{}, NewMemberList: []NamedRef{}}
	cid := stat.ChapterID

	if rows, err := s.db.Query(ctx, `SELECT o.id::text, c.id::text, c.display_name, o.total_cents, o.created_at
		FROM orders o JOIN contacts c ON c.id=o.contact_id
		WHERE c.primary_chapter_id=$1 AND o.status='completed'
		ORDER BY o.created_at DESC LIMIT 8`, cid); err == nil {
		for rows.Next() {
			var g ChapterGift
			if err := rows.Scan(&g.OrderID, &g.ContactID, &g.ContactName, &g.AmountCents, &g.CreatedAt); err == nil {
				d.RecentGifts = append(d.RecentGifts, g)
			}
		}
		rows.Close()
	}

	if rows, err := s.db.Query(ctx, `SELECT id::text, title, start_at FROM events
		WHERE chapter_id=$1 AND (start_at IS NULL OR start_at >= now()) ORDER BY start_at NULLS LAST LIMIT 8`, cid); err == nil {
		for rows.Next() {
			var e ChapterEvent
			if err := rows.Scan(&e.ID, &e.Title, &e.StartAt); err == nil {
				d.UpcomingEvents = append(d.UpcomingEvents, e)
			}
		}
		rows.Close()
	}

	if rows, err := s.db.Query(ctx, `SELECT c.id::text, c.display_name, round(sum(h.hours))::text
		FROM hours_log h JOIN contacts c ON c.id=h.contact_id
		WHERE c.primary_chapter_id=$1 GROUP BY c.id, c.display_name ORDER BY sum(h.hours) DESC LIMIT 8`, cid); err == nil {
		for rows.Next() {
			var v NamedRef
			if err := rows.Scan(&v.ID, &v.Name, &v.Extra); err == nil {
				d.TopVolunteers = append(d.TopVolunteers, v)
			}
		}
		rows.Close()
	}

	if rows, err := s.db.Query(ctx, `SELECT c.id::text, c.display_name, to_char(m.join_date,'YYYY-MM-DD')
		FROM memberships m JOIN contacts c ON c.id=m.contact_id
		WHERE c.primary_chapter_id=$1 ORDER BY m.join_date DESC LIMIT 8`, cid); err == nil {
		for rows.Next() {
			var v NamedRef
			if err := rows.Scan(&v.ID, &v.Name, &v.Extra); err == nil {
				d.NewMemberList = append(d.NewMemberList, v)
			}
		}
		rows.Close()
	}
	return d, nil
}
