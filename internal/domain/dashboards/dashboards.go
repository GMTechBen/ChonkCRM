// Package dashboards stores each staff user's customizable dashboard layout — an
// opaque ordered array of widget configs. The backend is a passthrough store; the
// widget catalog + default layout live in the frontend.
package dashboards

import (
	"context"
	"errors"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Service coordinates user dashboards.
type Service struct{ db *pgxpool.Pool }

// New builds the service.
func New(db *pgxpool.Pool) *Service { return &Service{db: db} }

// Widget is one placed widget. Config is widget-specific (opaque to the backend).
type Widget struct {
	ID     string         `json:"id"`
	Type   string         `json:"type"`
	W      int            `json:"w"`
	H      int            `json:"h"`
	Config map[string]any `json:"config,omitempty"`
}

// Get returns a user's saved widgets. customized is false when the user has no row
// (so the frontend should render the default layout).
func (s *Service) Get(ctx context.Context, userID string) ([]Widget, bool, error) {
	var widgets []Widget
	err := s.db.QueryRow(ctx, `SELECT widgets FROM user_dashboards WHERE user_id=$1`, userID).Scan(&widgets)
	if errors.Is(err, pgx.ErrNoRows) {
		return []Widget{}, false, nil
	}
	if err != nil {
		return nil, false, err
	}
	if widgets == nil {
		widgets = []Widget{}
	}
	return widgets, true, nil
}

// Save upserts a user's dashboard layout.
func (s *Service) Save(ctx context.Context, userID string, widgets []Widget) error {
	if widgets == nil {
		widgets = []Widget{}
	}
	_, err := s.db.Exec(ctx, `INSERT INTO user_dashboards (user_id, widgets) VALUES ($1,$2)
		ON CONFLICT (user_id) DO UPDATE SET widgets=EXCLUDED.widgets, updated_at=now()`, userID, widgets)
	return err
}

// Reset removes a user's layout, reverting them to the default.
func (s *Service) Reset(ctx context.Context, userID string) error {
	_, err := s.db.Exec(ctx, `DELETE FROM user_dashboards WHERE user_id=$1`, userID)
	return err
}
