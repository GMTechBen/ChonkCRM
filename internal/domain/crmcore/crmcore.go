// Package crmcore implements the supporting CRM entities that hang off contacts:
// tags, notes, the activity timeline, and relationships.
package crmcore

import (
	"context"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// ErrNotFound is returned when a record does not exist.
var ErrNotFound = errors.New("crmcore: not found")

// ValidationError signals bad input (HTTP 422).
type ValidationError struct{ Msg string }

func (e *ValidationError) Error() string { return e.Msg }

// Service provides data access for tags/notes/activities/relationships.
type Service struct{ db *pgxpool.Pool }

// New builds the service.
func New(db *pgxpool.Pool) *Service { return &Service{db: db} }

// ---------- Tags ----------

// Tag is a hierarchical label.
type Tag struct {
	ID       string  `json:"id"`
	Name     string  `json:"name"`
	Label    string  `json:"label"`
	ParentID *string `json:"parent_id,omitempty"`
	Color    *string `json:"color,omitempty"`
	UsedFor  string  `json:"used_for"`
}

// CreateTag inserts a tag.
func (s *Service) CreateTag(ctx context.Context, name, label string, parentID, color *string, usedFor string) (*Tag, error) {
	if usedFor == "" {
		usedFor = "contact"
	}
	t := &Tag{Name: name, Label: label, ParentID: parentID, Color: color, UsedFor: usedFor}
	err := s.db.QueryRow(ctx,
		`INSERT INTO tags (name, label, parent_id, color, used_for)
		 VALUES ($1,$2,NULLIF($3,'')::uuid,$4,$5) RETURNING id::text`,
		name, label, deref(parentID), color, usedFor).Scan(&t.ID)
	return t, err
}

// UpdateTag renames/recolors a tag. Empty label is rejected.
func (s *Service) UpdateTag(ctx context.Context, id, label string, color *string, usedFor string) (*Tag, error) {
	if label == "" {
		return nil, errors.New("label is required")
	}
	ct, err := s.db.Exec(ctx,
		`UPDATE tags SET label=$1, color=$2, used_for=COALESCE(NULLIF($3,''), used_for) WHERE id=$4`,
		label, color, usedFor, id)
	if err != nil {
		return nil, err
	}
	if ct.RowsAffected() == 0 {
		return nil, ErrNotFound
	}
	var t Tag
	err = s.db.QueryRow(ctx, `SELECT id::text, name, label, parent_id::text, color, used_for FROM tags WHERE id=$1`, id).
		Scan(&t.ID, &t.Name, &t.Label, &t.ParentID, &t.Color, &t.UsedFor)
	return &t, err
}

// ListTags returns all active tags.
func (s *Service) ListTags(ctx context.Context) ([]Tag, error) {
	rows, err := s.db.Query(ctx,
		`SELECT id::text, name, label, parent_id::text, color, used_for
		 FROM tags WHERE is_active ORDER BY label`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Tag{}
	for rows.Next() {
		var t Tag
		if err := rows.Scan(&t.ID, &t.Name, &t.Label, &t.ParentID, &t.Color, &t.UsedFor); err != nil {
			return nil, err
		}
		out = append(out, t)
	}
	return out, rows.Err()
}

// AttachTag links a tag to an entity (idempotent).
func (s *Service) AttachTag(ctx context.Context, tagID, entityType, entityID string) error {
	_, err := s.db.Exec(ctx,
		`INSERT INTO taggables (tag_id, entity_type, entity_id) VALUES ($1,$2,$3)
		 ON CONFLICT DO NOTHING`, tagID, entityType, entityID)
	return err
}

// DetachTag unlinks a tag from an entity.
func (s *Service) DetachTag(ctx context.Context, tagID, entityType, entityID string) error {
	_, err := s.db.Exec(ctx,
		`DELETE FROM taggables WHERE tag_id=$1 AND entity_type=$2 AND entity_id=$3`,
		tagID, entityType, entityID)
	return err
}

// ---------- Notes ----------

// Note is a polymorphic note.
type Note struct {
	ID         string    `json:"id"`
	EntityType string    `json:"entity_type"`
	EntityID   string    `json:"entity_id"`
	Subject    *string   `json:"subject,omitempty"`
	Body       string    `json:"body"`
	AuthorID   *string   `json:"author_id,omitempty"`
	CreatedAt  time.Time `json:"created_at"`
}

// CreateNote inserts a note.
func (s *Service) CreateNote(ctx context.Context, entityType, entityID string, subject *string, body string, authorID *string) (*Note, error) {
	n := &Note{EntityType: entityType, EntityID: entityID, Subject: subject, Body: body, AuthorID: authorID}
	err := s.db.QueryRow(ctx,
		`INSERT INTO notes (entity_type, entity_id, subject, body, author_id)
		 VALUES ($1,$2,$3,$4,NULLIF($5,'')::uuid) RETURNING id::text, created_at`,
		entityType, entityID, subject, body, deref(authorID)).Scan(&n.ID, &n.CreatedAt)
	return n, err
}

// ListNotes returns notes for an entity, newest first.
func (s *Service) ListNotes(ctx context.Context, entityType, entityID string) ([]Note, error) {
	rows, err := s.db.Query(ctx,
		`SELECT id::text, entity_type, entity_id::text, subject, body, author_id::text, created_at
		 FROM notes WHERE entity_type=$1 AND entity_id=$2 ORDER BY created_at DESC`,
		entityType, entityID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Note{}
	for rows.Next() {
		var n Note
		if err := rows.Scan(&n.ID, &n.EntityType, &n.EntityID, &n.Subject, &n.Body, &n.AuthorID, &n.CreatedAt); err != nil {
			return nil, err
		}
		out = append(out, n)
	}
	return out, rows.Err()
}

// DeleteNote removes a note.
func (s *Service) DeleteNote(ctx context.Context, id string) error {
	ct, err := s.db.Exec(ctx, `DELETE FROM notes WHERE id=$1`, id)
	if err != nil {
		return err
	}
	if ct.RowsAffected() == 0 {
		return ErrNotFound
	}
	return nil
}

// ---------- Activities ----------

// Activity is a timeline entry.
type Activity struct {
	ID         string    `json:"id"`
	ContactID  string    `json:"contact_id"`
	Type       string    `json:"type"`
	Subject    *string   `json:"subject,omitempty"`
	Body       *string   `json:"body,omitempty"`
	Direction  *string   `json:"direction,omitempty"`
	Medium     *string   `json:"medium,omitempty"`
	OccurredAt time.Time `json:"occurred_at"`
	CreatedBy  *string   `json:"created_by,omitempty"`
}

// CreateActivity logs a timeline entry.
func (s *Service) CreateActivity(ctx context.Context, a Activity) (*Activity, error) {
	if a.OccurredAt.IsZero() {
		a.OccurredAt = time.Now()
	}
	err := s.db.QueryRow(ctx,
		`INSERT INTO activities (contact_id, type, subject, body, direction, medium, occurred_at, created_by)
		 VALUES ($1,$2,$3,$4,$5,$6,$7,NULLIF($8,'')::uuid)
		 RETURNING id::text`,
		a.ContactID, a.Type, a.Subject, a.Body, a.Direction, a.Medium, a.OccurredAt, deref(a.CreatedBy)).Scan(&a.ID)
	return &a, err
}

// ListActivities returns a contact's timeline, newest first.
func (s *Service) ListActivities(ctx context.Context, contactID string) ([]Activity, error) {
	rows, err := s.db.Query(ctx,
		`SELECT id::text, contact_id::text, type, subject, body, direction, medium, occurred_at, created_by::text
		 FROM activities WHERE contact_id=$1 ORDER BY occurred_at DESC LIMIT 200`, contactID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Activity{}
	for rows.Next() {
		var a Activity
		if err := rows.Scan(&a.ID, &a.ContactID, &a.Type, &a.Subject, &a.Body, &a.Direction,
			&a.Medium, &a.OccurredAt, &a.CreatedBy); err != nil {
			return nil, err
		}
		out = append(out, a)
	}
	return out, rows.Err()
}

// RecentActivity is a timeline entry enriched with the contact's name, for the
// global dashboard feed.
type RecentActivity struct {
	ID          string    `json:"id"`
	ContactID   string    `json:"contact_id"`
	ContactName string    `json:"contact_name"`
	Type        string    `json:"type"`
	Subject     *string   `json:"subject,omitempty"`
	OccurredAt  time.Time `json:"occurred_at"`
}

// RecentActivities returns the most recent activity across all contacts.
func (s *Service) RecentActivities(ctx context.Context, limit int) ([]RecentActivity, error) {
	if limit <= 0 || limit > 100 {
		limit = 20
	}
	rows, err := s.db.Query(ctx,
		`SELECT a.id::text, a.contact_id::text, c.display_name, a.type, a.subject, a.occurred_at
		 FROM activities a JOIN contacts c ON c.id = a.contact_id
		 WHERE c.deleted_at IS NULL
		 ORDER BY a.occurred_at DESC LIMIT $1`, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []RecentActivity{}
	for rows.Next() {
		var a RecentActivity
		if err := rows.Scan(&a.ID, &a.ContactID, &a.ContactName, &a.Type, &a.Subject, &a.OccurredAt); err != nil {
			return nil, err
		}
		out = append(out, a)
	}
	return out, rows.Err()
}

// ---------- Relationships ----------

// RelationshipType defines a directed relationship label pair.
type RelationshipType struct {
	ID      string `json:"id"`
	NameAB  string `json:"name_a_b"`
	NameBA  string `json:"name_b_a"`
	IsActive bool  `json:"is_active"`
}

// CreateRelationshipType inserts a relationship type.
func (s *Service) CreateRelationshipType(ctx context.Context, ab, ba string) (*RelationshipType, error) {
	rt := &RelationshipType{NameAB: ab, NameBA: ba, IsActive: true}
	err := s.db.QueryRow(ctx,
		`INSERT INTO relationship_types (name_a_b, name_b_a) VALUES ($1,$2) RETURNING id::text`,
		ab, ba).Scan(&rt.ID)
	return rt, err
}

// UpdateRelationshipType renames the directed label pair and toggles active.
func (s *Service) UpdateRelationshipType(ctx context.Context, id, ab, ba string, active bool) (*RelationshipType, error) {
	if ab == "" || ba == "" {
		return nil, errors.New("both direction labels are required")
	}
	ct, err := s.db.Exec(ctx,
		`UPDATE relationship_types SET name_a_b=$1, name_b_a=$2, is_active=$3 WHERE id=$4`, ab, ba, active, id)
	if err != nil {
		return nil, err
	}
	if ct.RowsAffected() == 0 {
		return nil, ErrNotFound
	}
	return &RelationshipType{ID: id, NameAB: ab, NameBA: ba, IsActive: active}, nil
}

// ListRelationshipTypes lists active types.
func (s *Service) ListRelationshipTypes(ctx context.Context) ([]RelationshipType, error) {
	rows, err := s.db.Query(ctx,
		`SELECT id::text, name_a_b, name_b_a, is_active FROM relationship_types WHERE is_active ORDER BY name_a_b`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []RelationshipType{}
	for rows.Next() {
		var rt RelationshipType
		if err := rows.Scan(&rt.ID, &rt.NameAB, &rt.NameBA, &rt.IsActive); err != nil {
			return nil, err
		}
		out = append(out, rt)
	}
	return out, rows.Err()
}

// CreateRelationship links two contacts with a type.
func (s *Service) CreateRelationship(ctx context.Context, aID, bID, typeID string, description *string) (string, error) {
	var id string
	err := s.db.QueryRow(ctx,
		`INSERT INTO contact_relationships (contact_a_id, contact_b_id, type_id, description)
		 VALUES ($1,$2,$3,$4) RETURNING id::text`,
		aID, bID, typeID, description).Scan(&id)
	return id, err
}

// RelationshipView is a relationship as seen from one contact's perspective.
type RelationshipView struct {
	ID             string `json:"id"`
	OtherContactID string `json:"other_contact_id"`
	OtherName      string `json:"other_name"`
	Role           string `json:"role"`
	IsActive       bool   `json:"is_active"`
}

// ListRelationships returns relationships involving the contact, with the correct
// directional label and the other party resolved.
func (s *Service) ListRelationships(ctx context.Context, contactID string) ([]RelationshipView, error) {
	rows, err := s.db.Query(ctx, `
		SELECT r.id::text,
		       CASE WHEN r.contact_a_id=$1 THEN r.contact_b_id ELSE r.contact_a_id END::text,
		       CASE WHEN r.contact_a_id=$1 THEN cb.display_name ELSE ca.display_name END,
		       CASE WHEN r.contact_a_id=$1 THEN rt.name_a_b ELSE rt.name_b_a END,
		       r.is_active
		FROM contact_relationships r
		JOIN relationship_types rt ON rt.id=r.type_id
		JOIN contacts ca ON ca.id=r.contact_a_id
		JOIN contacts cb ON cb.id=r.contact_b_id
		WHERE r.contact_a_id=$1 OR r.contact_b_id=$1
		ORDER BY r.created_at DESC`, contactID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []RelationshipView{}
	for rows.Next() {
		var v RelationshipView
		if err := rows.Scan(&v.ID, &v.OtherContactID, &v.OtherName, &v.Role, &v.IsActive); err != nil {
			return nil, err
		}
		out = append(out, v)
	}
	return out, rows.Err()
}

// DeleteRelationship removes a relationship.
func (s *Service) DeleteRelationship(ctx context.Context, id string) error {
	ct, err := s.db.Exec(ctx, `DELETE FROM contact_relationships WHERE id=$1`, id)
	if err != nil {
		return err
	}
	if ct.RowsAffected() == 0 {
		return ErrNotFound
	}
	return nil
}

func deref(s *string) string {
	if s == nil {
		return ""
	}
	return *s
}

// ScanErr helps route handlers distinguish not-found.
func IsNoRows(err error) bool { return errors.Is(err, pgx.ErrNoRows) }
