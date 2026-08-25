// Package geo provides geographic/chapter rollups — per-chapter membership,
// giving, and volunteer engagement — for the chapter analytics dashboard.
package geo

import (
	"context"

	"github.com/jackc/pgx/v5/pgxpool"
)

// Service coordinates chapter analytics.
type Service struct{ db *pgxpool.Pool }

// New builds the service.
func New(db *pgxpool.Pool) *Service { return &Service{db: db} }

// ChapterStat is one chapter's rollup. Giving/volunteering are attributed via the
// contact's primary chapter so they aggregate meaningfully even when an individual
// gift isn't chapter-tagged.
type ChapterStat struct {
	ChapterID      string  `json:"chapter_id"`
	Name           string  `json:"name"`
	Region         string  `json:"region"`
	Contacts       int64   `json:"contacts"`
	Members        int64   `json:"members"`
	Donors         int64   `json:"donors"`
	RevenueCents   int64   `json:"revenue_cents"`
	VolunteerHours float64 `json:"volunteer_hours"`
}

// Chapters returns per-chapter rollups for all active chapters.
func (s *Service) Chapters(ctx context.Context) ([]ChapterStat, error) {
	rows, err := s.db.Query(ctx, `
		SELECT ch.id::text, ch.name, COALESCE(ch.region,''),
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
				WHERE c.primary_chapter_id=ch.id)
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
		if err := rows.Scan(&c.ChapterID, &c.Name, &c.Region, &c.Contacts, &c.Members,
			&c.Donors, &c.RevenueCents, &c.VolunteerHours); err != nil {
			return nil, err
		}
		out = append(out, c)
	}
	return out, rows.Err()
}
