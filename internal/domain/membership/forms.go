package membership

import (
	"context"

	"github.com/jackc/pgx/v5"
)

// Form is an embeddable membership-signup form built with the drag-drop builder.
// config holds the element tree; type_ids are the tiers offered on the form.
type Form struct {
	ID       string         `json:"id"`
	Slug     string         `json:"slug"`
	Title    string         `json:"title"`
	Intro    string         `json:"intro"`
	IsActive bool           `json:"is_active"`
	TypeIDs  []string       `json:"type_ids"`
	Config   map[string]any `json:"config"`
}

// CreateForm inserts a membership signup form.
func (s *Service) CreateForm(ctx context.Context, slug, title string) (*Form, error) {
	f := &Form{Slug: slug, Title: title, IsActive: true, TypeIDs: []string{}, Config: map[string]any{}}
	err := s.db.QueryRow(ctx,
		`INSERT INTO membership_forms (slug, title) VALUES ($1,$2) RETURNING id::text`, slug, title).Scan(&f.ID)
	return f, err
}

// ListForms lists membership signup forms.
func (s *Service) ListForms(ctx context.Context) ([]Form, error) {
	rows, err := s.db.Query(ctx,
		`SELECT id::text, slug, title, intro, is_active, type_ids, config FROM membership_forms ORDER BY created_at DESC`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Form{}
	for rows.Next() {
		var f Form
		if err := rows.Scan(&f.ID, &f.Slug, &f.Title, &f.Intro, &f.IsActive, &f.TypeIDs, &f.Config); err != nil {
			return nil, err
		}
		out = append(out, f)
	}
	return out, rows.Err()
}

// GetForm fetches a single form by id.
func (s *Service) GetForm(ctx context.Context, id string) (*Form, error) {
	var f Form
	err := s.db.QueryRow(ctx,
		`SELECT id::text, slug, title, intro, is_active, type_ids, config FROM membership_forms WHERE id=$1`, id).
		Scan(&f.ID, &f.Slug, &f.Title, &f.Intro, &f.IsActive, &f.TypeIDs, &f.Config)
	if err == pgx.ErrNoRows {
		return nil, ErrNotFound
	}
	return &f, err
}

// UpdateForm saves the builder's changes.
func (s *Service) UpdateForm(ctx context.Context, f Form) (*Form, error) {
	if f.Config == nil {
		f.Config = map[string]any{}
	}
	if f.TypeIDs == nil {
		f.TypeIDs = []string{}
	}
	ct, err := s.db.Exec(ctx,
		`UPDATE membership_forms SET title=$2, intro=$3, is_active=$4, type_ids=$5, config=$6, updated_at=now() WHERE id=$1`,
		f.ID, f.Title, f.Intro, f.IsActive, f.TypeIDs, f.Config)
	if err != nil {
		return nil, err
	}
	if ct.RowsAffected() == 0 {
		return nil, ErrNotFound
	}
	return s.GetForm(ctx, f.ID)
}
