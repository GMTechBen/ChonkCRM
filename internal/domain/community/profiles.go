package community

import (
	"context"
	"errors"
	"regexp"
	"strings"

	"github.com/jackc/pgx/v5"
)

// ErrProfileNotFound is returned for a missing or private public profile.
var ErrProfileNotFound = errors.New("profile not found")

// ProfileSettings is a constituent's own editable public-profile configuration.
type ProfileSettings struct {
	IsPublic    bool   `json:"is_public"`
	PublicSlug  string `json:"public_slug,omitempty"`
	DisplayName string `json:"display_name,omitempty"`
	Bio         string `json:"bio,omitempty"`
	ShowBadges  bool   `json:"show_badges"`
	ShowHours   bool   `json:"show_hours"`
	ShowChapter bool   `json:"show_chapter"`
}

// PublicProfile is the world-visible view: only high-level achievements, gated by
// the owner's toggles. Never includes PII, contact details, or giving amounts.
type PublicProfile struct {
	DisplayName    string        `json:"display_name"`
	Bio            string        `json:"bio,omitempty"`
	Accent         string        `json:"accent"`
	Chapter        string        `json:"chapter,omitempty"`
	Level          string        `json:"level"`
	Points         int           `json:"points"`
	VolunteerHours *int64        `json:"volunteer_hours,omitempty"`
	MemberSince    *int          `json:"member_since,omitempty"` // year
	Badges         []PublicBadge `json:"badges"`
}

// PublicBadge is a single badge on a public profile.
type PublicBadge struct {
	Slug string `json:"slug"`
	Name string `json:"name"`
	Icon string `json:"icon"`
	Tier string `json:"tier"`
}

// LeaderRow is one entry in the public community leaderboard.
type LeaderRow struct {
	Slug        string `json:"slug"`
	DisplayName string `json:"display_name"`
	Level       string `json:"level"`
	Points      int    `json:"points"`
}

var slugRe = regexp.MustCompile(`[^a-z0-9]+`)

func slugify(s string) string {
	s = strings.ToLower(strings.TrimSpace(s))
	s = slugRe.ReplaceAllString(s, "-")
	return strings.Trim(s, "-")
}

// GetMyProfile returns the caller's profile settings, or sensible defaults if they
// haven't configured one yet.
func (s *Service) GetMyProfile(ctx context.Context, contactID string) (ProfileSettings, error) {
	var p ProfileSettings
	err := s.db.QueryRow(ctx, `
		SELECT is_public, COALESCE(public_slug,''), display_name, bio, show_badges, show_hours, show_chapter
		FROM community_profiles WHERE contact_id=$1`, contactID).
		Scan(&p.IsPublic, &p.PublicSlug, &p.DisplayName, &p.Bio, &p.ShowBadges, &p.ShowHours, &p.ShowChapter)
	if errors.Is(err, pgx.ErrNoRows) {
		return ProfileSettings{ShowBadges: true, ShowHours: true, ShowChapter: true}, nil
	}
	return p, err
}

// UpsertMyProfile saves the caller's profile settings. When made public without a
// slug, one is generated from the display name (or contact name) + a short id.
func (s *Service) UpsertMyProfile(ctx context.Context, contactID string, p ProfileSettings) (ProfileSettings, error) {
	slug := p.PublicSlug
	if p.IsPublic && slug == "" {
		base := p.DisplayName
		if base == "" {
			_ = s.db.QueryRow(ctx, `SELECT display_name FROM contacts WHERE id=$1`, contactID).Scan(&base)
		}
		slug = slugify(base)
		if slug == "" {
			slug = "member"
		}
		slug = slug + "-" + strings.ReplaceAll(contactID, "-", "")[:6]
	}
	var slugArg any
	if slug != "" {
		slugArg = slug
	}
	err := s.db.QueryRow(ctx, `
		INSERT INTO community_profiles (contact_id, is_public, public_slug, display_name, bio, show_badges, show_hours, show_chapter, updated_at)
		VALUES ($1,$2,$3,$4,$5,$6,$7,$8, now())
		ON CONFLICT (contact_id) DO UPDATE SET is_public=EXCLUDED.is_public, public_slug=EXCLUDED.public_slug,
			display_name=EXCLUDED.display_name, bio=EXCLUDED.bio, show_badges=EXCLUDED.show_badges,
			show_hours=EXCLUDED.show_hours, show_chapter=EXCLUDED.show_chapter, updated_at=now()
		RETURNING is_public, COALESCE(public_slug,''), display_name, bio, show_badges, show_hours, show_chapter`,
		contactID, p.IsPublic, slugArg, p.DisplayName, p.Bio, p.ShowBadges, p.ShowHours, p.ShowChapter).
		Scan(&p.IsPublic, &p.PublicSlug, &p.DisplayName, &p.Bio, &p.ShowBadges, &p.ShowHours, &p.ShowChapter)
	return p, err
}

// PublicProfileBySlug returns the high-level public view for a public profile, or
// ErrProfileNotFound if the slug is unknown or the profile is private.
func (s *Service) PublicProfileBySlug(ctx context.Context, slug string) (PublicProfile, error) {
	var out PublicProfile
	var contactID, displayName, handle string
	var showBadges, showHours, showChapter bool
	var accent *string
	err := s.db.QueryRow(ctx, `
		SELECT cp.contact_id::text, c.display_name, cp.display_name, cp.bio,
		       cp.show_badges, cp.show_hours, cp.show_chapter, cd.accent
		FROM community_profiles cp JOIN contacts c ON c.id=cp.contact_id
		LEFT JOIN constituent_dashboards cd ON cd.contact_id=cp.contact_id
		WHERE cp.public_slug=$1 AND cp.is_public AND c.deleted_at IS NULL`, slug).
		Scan(&contactID, &displayName, &handle, &out.Bio, &showBadges, &showHours, &showChapter, &accent)
	if errors.Is(err, pgx.ErrNoRows) {
		return PublicProfile{}, ErrProfileNotFound
	}
	if err != nil {
		return PublicProfile{}, err
	}
	out.Accent = "evergreen"
	if accent != nil && *accent != "" {
		out.Accent = *accent
	}
	out.DisplayName = handle
	if out.DisplayName == "" {
		out.DisplayName = displayName
	}
	out.Badges = []PublicBadge{}

	// Points + level from all earned badges (points always contribute to level).
	if err := s.db.QueryRow(ctx, `
		SELECT COALESCE(SUM(b.points),0) FROM contact_badges cb JOIN badges b ON b.id=cb.badge_id
		WHERE cb.contact_id=$1`, contactID).Scan(&out.Points); err != nil {
		return PublicProfile{}, err
	}
	out.Level, _ = Level(out.Points)

	// Badges shown only if the owner allows, and only public_default ones.
	if showBadges {
		rows, err := s.db.Query(ctx, `
			SELECT b.slug, b.name, b.icon, b.tier FROM contact_badges cb JOIN badges b ON b.id=cb.badge_id
			WHERE cb.contact_id=$1 AND b.public_default ORDER BY cb.awarded_at DESC`, contactID)
		if err != nil {
			return PublicProfile{}, err
		}
		defer rows.Close()
		for rows.Next() {
			var pb PublicBadge
			if err := rows.Scan(&pb.Slug, &pb.Name, &pb.Icon, &pb.Tier); err != nil {
				return PublicProfile{}, err
			}
			out.Badges = append(out.Badges, pb)
		}
		if err := rows.Err(); err != nil {
			return PublicProfile{}, err
		}
	}

	if showHours {
		var h int64
		if err := s.db.QueryRow(ctx, `SELECT COALESCE(ROUND(SUM(hours)),0) FROM hours_log WHERE contact_id=$1`, contactID).Scan(&h); err != nil {
			return PublicProfile{}, err
		}
		out.VolunteerHours = &h
	}

	if showChapter {
		var ch string
		if err := s.db.QueryRow(ctx, `
			SELECT ch.name FROM contacts c JOIN chapters ch ON ch.id=c.primary_chapter_id WHERE c.id=$1`, contactID).Scan(&ch); err == nil {
			out.Chapter = ch
		} else if !errors.Is(err, pgx.ErrNoRows) {
			return PublicProfile{}, err
		}
	}

	// Member since: earliest membership start year (if any).
	var year *int
	if err := s.db.QueryRow(ctx, `
		SELECT EXTRACT(YEAR FROM MIN(start_date))::int FROM memberships WHERE contact_id=$1`, contactID).Scan(&year); err == nil {
		out.MemberSince = year
	} else if !errors.Is(err, pgx.ErrNoRows) {
		return PublicProfile{}, err
	}

	return out, nil
}

// Leaderboard returns the top public profiles by total badge points.
func (s *Service) Leaderboard(ctx context.Context, limit int) ([]LeaderRow, error) {
	if limit <= 0 || limit > 100 {
		limit = 20
	}
	rows, err := s.db.Query(ctx, `
		SELECT cp.public_slug,
		       COALESCE(NULLIF(cp.display_name,''), c.display_name),
		       COALESCE((SELECT SUM(b.points) FROM contact_badges cb JOIN badges b ON b.id=cb.badge_id WHERE cb.contact_id=cp.contact_id),0)
		FROM community_profiles cp JOIN contacts c ON c.id=cp.contact_id
		WHERE cp.is_public AND cp.public_slug IS NOT NULL AND c.deleted_at IS NULL
		ORDER BY 3 DESC, 2 LIMIT $1`, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []LeaderRow{}
	for rows.Next() {
		var r LeaderRow
		if err := rows.Scan(&r.Slug, &r.DisplayName, &r.Points); err != nil {
			return nil, err
		}
		r.Level, _ = Level(r.Points)
		out = append(out, r)
	}
	return out, rows.Err()
}
