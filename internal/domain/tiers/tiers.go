// Package tiers implements a donor tier ladder: ordered levels (each a giving
// condition + a target membership type) that a reconciler uses to assign every
// contact the highest level they qualify for — promoting and demoting as their
// giving changes.
package tiers

import (
	"context"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"gitlab.com/gmtech1/opencrm/internal/domain/lists"
	"gitlab.com/gmtech1/opencrm/internal/domain/membership"
)

// ErrNotFound is returned when a ladder/level is missing.
var ErrNotFound = errors.New("tiers: not found")

// Service coordinates tier ladders.
type Service struct {
	db    *pgxpool.Pool
	lists *lists.Service
	ms    *membership.Service
}

// New builds the service.
func New(db *pgxpool.Pool, l *lists.Service, ms *membership.Service) *Service {
	return &Service{db: db, lists: l, ms: ms}
}

// Level is one rung of the ladder.
type Level struct {
	ID                 string         `json:"id"`
	LadderID           string         `json:"ladder_id"`
	Position           int            `json:"position"`
	Name               string         `json:"name"`
	Filter             map[string]any `json:"filter"`
	MembershipTypeID   *string        `json:"membership_type_id,omitempty"`
	MembershipTypeName *string        `json:"membership_type_name,omitempty"`
	IsDefault          bool           `json:"is_default"`
}

// Ladder is an ordered set of levels.
type Ladder struct {
	ID          string    `json:"id"`
	Name        string    `json:"name"`
	Description string    `json:"description"`
	IsActive    bool      `json:"is_active"`
	CreatedAt   time.Time `json:"created_at"`
	Levels      []Level   `json:"levels"`
}

// LevelCount is how many contacts land in a level.
type LevelCount struct {
	LevelID string `json:"level_id"`
	Name    string `json:"name"`
	Count   int    `json:"count"`
}

// Result is the outcome of a reconcile/preview.
type Result struct {
	Changed int          `json:"changed"`
	Counts  []LevelCount `json:"counts"`
}

// ---------- Ladder CRUD ----------

func (s *Service) List(ctx context.Context) ([]Ladder, error) {
	rows, err := s.db.Query(ctx, `SELECT id::text, name, description, is_active, created_at FROM tier_ladders ORDER BY name`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Ladder{}
	for rows.Next() {
		var l Ladder
		if err := rows.Scan(&l.ID, &l.Name, &l.Description, &l.IsActive, &l.CreatedAt); err != nil {
			return nil, err
		}
		l.Levels = []Level{}
		out = append(out, l)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	for i := range out {
		lv, err := s.levels(ctx, out[i].ID)
		if err != nil {
			return nil, err
		}
		out[i].Levels = lv
	}
	return out, nil
}

func (s *Service) Get(ctx context.Context, id string) (*Ladder, error) {
	var l Ladder
	err := s.db.QueryRow(ctx, `SELECT id::text, name, description, is_active, created_at FROM tier_ladders WHERE id=$1`, id).
		Scan(&l.ID, &l.Name, &l.Description, &l.IsActive, &l.CreatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	lv, err := s.levels(ctx, id)
	if err != nil {
		return nil, err
	}
	l.Levels = lv
	return &l, nil
}

func (s *Service) levels(ctx context.Context, ladderID string) ([]Level, error) {
	rows, err := s.db.Query(ctx, `SELECT tl.id::text, tl.ladder_id::text, tl.position, tl.name, tl.filter,
		tl.membership_type_id::text, mt.name, tl.is_default
		FROM tier_levels tl LEFT JOIN membership_types mt ON mt.id=tl.membership_type_id
		WHERE tl.ladder_id=$1 ORDER BY tl.position`, ladderID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Level{}
	for rows.Next() {
		var lv Level
		if err := rows.Scan(&lv.ID, &lv.LadderID, &lv.Position, &lv.Name, &lv.Filter,
			&lv.MembershipTypeID, &lv.MembershipTypeName, &lv.IsDefault); err != nil {
			return nil, err
		}
		if lv.Filter == nil {
			lv.Filter = map[string]any{}
		}
		out = append(out, lv)
	}
	return out, rows.Err()
}

func (s *Service) CreateLadder(ctx context.Context, name, desc string) (*Ladder, error) {
	id := ""
	if err := s.db.QueryRow(ctx, `INSERT INTO tier_ladders (name, description) VALUES ($1,$2) RETURNING id::text`, name, desc).Scan(&id); err != nil {
		return nil, err
	}
	return s.Get(ctx, id)
}

func (s *Service) UpdateLadder(ctx context.Context, id, name, desc string, isActive *bool) (*Ladder, error) {
	ct, err := s.db.Exec(ctx, `UPDATE tier_ladders SET name=COALESCE(NULLIF($2,''),name),
		description=$3, is_active=COALESCE($4,is_active), updated_at=now() WHERE id=$1`, id, name, desc, isActive)
	if err != nil {
		return nil, err
	}
	if ct.RowsAffected() == 0 {
		return nil, ErrNotFound
	}
	return s.Get(ctx, id)
}

func (s *Service) DeleteLadder(ctx context.Context, id string) error {
	ct, err := s.db.Exec(ctx, `DELETE FROM tier_ladders WHERE id=$1`, id)
	if err != nil {
		return err
	}
	if ct.RowsAffected() == 0 {
		return ErrNotFound
	}
	return nil
}

// LevelInput creates/updates a level.
type LevelInput struct {
	Position         int
	Name             string
	Filter           map[string]any
	MembershipTypeID string
	IsDefault        bool
}

func (s *Service) AddLevel(ctx context.Context, ladderID string, in LevelInput) (*Level, error) {
	if in.Filter == nil {
		in.Filter = map[string]any{}
	}
	id := ""
	err := s.db.QueryRow(ctx, `INSERT INTO tier_levels (ladder_id, position, name, filter, membership_type_id, is_default)
		VALUES ($1,$2,$3,$4,NULLIF($5,'')::uuid,$6) RETURNING id::text`,
		ladderID, in.Position, in.Name, in.Filter, in.MembershipTypeID, in.IsDefault).Scan(&id)
	if err != nil {
		return nil, err
	}
	return s.level(ctx, id)
}

func (s *Service) UpdateLevel(ctx context.Context, id string, in LevelInput) (*Level, error) {
	if in.Filter == nil {
		in.Filter = map[string]any{}
	}
	ct, err := s.db.Exec(ctx, `UPDATE tier_levels SET position=$2, name=COALESCE(NULLIF($3,''),name),
		filter=$4, membership_type_id=NULLIF($5,'')::uuid, is_default=$6 WHERE id=$1`,
		id, in.Position, in.Name, in.Filter, in.MembershipTypeID, in.IsDefault)
	if err != nil {
		return nil, err
	}
	if ct.RowsAffected() == 0 {
		return nil, ErrNotFound
	}
	return s.level(ctx, id)
}

// ReorderLevels renumbers a ladder's levels to match the given id order (0-based).
func (s *Service) ReorderLevels(ctx context.Context, ladderID string, ids []string) error {
	for i, id := range ids {
		if _, err := s.db.Exec(ctx, `UPDATE tier_levels SET position=$1 WHERE id=$2 AND ladder_id=$3`, i, id, ladderID); err != nil {
			return err
		}
	}
	return nil
}

func (s *Service) DeleteLevel(ctx context.Context, id string) error {
	ct, err := s.db.Exec(ctx, `DELETE FROM tier_levels WHERE id=$1`, id)
	if err != nil {
		return err
	}
	if ct.RowsAffected() == 0 {
		return ErrNotFound
	}
	return nil
}

func (s *Service) level(ctx context.Context, id string) (*Level, error) {
	var lv Level
	err := s.db.QueryRow(ctx, `SELECT tl.id::text, tl.ladder_id::text, tl.position, tl.name, tl.filter,
		tl.membership_type_id::text, mt.name, tl.is_default
		FROM tier_levels tl LEFT JOIN membership_types mt ON mt.id=tl.membership_type_id WHERE tl.id=$1`, id).
		Scan(&lv.ID, &lv.LadderID, &lv.Position, &lv.Name, &lv.Filter, &lv.MembershipTypeID, &lv.MembershipTypeName, &lv.IsDefault)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrNotFound
	}
	if lv.Filter == nil {
		lv.Filter = map[string]any{}
	}
	return &lv, err
}

// ---------- Reconcile ----------

// evaluate assigns each contact the highest matching level. Contacts already on
// the ladder (holding one of its membership types) but matching no explicit level
// fall to the default/floor level, if any. Non-donors are never assigned.
func (s *Service) evaluate(ctx context.Context, ladder *Ladder) (map[string]*Level, error) {
	assigned := map[string]*Level{}
	levelByID := map[string]*Level{}
	var floor *Level
	var typeIDs []string
	for i := range ladder.Levels {
		lv := &ladder.Levels[i]
		levelByID[lv.ID] = lv
		if lv.IsDefault {
			floor = lv
		}
		if lv.MembershipTypeID != nil {
			typeIDs = append(typeIDs, *lv.MembershipTypeID)
		}
	}
	// Highest-first: levels are ordered by position asc (0 = highest).
	for i := range ladder.Levels {
		lv := &ladder.Levels[i]
		if len(lv.Filter) == 0 { // floor / unconditional levels handled below
			continue
		}
		ids, err := s.lists.MemberIDs(ctx, lv.Filter)
		if err != nil {
			return nil, err
		}
		for _, id := range ids {
			if _, ok := assigned[id]; !ok {
				assigned[id] = lv
			}
		}
	}
	// Floor: on-ladder contacts who matched no explicit level.
	if floor != nil && len(typeIDs) > 0 {
		rows, err := s.db.Query(ctx, `SELECT DISTINCT contact_id::text FROM memberships
			WHERE (end_date IS NULL OR end_date >= current_date)
			  AND COALESCE(status_override,'') NOT IN ('cancelled','superseded')
			  AND type_id = ANY($1::uuid[])`, typeIDs)
		if err != nil {
			return nil, err
		}
		defer rows.Close()
		for rows.Next() {
			var id string
			if rows.Scan(&id) == nil {
				if _, ok := assigned[id]; !ok {
					assigned[id] = floor
				}
			}
		}
	}
	return assigned, nil
}

func counts(ladder *Ladder, assigned map[string]*Level) []LevelCount {
	byLevel := map[string]int{}
	for _, lv := range assigned {
		byLevel[lv.ID]++
	}
	out := []LevelCount{}
	for i := range ladder.Levels {
		lv := ladder.Levels[i]
		out = append(out, LevelCount{LevelID: lv.ID, Name: lv.Name, Count: byLevel[lv.ID]})
	}
	return out
}

// Preview evaluates the ladder without changing any memberships.
func (s *Service) Preview(ctx context.Context, ladderID string) (*Result, error) {
	ladder, err := s.Get(ctx, ladderID)
	if err != nil {
		return nil, err
	}
	assigned, err := s.evaluate(ctx, ladder)
	if err != nil {
		return nil, err
	}
	return &Result{Changed: 0, Counts: counts(ladder, assigned)}, nil
}

// Reconcile evaluates the ladder and sets each contact's membership to their
// assigned level's tier (promote or demote), skipping those already correct.
func (s *Service) Reconcile(ctx context.Context, ladderID string) (*Result, error) {
	ladder, err := s.Get(ctx, ladderID)
	if err != nil {
		return nil, err
	}
	assigned, err := s.evaluate(ctx, ladder)
	if err != nil {
		return nil, err
	}
	var typeIDs []string
	for i := range ladder.Levels {
		if ladder.Levels[i].MembershipTypeID != nil {
			typeIDs = append(typeIDs, *ladder.Levels[i].MembershipTypeID)
		}
	}
	changed := 0
	for id, lv := range assigned {
		if lv.MembershipTypeID == nil {
			continue
		}
		target := *lv.MembershipTypeID
		var cur string
		_ = s.db.QueryRow(ctx, `SELECT type_id::text FROM memberships
			WHERE contact_id=$1 AND (end_date IS NULL OR end_date >= current_date)
			  AND COALESCE(status_override,'') NOT IN ('cancelled','superseded')
			  AND type_id = ANY($2::uuid[]) ORDER BY start_date DESC LIMIT 1`, id, typeIDs).Scan(&cur)
		if cur == target {
			continue // already on the correct tier
		}
		// Scope the swap to this ladder's own types, so unrelated memberships stay.
		if _, err := s.ms.SetTier(ctx, id, target, typeIDs, ""); err != nil {
			continue
		}
		changed++
	}
	return &Result{Changed: changed, Counts: counts(ladder, assigned)}, nil
}

// ReconcileAllActive reconciles every active ladder (used by the periodic job).
func (s *Service) ReconcileAllActive(ctx context.Context) (int, error) {
	rows, err := s.db.Query(ctx, `SELECT id::text FROM tier_ladders WHERE is_active`)
	if err != nil {
		return 0, err
	}
	var ids []string
	for rows.Next() {
		var id string
		if rows.Scan(&id) == nil {
			ids = append(ids, id)
		}
	}
	rows.Close()
	total := 0
	for _, id := range ids {
		r, err := s.Reconcile(ctx, id)
		if err != nil {
			continue
		}
		total += r.Changed
	}
	return total, nil
}
