package community

import (
	"context"
	"encoding/json"
	"errors"

	"github.com/jackc/pgx/v5"
)

// DashboardConfig is a member's chosen portal layout: an ordered list of widget
// keys to stack, plus an accent color token. Empty Widgets means "use defaults".
type DashboardConfig struct {
	Widgets []string `json:"widgets"`
	Accent  string   `json:"accent"`
}

// DefaultDashboardWidgets is the out-of-the-box stack for a new member.
var DefaultDashboardWidgets = []string{"level", "hours", "badges", "membership", "giving", "events", "skills", "perks"}

// GetDashboard returns the member's saved layout, or defaults if none saved.
func (s *Service) GetDashboard(ctx context.Context, contactID string) (DashboardConfig, error) {
	var raw []byte
	var accent string
	err := s.db.QueryRow(ctx,
		`SELECT widgets, accent FROM constituent_dashboards WHERE contact_id=$1`, contactID).
		Scan(&raw, &accent)
	if errors.Is(err, pgx.ErrNoRows) {
		return DashboardConfig{Widgets: DefaultDashboardWidgets, Accent: "evergreen"}, nil
	}
	if err != nil {
		return DashboardConfig{}, err
	}
	cfg := DashboardConfig{Accent: accent}
	if len(raw) > 0 {
		_ = json.Unmarshal(raw, &cfg.Widgets)
	}
	if len(cfg.Widgets) == 0 {
		cfg.Widgets = DefaultDashboardWidgets
	}
	if cfg.Accent == "" {
		cfg.Accent = "evergreen"
	}
	return cfg, nil
}

// SaveDashboard upserts the member's layout.
func (s *Service) SaveDashboard(ctx context.Context, contactID string, cfg DashboardConfig) (DashboardConfig, error) {
	if cfg.Widgets == nil {
		cfg.Widgets = []string{}
	}
	if cfg.Accent == "" {
		cfg.Accent = "evergreen"
	}
	raw, err := json.Marshal(cfg.Widgets)
	if err != nil {
		return DashboardConfig{}, err
	}
	_, err = s.db.Exec(ctx, `
		INSERT INTO constituent_dashboards (contact_id, widgets, accent, updated_at)
		VALUES ($1,$2::jsonb,$3, now())
		ON CONFLICT (contact_id) DO UPDATE SET widgets=EXCLUDED.widgets, accent=EXCLUDED.accent, updated_at=now()`,
		contactID, raw, cfg.Accent)
	return cfg, err
}
