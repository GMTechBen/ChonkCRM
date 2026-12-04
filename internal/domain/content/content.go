// Package content powers the gated content area of the Community Hub: sections
// (perks, resources, announcements) and items authored in the admin UI and served
// to constituents through the portal API, gated per item by audience entitlements.
package content

import (
	"context"
	"encoding/json"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// ErrNotFound is returned when an item or section does not exist.
var ErrNotFound = errors.New("content not found")

// Service coordinates content authoring and gated delivery.
type Service struct{ db *pgxpool.Pool }

// New builds the service.
func New(db *pgxpool.Pool) *Service { return &Service{db: db} }

// Section is a browsable content area.
type Section struct {
	Key         string `json:"key"`
	Label       string `json:"label"`
	Description string `json:"description,omitempty"`
	Icon        string `json:"icon,omitempty"`
	Sort        int    `json:"sort"`
	IsActive    bool   `json:"is_active"`
}

// ContentItem is a single piece of gated content.
type ContentItem struct {
	ID          string          `json:"id"`
	Slug        string          `json:"slug"`
	Section     string          `json:"section"`
	Title       string          `json:"title"`
	Summary     string          `json:"summary,omitempty"`
	Body        json.RawMessage `json:"body"`
	HeroImageID string          `json:"hero_image_id,omitempty"`
	Status      string          `json:"status"`
	Audience    []string        `json:"audience"`
	Sort        int             `json:"sort"`
	PublishedAt *time.Time      `json:"published_at,omitempty"`
	CreatedAt   time.Time       `json:"created_at"`
	UpdatedAt   time.Time       `json:"updated_at"`
}

// Input is the create/update payload for an item.
type Input struct {
	Slug        string
	Section     string
	Title       string
	Summary     string
	Body        json.RawMessage
	HeroImageID string
	Status      string
	Audience    []string
	Sort        int
}

const itemCols = `id::text, slug, section, title, summary, body, COALESCE(hero_image_id::text,''),
	status, audience, sort, published_at, created_at, updated_at`

func scanItem(row pgx.Row) (ContentItem, error) {
	var it ContentItem
	err := row.Scan(&it.ID, &it.Slug, &it.Section, &it.Title, &it.Summary, &it.Body,
		&it.HeroImageID, &it.Status, &it.Audience, &it.Sort, &it.PublishedAt, &it.CreatedAt, &it.UpdatedAt)
	return it, err
}

// ---------- Sections ----------

// ListSections returns content sections. When activeOnly, drops disabled ones.
func (s *Service) ListSections(ctx context.Context, activeOnly bool) ([]Section, error) {
	q := `SELECT key, label, description, icon, sort, is_active FROM content_sections`
	if activeOnly {
		q += ` WHERE is_active`
	}
	q += ` ORDER BY sort, label`
	rows, err := s.db.Query(ctx, q)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Section{}
	for rows.Next() {
		var sec Section
		if err := rows.Scan(&sec.Key, &sec.Label, &sec.Description, &sec.Icon, &sec.Sort, &sec.IsActive); err != nil {
			return nil, err
		}
		out = append(out, sec)
	}
	return out, rows.Err()
}

// UpsertSection creates or updates a section by key.
func (s *Service) UpsertSection(ctx context.Context, sec Section) (Section, error) {
	err := s.db.QueryRow(ctx, `
		INSERT INTO content_sections (key, label, description, icon, sort, is_active)
		VALUES ($1,$2,$3,$4,$5,$6)
		ON CONFLICT (key) DO UPDATE SET label=EXCLUDED.label, description=EXCLUDED.description,
			icon=EXCLUDED.icon, sort=EXCLUDED.sort, is_active=EXCLUDED.is_active
		RETURNING key, label, description, icon, sort, is_active`,
		sec.Key, sec.Label, sec.Description, sec.Icon, sec.Sort, sec.IsActive).
		Scan(&sec.Key, &sec.Label, &sec.Description, &sec.Icon, &sec.Sort, &sec.IsActive)
	return sec, err
}

// DeleteSection removes a content section by key.
func (s *Service) DeleteSection(ctx context.Context, key string) error {
	ct, err := s.db.Exec(ctx, `DELETE FROM content_sections WHERE key=$1`, key)
	if err != nil {
		return err
	}
	if ct.RowsAffected() == 0 {
		return ErrNotFound
	}
	return nil
}

// ---------- Items (admin) ----------

// List returns items for the admin, optionally filtered by section and/or status.
func (s *Service) List(ctx context.Context, section, status string) ([]ContentItem, error) {
	rows, err := s.db.Query(ctx, `
		SELECT `+itemCols+` FROM content_items
		WHERE ($1='' OR section=$1) AND ($2='' OR status=$2)
		ORDER BY section, sort, updated_at DESC`, section, status)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []ContentItem{}
	for rows.Next() {
		it, err := scanItem(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, it)
	}
	return out, rows.Err()
}

// Get returns one item by id.
func (s *Service) Get(ctx context.Context, id string) (ContentItem, error) {
	it, err := scanItem(s.db.QueryRow(ctx, `SELECT `+itemCols+` FROM content_items WHERE id=$1`, id))
	if errors.Is(err, pgx.ErrNoRows) {
		return ContentItem{}, ErrNotFound
	}
	return it, err
}

// Create inserts a new item. createdBy is the staff user id ("" if unknown).
func (s *Service) Create(ctx context.Context, in Input, createdBy string) (ContentItem, error) {
	body := in.Body
	if len(body) == 0 {
		body = json.RawMessage(`{}`)
	}
	status := in.Status
	if status == "" {
		status = "draft"
	}
	var by any
	if createdBy != "" {
		by = createdBy
	}
	var published any
	if status == "published" {
		published = time.Now()
	}
	it, err := scanItem(s.db.QueryRow(ctx, `
		INSERT INTO content_items (slug, section, title, summary, body, hero_image_id, status, audience, sort, created_by, published_at)
		VALUES ($1,$2,$3,$4,$5,NULLIF($6,'')::uuid,$7,$8,$9,$10,$11)
		RETURNING `+itemCols,
		in.Slug, in.Section, in.Title, in.Summary, body, in.HeroImageID, status,
		nonNil(in.Audience), in.Sort, by, published))
	return it, err
}

// Update replaces an item's editable fields. Setting status to published stamps
// published_at the first time; unpublishing clears it.
func (s *Service) Update(ctx context.Context, id string, in Input) (ContentItem, error) {
	body := in.Body
	if len(body) == 0 {
		body = json.RawMessage(`{}`)
	}
	status := in.Status
	if status == "" {
		status = "draft"
	}
	it, err := scanItem(s.db.QueryRow(ctx, `
		UPDATE content_items SET
			slug=$2, section=$3, title=$4, summary=$5, body=$6,
			hero_image_id=NULLIF($7,'')::uuid, status=$8, audience=$9, sort=$10,
			published_at = CASE
				WHEN $8='published' AND published_at IS NULL THEN now()
				WHEN $8<>'published' THEN NULL
				ELSE published_at END,
			updated_at=now()
		WHERE id=$1
		RETURNING `+itemCols,
		id, in.Slug, in.Section, in.Title, in.Summary, body, in.HeroImageID, status,
		nonNil(in.Audience), in.Sort))
	if errors.Is(err, pgx.ErrNoRows) {
		return ContentItem{}, ErrNotFound
	}
	return it, err
}

// Delete removes an item.
func (s *Service) Delete(ctx context.Context, id string) error {
	ct, err := s.db.Exec(ctx, `DELETE FROM content_items WHERE id=$1`, id)
	if err != nil {
		return err
	}
	if ct.RowsAffected() == 0 {
		return ErrNotFound
	}
	return nil
}

// ---------- Items (constituent, gated) ----------

// ForConstituent returns published items the caller may see: those with an empty
// audience (all community) OR whose audience overlaps the caller's entitlements.
// section "" returns across all sections.
func (s *Service) ForConstituent(ctx context.Context, entitlements []string, section string) ([]ContentItem, error) {
	rows, err := s.db.Query(ctx, `
		SELECT `+itemCols+` FROM content_items
		WHERE status='published'
		  AND ($2='' OR section=$2)
		  AND (cardinality(audience)=0 OR audience && $1)
		ORDER BY section, sort, published_at DESC`, nonNil(entitlements), section)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []ContentItem{}
	for rows.Next() {
		it, err := scanItem(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, it)
	}
	return out, rows.Err()
}

// GetForConstituent returns one published item by slug if the caller is entitled.
func (s *Service) GetForConstituent(ctx context.Context, entitlements []string, slug string) (ContentItem, error) {
	it, err := scanItem(s.db.QueryRow(ctx, `
		SELECT `+itemCols+` FROM content_items
		WHERE slug=$2 AND status='published'
		  AND (cardinality(audience)=0 OR audience && $1)`, nonNil(entitlements), slug))
	if errors.Is(err, pgx.ErrNoRows) {
		return ContentItem{}, ErrNotFound
	}
	return it, err
}

// ---------- Items (public, ungated) ----------

// PublicItem is the trimmed item shape surfaced in the public navigation: no body,
// no gating fields (public items are always ungated).
type PublicItem struct {
	Slug    string `json:"slug"`
	Title   string `json:"title"`
	Summary string `json:"summary,omitempty"`
	Sort    int    `json:"sort"`
}

// PublicSection is an active section plus its published, ungated items, ordered
// for a public navigation (section.sort then item.sort).
type PublicSection struct {
	Key   string       `json:"key"`
	Label string       `json:"label"`
	Icon  string       `json:"icon,omitempty"`
	Sort  int          `json:"sort"`
	Items []PublicItem `json:"items"`
}

// PublicNav returns active sections, each with their published PUBLIC
// (empty-audience) items, for the public content navigation. Draft items,
// member-gated items (non-empty audience), and inactive sections are excluded.
// Sections with no public items are omitted.
func (s *Service) PublicNav(ctx context.Context) ([]PublicSection, error) {
	rows, err := s.db.Query(ctx, `
		SELECT sec.key, sec.label, sec.icon, sec.sort,
		       it.slug, it.title, it.summary, it.sort
		FROM content_sections sec
		JOIN content_items it ON it.section = sec.key
		WHERE sec.is_active
		  AND it.status = 'published'
		  AND cardinality(it.audience) = 0
		ORDER BY sec.sort, sec.label, it.sort, it.title`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []PublicSection{}
	byKey := map[string]int{} // section key -> index in out
	for rows.Next() {
		var secKey, label, icon, slug, title, summary string
		var secSort, itSort int
		if err := rows.Scan(&secKey, &label, &icon, &secSort, &slug, &title, &summary, &itSort); err != nil {
			return nil, err
		}
		idx, ok := byKey[secKey]
		if !ok {
			out = append(out, PublicSection{Key: secKey, Label: label, Icon: icon, Sort: secSort})
			idx = len(out) - 1
			byKey[secKey] = idx
		}
		out[idx].Items = append(out[idx].Items, PublicItem{Slug: slug, Title: title, Summary: summary, Sort: itSort})
	}
	return out, rows.Err()
}

// PublicItemDetail is one published, ungated content item resolved for public
// display, including its section's human label and (unresolved) hero image id.
type PublicItemDetail struct {
	Slug         string          `json:"slug"`
	Title        string          `json:"title"`
	Summary      string          `json:"summary,omitempty"`
	Body         json.RawMessage `json:"body"`
	SectionKey   string          `json:"section_key"`
	SectionLabel string          `json:"section_label"`
	HeroImageID  string          `json:"hero_image_id,omitempty"`
}

// GetPublicItem returns one published, PUBLIC (empty-audience) item by slug.
// Returns ErrNotFound for draft, gated, or missing items.
func (s *Service) GetPublicItem(ctx context.Context, slug string) (PublicItemDetail, error) {
	var d PublicItemDetail
	err := s.db.QueryRow(ctx, `
		SELECT it.slug, it.title, it.summary, it.body, it.section,
		       COALESCE(sec.label, it.section), COALESCE(it.hero_image_id::text, '')
		FROM content_items it
		LEFT JOIN content_sections sec ON sec.key = it.section
		WHERE it.slug = $1
		  AND it.status = 'published'
		  AND cardinality(it.audience) = 0`, slug).
		Scan(&d.Slug, &d.Title, &d.Summary, &d.Body, &d.SectionKey, &d.SectionLabel, &d.HeroImageID)
	if errors.Is(err, pgx.ErrNoRows) {
		return PublicItemDetail{}, ErrNotFound
	}
	return d, err
}

// HeroBlobKey resolves a hero image attachment id to its BlobStore key (for
// signing a URL). Returns ErrNotFound if the attachment row is missing.
func (s *Service) HeroBlobKey(ctx context.Context, attachmentID string) (string, error) {
	var key string
	err := s.db.QueryRow(ctx, `SELECT blob_key FROM attachments WHERE id = $1`, attachmentID).Scan(&key)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", ErrNotFound
	}
	return key, err
}

// nonNil returns a non-nil slice so pgx encodes an empty (not NULL) text[].
func nonNil(s []string) []string {
	if s == nil {
		return []string{}
	}
	return s
}
