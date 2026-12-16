// Package admin implements management CRUD for the Settings section: staff users,
// roles + permissions, teams + members, custom fields, API keys, webhooks,
// connectors, and org-wide settings. Routes stay thin over this service.
package admin

import (
	"context"
	"errors"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"gitlab.com/gmtech1/chonk/internal/auth"
)

// ErrNotFound / ValidationError mirror the other domains.
var ErrNotFound = errors.New("admin: not found")

type ValidationError struct{ Msg string }

func (e *ValidationError) Error() string { return e.Msg }

// Service coordinates admin management.
type Service struct{ db *pgxpool.Pool }

// New builds the service.
func New(db *pgxpool.Pool) *Service { return &Service{db: db} }

// ---------- shared refs ----------
type Ref struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}
type MemberRef struct {
	ID    string `json:"id"`
	Name  string `json:"name"`
	Email string `json:"email"`
}

// ---------- Users ----------
type UserDetail struct {
	ID          string    `json:"id"`
	Email       string    `json:"email"`
	DisplayName string    `json:"display_name"`
	IsActive    bool      `json:"is_active"`
	MFAEnabled  bool      `json:"mfa_enabled"`
	Roles       []Ref     `json:"roles"`
	Teams       []Ref     `json:"teams"`
	CreatedAt   time.Time `json:"created_at"`
}

func (s *Service) GetUser(ctx context.Context, id string) (*UserDetail, error) {
	var u UserDetail
	err := s.db.QueryRow(ctx, `SELECT id::text, email, display_name, is_active, mfa_enabled, created_at
		FROM users WHERE id=$1`, id).Scan(&u.ID, &u.Email, &u.DisplayName, &u.IsActive, &u.MFAEnabled, &u.CreatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	u.Roles = s.refs(ctx, `SELECT DISTINCT r.id::text, r.name FROM role_assignments ra JOIN roles r ON r.id=ra.role_id WHERE ra.user_id=$1 ORDER BY r.name`, id)
	u.Teams = s.refs(ctx, `SELECT t.id::text, t.name FROM team_members tm JOIN teams t ON t.id=tm.team_id WHERE tm.user_id=$1 ORDER BY t.name`, id)
	return &u, nil
}

func (s *Service) refs(ctx context.Context, q string, args ...any) []Ref {
	out := []Ref{}
	rows, err := s.db.Query(ctx, q, args...)
	if err != nil {
		return out
	}
	defer rows.Close()
	for rows.Next() {
		var r Ref
		if rows.Scan(&r.ID, &r.Name) == nil {
			out = append(out, r)
		}
	}
	return out
}

func (s *Service) CreateUser(ctx context.Context, email, name, password string, roleIDs []string) (*UserDetail, error) {
	email = strings.TrimSpace(strings.ToLower(email))
	if email == "" || len(password) < 6 {
		return nil, &ValidationError{Msg: "email and a password (6+ chars) are required"}
	}
	hash, err := auth.HashPassword(password)
	if err != nil {
		return nil, err
	}
	id := ""
	err = s.db.QueryRow(ctx, `INSERT INTO users (email, display_name, password_hash, is_active)
		VALUES ($1,$2,$3,true) RETURNING id::text`, email, name, hash).Scan(&id)
	if err != nil {
		if strings.Contains(err.Error(), "users_email_key") {
			return nil, &ValidationError{Msg: "a user with that email already exists"}
		}
		return nil, err
	}
	for _, rid := range roleIDs {
		_, _ = s.db.Exec(ctx, `INSERT INTO role_assignments (user_id, role_id) VALUES ($1,$2) ON CONFLICT DO NOTHING`, id, rid)
	}
	return s.GetUser(ctx, id)
}

func (s *Service) UpdateUser(ctx context.Context, id, name string, isActive bool, roleIDs []string) (*UserDetail, error) {
	ct, err := s.db.Exec(ctx, `UPDATE users SET display_name=COALESCE(NULLIF($2,''),display_name), is_active=$3, updated_at=now() WHERE id=$1`, id, name, isActive)
	if err != nil {
		return nil, err
	}
	if ct.RowsAffected() == 0 {
		return nil, ErrNotFound
	}
	// Replace unscoped (chapter-global) role assignments; leave chapter-scoped ones.
	_, _ = s.db.Exec(ctx, `DELETE FROM role_assignments WHERE user_id=$1 AND chapter_id IS NULL`, id)
	for _, rid := range roleIDs {
		_, _ = s.db.Exec(ctx, `INSERT INTO role_assignments (user_id, role_id) VALUES ($1,$2) ON CONFLICT DO NOTHING`, id, rid)
	}
	return s.GetUser(ctx, id)
}

func (s *Service) SetPassword(ctx context.Context, id, password string) error {
	if len(password) < 6 {
		return &ValidationError{Msg: "password must be at least 6 characters"}
	}
	hash, err := auth.HashPassword(password)
	if err != nil {
		return err
	}
	ct, err := s.db.Exec(ctx, `UPDATE users SET password_hash=$2, updated_at=now() WHERE id=$1`, id, hash)
	if err != nil {
		return err
	}
	if ct.RowsAffected() == 0 {
		return ErrNotFound
	}
	return nil
}

func (s *Service) Deactivate(ctx context.Context, id string) error {
	ct, err := s.db.Exec(ctx, `UPDATE users SET is_active=false, updated_at=now() WHERE id=$1`, id)
	if err != nil {
		return err
	}
	if ct.RowsAffected() == 0 {
		return ErrNotFound
	}
	return nil
}

// ---------- Roles ----------
type RoleDetail struct {
	ID          string   `json:"id"`
	Name        string   `json:"name"`
	Description string   `json:"description"`
	IsSystem    bool     `json:"is_system"`
	Permissions []string `json:"permissions"`
	MemberCount int      `json:"member_count"`
}

func (s *Service) GetRole(ctx context.Context, id string) (*RoleDetail, error) {
	var r RoleDetail
	var desc *string
	err := s.db.QueryRow(ctx, `SELECT id::text, name, description, is_system,
		(SELECT count(DISTINCT user_id) FROM role_assignments WHERE role_id=roles.id)
		FROM roles WHERE id=$1`, id).Scan(&r.ID, &r.Name, &desc, &r.IsSystem, &r.MemberCount)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	if desc != nil {
		r.Description = *desc
	}
	r.Permissions = []string{}
	rows, err := s.db.Query(ctx, `SELECT p.key FROM role_permissions rp JOIN permissions p ON p.id=rp.permission_id WHERE rp.role_id=$1 ORDER BY p.key`, id)
	if err == nil {
		for rows.Next() {
			var k string
			if rows.Scan(&k) == nil {
				r.Permissions = append(r.Permissions, k)
			}
		}
		rows.Close()
	}
	return &r, nil
}

func (s *Service) UpdateRole(ctx context.Context, id, name, desc string, permKeys []string) (*RoleDetail, error) {
	ct, err := s.db.Exec(ctx, `UPDATE roles SET name=COALESCE(NULLIF($2,''),name), description=$3 WHERE id=$1`, id, name, desc)
	if err != nil {
		return nil, err
	}
	if ct.RowsAffected() == 0 {
		return nil, ErrNotFound
	}
	_, _ = s.db.Exec(ctx, `DELETE FROM role_permissions WHERE role_id=$1`, id)
	_, _ = s.db.Exec(ctx, `INSERT INTO role_permissions (role_id, permission_id)
		SELECT $1, p.id FROM permissions p WHERE p.key = ANY($2)`, id, permKeys)
	return s.GetRole(ctx, id)
}

func (s *Service) DeleteRole(ctx context.Context, id string) error {
	var isSystem bool
	if err := s.db.QueryRow(ctx, `SELECT is_system FROM roles WHERE id=$1`, id).Scan(&isSystem); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrNotFound
		}
		return err
	}
	if isSystem {
		return &ValidationError{Msg: "system roles cannot be deleted"}
	}
	_, err := s.db.Exec(ctx, `DELETE FROM roles WHERE id=$1`, id)
	return err
}

// ---------- Teams ----------
type TeamDetail struct {
	ID          string      `json:"id"`
	Name        string      `json:"name"`
	Description string      `json:"description"`
	ChapterID   *string     `json:"chapter_id,omitempty"`
	Roles       []Ref       `json:"roles"`
	Members     []MemberRef `json:"members"`
}

func (s *Service) GetTeam(ctx context.Context, id string) (*TeamDetail, error) {
	var t TeamDetail
	var desc *string
	err := s.db.QueryRow(ctx, `SELECT id::text, name, description, chapter_id::text FROM teams WHERE id=$1`, id).
		Scan(&t.ID, &t.Name, &desc, &t.ChapterID)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	if desc != nil {
		t.Description = *desc
	}
	t.Roles = s.refs(ctx, `SELECT r.id::text, r.name FROM team_roles tr JOIN roles r ON r.id=tr.role_id WHERE tr.team_id=$1 ORDER BY r.name`, id)
	t.Members = []MemberRef{}
	rows, err := s.db.Query(ctx, `SELECT u.id::text, u.display_name, u.email FROM team_members tm JOIN users u ON u.id=tm.user_id WHERE tm.team_id=$1 ORDER BY u.display_name`, id)
	if err == nil {
		for rows.Next() {
			var m MemberRef
			if rows.Scan(&m.ID, &m.Name, &m.Email) == nil {
				t.Members = append(t.Members, m)
			}
		}
		rows.Close()
	}
	return &t, nil
}

func (s *Service) UpdateTeam(ctx context.Context, id, name, desc, chapterID string) (*TeamDetail, error) {
	ct, err := s.db.Exec(ctx, `UPDATE teams SET name=COALESCE(NULLIF($2,''),name), description=$3, chapter_id=NULLIF($4,'')::uuid WHERE id=$1`, id, name, desc, chapterID)
	if err != nil {
		return nil, err
	}
	if ct.RowsAffected() == 0 {
		return nil, ErrNotFound
	}
	return s.GetTeam(ctx, id)
}

func (s *Service) DeleteTeam(ctx context.Context, id string) error {
	ct, err := s.db.Exec(ctx, `DELETE FROM teams WHERE id=$1`, id)
	if err != nil {
		return err
	}
	if ct.RowsAffected() == 0 {
		return ErrNotFound
	}
	return nil
}

func (s *Service) RemoveMember(ctx context.Context, teamID, userID string) error {
	_, err := s.db.Exec(ctx, `DELETE FROM team_members WHERE team_id=$1 AND user_id=$2`, teamID, userID)
	return err
}

// ---------- Custom fields ----------
type FieldDetail struct {
	ID         string   `json:"id"`
	EntityType string   `json:"entity_type"`
	FieldGroup string   `json:"field_group"`
	Key        string   `json:"key"`
	Label      string   `json:"label"`
	DataType   string   `json:"data_type"`
	IsRequired bool     `json:"is_required"`
	IsActive   bool     `json:"is_active"`
	Options    []string `json:"options"`
	Weight     int      `json:"weight"`
}

func (s *Service) GetField(ctx context.Context, id string) (*FieldDetail, error) {
	var f FieldDetail
	var grp *string
	err := s.db.QueryRow(ctx, `SELECT id::text, entity_type, field_group, key, label, data_type, is_required, is_active, options, weight
		FROM custom_field_defs WHERE id=$1`, id).Scan(&f.ID, &f.EntityType, &grp, &f.Key, &f.Label, &f.DataType, &f.IsRequired, &f.IsActive, &f.Options, &f.Weight)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	if grp != nil {
		f.FieldGroup = *grp
	}
	if f.Options == nil {
		f.Options = []string{}
	}
	return &f, nil
}

func (s *Service) UpdateField(ctx context.Context, id, label, dataType string, required, active bool, options []string, weight int) (*FieldDetail, error) {
	if options == nil {
		options = []string{}
	}
	ct, err := s.db.Exec(ctx, `UPDATE custom_field_defs SET
		label=COALESCE(NULLIF($2,''),label), data_type=COALESCE(NULLIF($3,''),data_type),
		is_required=$4, is_active=$5, options=$6, weight=$7 WHERE id=$1`,
		id, label, dataType, required, active, options, weight)
	if err != nil {
		return nil, err
	}
	if ct.RowsAffected() == 0 {
		return nil, ErrNotFound
	}
	return s.GetField(ctx, id)
}

// ---------- API keys ----------
type KeyDetail struct {
	ID          string     `json:"id"`
	Name        string     `json:"name"`
	Prefix      string     `json:"prefix"`
	Permissions []string   `json:"permissions"`
	LastUsedAt  *time.Time `json:"last_used_at,omitempty"`
	RevokedAt   *time.Time `json:"revoked_at,omitempty"`
	CreatedAt   time.Time  `json:"created_at"`
}

func (s *Service) GetKey(ctx context.Context, id string) (*KeyDetail, error) {
	var k KeyDetail
	err := s.db.QueryRow(ctx, `SELECT id::text, name, prefix, permissions, last_used_at, revoked_at, created_at FROM api_keys WHERE id=$1`, id).
		Scan(&k.ID, &k.Name, &k.Prefix, &k.Permissions, &k.LastUsedAt, &k.RevokedAt, &k.CreatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrNotFound
	}
	if k.Permissions == nil {
		k.Permissions = []string{}
	}
	return &k, err
}

func (s *Service) UpdateKey(ctx context.Context, id, name string, permissions []string) (*KeyDetail, error) {
	if permissions == nil {
		permissions = []string{}
	}
	ct, err := s.db.Exec(ctx, `UPDATE api_keys SET name=COALESCE(NULLIF($2,''),name), permissions=$3 WHERE id=$1`, id, name, permissions)
	if err != nil {
		return nil, err
	}
	if ct.RowsAffected() == 0 {
		return nil, ErrNotFound
	}
	return s.GetKey(ctx, id)
}

// ---------- Webhooks ----------
type WebhookDetail struct {
	ID        string    `json:"id"`
	URL       string    `json:"url"`
	Events    []string  `json:"events"`
	IsActive  bool      `json:"is_active"`
	CreatedAt time.Time `json:"created_at"`
}

func (s *Service) GetWebhook(ctx context.Context, id string) (*WebhookDetail, error) {
	var w WebhookDetail
	err := s.db.QueryRow(ctx, `SELECT id::text, url, events, is_active, created_at FROM webhooks WHERE id=$1`, id).
		Scan(&w.ID, &w.URL, &w.Events, &w.IsActive, &w.CreatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrNotFound
	}
	if w.Events == nil {
		w.Events = []string{}
	}
	return &w, err
}

func (s *Service) UpdateWebhook(ctx context.Context, id, url string, events []string, active bool) (*WebhookDetail, error) {
	if events == nil {
		events = []string{}
	}
	ct, err := s.db.Exec(ctx, `UPDATE webhooks SET url=COALESCE(NULLIF($2,''),url), events=$3, is_active=$4 WHERE id=$1`, id, url, events, active)
	if err != nil {
		return nil, err
	}
	if ct.RowsAffected() == 0 {
		return nil, ErrNotFound
	}
	return s.GetWebhook(ctx, id)
}

// ---------- Connectors ----------
type ConnectorRun struct {
	Status string    `json:"status"`
	Detail string    `json:"detail"`
	At     time.Time `json:"at"`
}
type ConnectorDetail struct {
	ID       string         `json:"id"`
	Name     string         `json:"name"`
	Kind     string         `json:"kind"`
	Config   map[string]any `json:"config"`
	IsActive bool           `json:"is_active"`
	Runs     []ConnectorRun `json:"runs"`
}

func (s *Service) GetConnector(ctx context.Context, id string) (*ConnectorDetail, error) {
	var c ConnectorDetail
	err := s.db.QueryRow(ctx, `SELECT id::text, name, kind, config, is_active FROM connectors WHERE id=$1`, id).
		Scan(&c.ID, &c.Name, &c.Kind, &c.Config, &c.IsActive)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	if c.Config == nil {
		c.Config = map[string]any{}
	}
	c.Runs = []ConnectorRun{}
	rows, err := s.db.Query(ctx, `SELECT status, detail, at FROM connector_runs WHERE connector_id=$1 ORDER BY at DESC LIMIT 20`, id)
	if err == nil {
		for rows.Next() {
			var r ConnectorRun
			var detail *string
			if rows.Scan(&r.Status, &detail, &r.At) == nil {
				if detail != nil {
					r.Detail = *detail
				}
				c.Runs = append(c.Runs, r)
			}
		}
		rows.Close()
	}
	return &c, nil
}

func (s *Service) UpdateConnector(ctx context.Context, id, name string, config map[string]any, active bool) (*ConnectorDetail, error) {
	if config == nil {
		config = map[string]any{}
	}
	ct, err := s.db.Exec(ctx, `UPDATE connectors SET name=COALESCE(NULLIF($2,''),name), config=$3, is_active=$4 WHERE id=$1`, id, name, config, active)
	if err != nil {
		return nil, err
	}
	if ct.RowsAffected() == 0 {
		return nil, ErrNotFound
	}
	return s.GetConnector(ctx, id)
}

func (s *Service) DeleteConnector(ctx context.Context, id string) error {
	ct, err := s.db.Exec(ctx, `DELETE FROM connectors WHERE id=$1`, id)
	if err != nil {
		return err
	}
	if ct.RowsAffected() == 0 {
		return ErrNotFound
	}
	return nil
}

// ---------- Org settings ----------
type OrgSettings struct {
	OrgName    string         `json:"org_name"`
	BrandColor string         `json:"brand_color"`
	Currency   string         `json:"currency"`
	Timezone   string         `json:"timezone"`
	Address    map[string]any `json:"address"`
	RequireMFA bool           `json:"require_mfa"`
	EventTypes []string       `json:"event_types"`
	// Modules is a sparse map of module-id -> enabled used by the Functionality
	// Map. An absent key means enabled (default-on). nil on input = preserve.
	Modules map[string]bool `json:"modules"`
	// GAMeasurementID is the GA4 measurement ID (e.g. "G-XXXXXXXXXX") loaded on
	// public pages + the marketing site only. Empty = analytics disabled.
	GAMeasurementID string `json:"ga_measurement_id"`
}

func (s *Service) GetOrg(ctx context.Context) (*OrgSettings, error) {
	var o OrgSettings
	err := s.db.QueryRow(ctx, `SELECT org_name, brand_color, currency, timezone, address, require_mfa, event_types, modules, ga_measurement_id FROM org_settings WHERE id`).
		Scan(&o.OrgName, &o.BrandColor, &o.Currency, &o.Timezone, &o.Address, &o.RequireMFA, &o.EventTypes, &o.Modules, &o.GAMeasurementID)
	if err != nil {
		return nil, err
	}
	if o.Address == nil {
		o.Address = map[string]any{}
	}
	if o.EventTypes == nil {
		o.EventTypes = []string{}
	}
	if o.Modules == nil {
		o.Modules = map[string]bool{}
	}
	return &o, nil
}

func (s *Service) UpdateOrg(ctx context.Context, in OrgSettings) (*OrgSettings, error) {
	if in.Address == nil {
		in.Address = map[string]any{}
	}
	// EventTypes nil = caller omitted it; preserve existing via COALESCE. An
	// explicit empty slice would clear it (though the UI never sends one).
	// Modules nil = caller omitted it; preserve existing via COALESCE. Passing an
	// untyped nil yields SQL NULL (a nil map would encode as jsonb 'null' and
	// clobber). An explicit (possibly empty) map replaces the stored overrides.
	var modulesArg any
	if in.Modules != nil {
		modulesArg = in.Modules
	}
	// ga_measurement_id is set directly (not COALESCE-preserved) so clearing the
	// field intentionally disables analytics. The Settings form always round-trips
	// the full object, so a direct set never clobbers it unintentionally.
	_, err := s.db.Exec(ctx, `UPDATE org_settings SET
		org_name=COALESCE(NULLIF($1,''),org_name), brand_color=COALESCE(NULLIF($2,''),brand_color),
		currency=COALESCE(NULLIF($3,''),currency), timezone=COALESCE(NULLIF($4,''),timezone),
		address=$5, require_mfa=$6, event_types=COALESCE($7, event_types),
		modules=COALESCE($8, modules), ga_measurement_id=$9, updated_at=now() WHERE id`,
		in.OrgName, in.BrandColor, in.Currency, in.Timezone, in.Address, in.RequireMFA, in.EventTypes, modulesArg, in.GAMeasurementID)
	if err != nil {
		return nil, err
	}
	return s.GetOrg(ctx)
}

// ---------- Audit log ----------
type AuditEntry struct {
	Action     string    `json:"action"`
	EntityType string    `json:"entity_type"`
	EntityID   string    `json:"entity_id"`
	Actor      string    `json:"actor"`
	At         time.Time `json:"at"`
}

func (s *Service) AuditLog(ctx context.Context, limit int) ([]AuditEntry, error) {
	if limit <= 0 || limit > 200 {
		limit = 100
	}
	rows, err := s.db.Query(ctx, `SELECT a.action, a.entity_type, a.entity_id,
		COALESCE(u.display_name, u.email, a.actor_kind, 'system'), a.at
		FROM audit_log a LEFT JOIN users u ON u.id=a.actor_id
		ORDER BY a.at DESC LIMIT $1`, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []AuditEntry{}
	for rows.Next() {
		var e AuditEntry
		if err := rows.Scan(&e.Action, &e.EntityType, &e.EntityID, &e.Actor, &e.At); err != nil {
			return nil, err
		}
		out = append(out, e)
	}
	return out, rows.Err()
}
