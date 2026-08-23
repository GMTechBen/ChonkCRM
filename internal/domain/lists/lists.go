// Package lists implements static lists and smart segments. A static list has
// explicit members; a smart segment stores a filter (JSON) evaluated on demand.
package lists

import (
	"context"
	"errors"
	"fmt"
	"strings"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// ErrNotFound is returned when a list does not exist.
var ErrNotFound = errors.New("lists: not found")

// Service provides list/segment operations.
type Service struct{ db *pgxpool.Pool }

// New builds the service.
func New(db *pgxpool.Pool) *Service { return &Service{db: db} }

// List is a static list or smart segment.
type List struct {
	ID          string         `json:"id"`
	Name        string         `json:"name"`
	Description *string        `json:"description,omitempty"`
	Kind        string         `json:"kind"` // static | smart
	Filter      map[string]any `json:"filter"`
	ChapterID   *string        `json:"chapter_id,omitempty"`
	Count       int64          `json:"count"`
}

// Member is a contact returned from a list.
type Member struct {
	ID          string `json:"id"`
	DisplayName string `json:"display_name"`
}

// Create inserts a list. For smart lists, filter drives membership.
func (s *Service) Create(ctx context.Context, name string, desc *string, kind string, filter map[string]any, chapterID *string) (*List, error) {
	if kind == "" {
		kind = "static"
	}
	if kind != "static" && kind != "smart" {
		return nil, fmt.Errorf("invalid list kind %q", kind)
	}
	l := &List{Name: name, Description: desc, Kind: kind, Filter: filter, ChapterID: chapterID}
	if l.Filter == nil {
		l.Filter = map[string]any{}
	}
	err := s.db.QueryRow(ctx,
		`INSERT INTO lists (name, description, kind, filter, chapter_id)
		 VALUES ($1,$2,$3,$4,NULLIF($5,'')::uuid) RETURNING id::text`,
		name, desc, kind, l.Filter, derefStr(chapterID)).Scan(&l.ID)
	if err != nil {
		return nil, err
	}
	if n, cerr := s.count(ctx, l); cerr == nil {
		l.Count = n
	}
	return l, nil
}

// All returns all lists with a live member count.
func (s *Service) All(ctx context.Context) ([]List, error) {
	rows, err := s.db.Query(ctx,
		`SELECT id::text, name, description, kind, filter, chapter_id::text FROM lists ORDER BY name`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var lists []List
	for rows.Next() {
		var l List
		if err := rows.Scan(&l.ID, &l.Name, &l.Description, &l.Kind, &l.Filter, &l.ChapterID); err != nil {
			return nil, err
		}
		lists = append(lists, l)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	for i := range lists {
		n, err := s.count(ctx, &lists[i])
		if err != nil {
			return nil, err
		}
		lists[i].Count = n
	}
	return lists, nil
}

func (s *Service) get(ctx context.Context, id string) (*List, error) {
	var l List
	err := s.db.QueryRow(ctx,
		`SELECT id::text, name, description, kind, filter, chapter_id::text FROM lists WHERE id=$1`, id).
		Scan(&l.ID, &l.Name, &l.Description, &l.Kind, &l.Filter, &l.ChapterID)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrNotFound
	}
	return &l, err
}

// AddMember adds a contact to a static list.
func (s *Service) AddMember(ctx context.Context, listID, contactID string) error {
	_, err := s.db.Exec(ctx,
		`INSERT INTO list_members (list_id, contact_id) VALUES ($1,$2) ON CONFLICT DO NOTHING`,
		listID, contactID)
	return err
}

// RemoveMember removes a contact from a static list.
func (s *Service) RemoveMember(ctx context.Context, listID, contactID string) error {
	_, err := s.db.Exec(ctx, `DELETE FROM list_members WHERE list_id=$1 AND contact_id=$2`, listID, contactID)
	return err
}

// Members returns the contacts in a list (explicit for static, evaluated for smart).
func (s *Service) Members(ctx context.Context, listID string, limit, offset int) ([]Member, error) {
	l, err := s.get(ctx, listID)
	if err != nil {
		return nil, err
	}
	if limit <= 0 || limit > 500 {
		limit = 100
	}
	var q string
	var args []any
	if l.Kind == "static" {
		q = `SELECT c.id::text, c.display_name FROM list_members m
		     JOIN contacts c ON c.id=m.contact_id AND c.deleted_at IS NULL
		     WHERE m.list_id=$1 ORDER BY lower(c.display_name) LIMIT $2 OFFSET $3`
		args = []any{listID, limit, offset}
	} else {
		where, wargs := buildFilter(l.Filter)
		q = `SELECT id::text, display_name FROM contacts WHERE ` + where +
			` ORDER BY lower(display_name) LIMIT $` + itoa(len(wargs)+1) + ` OFFSET $` + itoa(len(wargs)+2)
		args = append(wargs, limit, offset)
	}
	rows, err := s.db.Query(ctx, q, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Member{}
	for rows.Next() {
		var m Member
		if err := rows.Scan(&m.ID, &m.DisplayName); err != nil {
			return nil, err
		}
		out = append(out, m)
	}
	return out, rows.Err()
}

// PreviewCount counts contacts matching an ad-hoc smart filter (no list needed).
func (s *Service) PreviewCount(ctx context.Context, filter map[string]any) (int64, error) {
	where, args := buildFilter(filter)
	var n int64
	err := s.db.QueryRow(ctx, `SELECT count(*) FROM contacts WHERE `+where, args...).Scan(&n)
	return n, err
}

func (s *Service) count(ctx context.Context, l *List) (int64, error) {
	var n int64
	if l.Kind == "static" {
		err := s.db.QueryRow(ctx,
			`SELECT count(*) FROM list_members m JOIN contacts c ON c.id=m.contact_id
			 AND c.deleted_at IS NULL WHERE m.list_id=$1`, l.ID).Scan(&n)
		return n, err
	}
	where, args := buildFilter(l.Filter)
	err := s.db.QueryRow(ctx, `SELECT count(*) FROM contacts WHERE `+where, args...).Scan(&n)
	return n, err
}

// buildFilter converts a smart-segment filter into SQL. Supported keys:
// q (name/email search), chapter_id, tag_id, lifecycle_stage, do_not_email (bool),
// custom (object of exact JSONB matches).
func buildFilter(f map[string]any) (string, []any) {
	where := []string{"deleted_at IS NULL"}
	var args []any
	next := func(v any) string { args = append(args, v); return "$" + itoa(len(args)) }

	if q, ok := f["q"].(string); ok && strings.TrimSpace(q) != "" {
		ph := next(q)
		where = append(where, "(search_tsv @@ plainto_tsquery('simple', "+ph+") OR EXISTS "+
			"(SELECT 1 FROM emails e WHERE e.contact_id=contacts.id AND e.address ILIKE '%'||"+ph+"||'%'))")
	}
	if v, ok := f["chapter_id"].(string); ok && v != "" {
		where = append(where, "primary_chapter_id = "+next(v)+"::uuid")
	}
	if v, ok := f["tag_id"].(string); ok && v != "" {
		where = append(where, "EXISTS (SELECT 1 FROM taggables t WHERE t.entity_type='contact' "+
			"AND t.entity_id=contacts.id AND t.tag_id="+next(v)+"::uuid)")
	}
	if v, ok := f["lifecycle_stage"].(string); ok && v != "" {
		where = append(where, "lifecycle_stage = "+next(v))
	}
	if v, ok := f["do_not_email"].(bool); ok {
		where = append(where, "do_not_email = "+next(v))
	}
	if cf, ok := f["custom"].(map[string]any); ok {
		for k, val := range cf {
			where = append(where, "custom->>"+next(k)+" = "+next(fmt.Sprintf("%v", val)))
		}
	}
	// Volunteer targeting: has a skill, or holds a (non-expired) certification.
	if v, ok := f["has_skill"].(string); ok && v != "" {
		where = append(where, "EXISTS (SELECT 1 FROM contact_skills cs WHERE cs.contact_id=contacts.id "+
			"AND cs.skill_id="+next(v)+"::uuid)")
	}
	if v, ok := f["has_cert"].(string); ok && v != "" {
		where = append(where, "EXISTS (SELECT 1 FROM contact_certifications cc WHERE cc.contact_id=contacts.id "+
			"AND cc.certification_id="+next(v)+"::uuid "+
			"AND (cc.expires_at IS NULL OR cc.expires_at >= current_date))")
	}
	return strings.Join(where, " AND "), args
}

func itoa(n int) string  { return fmt.Sprintf("%d", n) }
func derefStr(s *string) string {
	if s == nil {
		return ""
	}
	return *s
}
