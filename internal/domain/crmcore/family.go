package crmcore

import (
	"context"
	"time"
)

// Family / household registration support for the member portal. A member sees and
// manages the people they are responsible for (children, dependents, spouse) so they
// can register and pay for them. Modeled on contact_relationships where the member is
// the "of" side (contact_a_id) — Parent of / Guardian of / Spouse of.
//
// familyRelationshipTypes are the seeded name_a_b labels a portal member may use.
var familyRelationshipTypes = map[string]bool{
	"Parent of":   true,
	"Guardian of": true,
	"Spouse of":   true,
}

// FamilyMember is one person a member is responsible for, from the member's view.
type FamilyMember struct {
	ContactID    string     `json:"contact_id"`
	FirstName    string     `json:"first_name"`
	LastName     string     `json:"last_name"`
	DisplayName  string     `json:"display_name"`
	BirthDate    *time.Time `json:"birth_date,omitempty"`
	IsMinor      bool       `json:"is_minor"`
	Relationship string     `json:"relationship"` // name_a_b, e.g. "Parent of"
}

// FamilyMemberInput adds a new family member.
type FamilyMemberInput struct {
	FirstName    string     `json:"first_name"`
	LastName     string     `json:"last_name"`
	BirthDate    *time.Time `json:"birth_date,omitempty"`
	IsMinor      bool       `json:"is_minor"`
	Relationship string     `json:"relationship,omitempty"` // defaults to "Parent of"
}

// ListFamily returns the contacts the member is responsible for: active
// contact_relationships where the member is contact_a_id and the type is a family
// type (Parent of / Guardian of / Spouse of).
func (s *Service) ListFamily(ctx context.Context, memberID string) ([]FamilyMember, error) {
	rows, err := s.db.Query(ctx, `
		SELECT c.id::text, c.first_name, c.last_name, c.display_name, c.birth_date, c.is_minor, rt.name_a_b
		FROM contact_relationships r
		JOIN relationship_types rt ON rt.id = r.type_id
		JOIN contacts c ON c.id = r.contact_b_id
		WHERE r.contact_a_id = $1 AND r.is_active
		  AND rt.name_a_b IN ('Parent of','Guardian of','Spouse of')
		ORDER BY c.display_name`, memberID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []FamilyMember{}
	for rows.Next() {
		var m FamilyMember
		if err := rows.Scan(&m.ContactID, &m.FirstName, &m.LastName, &m.DisplayName,
			&m.BirthDate, &m.IsMinor, &m.Relationship); err != nil {
			return nil, err
		}
		out = append(out, m)
	}
	return out, rows.Err()
}

// AddFamilyMember creates a new person contact and links it to the member via an
// active contact_relationship (member = contact_a_id). Relationship must be one of
// the seeded family types (defaults to "Parent of"). Returns the new family member.
func (s *Service) AddFamilyMember(ctx context.Context, memberID string, in FamilyMemberInput) (*FamilyMember, error) {
	rel := in.Relationship
	if rel == "" {
		rel = "Parent of"
	}
	if !familyRelationshipTypes[rel] {
		return nil, &ValidationError{Msg: "relationship must be one of: Parent of, Guardian of, Spouse of"}
	}
	if in.FirstName == "" && in.LastName == "" {
		return nil, &ValidationError{Msg: "first_name or last_name is required"}
	}

	display := in.FirstName
	if display != "" && in.LastName != "" {
		display += " "
	}
	display += in.LastName

	tx, err := s.db.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)

	var typeID string
	if err := tx.QueryRow(ctx,
		`SELECT id::text FROM relationship_types WHERE name_a_b = $1 AND is_active ORDER BY created_at LIMIT 1`, rel).
		Scan(&typeID); err != nil {
		return nil, &ValidationError{Msg: "relationship type not configured: " + rel}
	}

	var contactID string
	if err := tx.QueryRow(ctx,
		`INSERT INTO contacts (kind, first_name, last_name, display_name, birth_date, is_minor, source)
		 VALUES ('person', $1, $2, $3, $4, $5, 'portal') RETURNING id::text`,
		in.FirstName, in.LastName, display, in.BirthDate, in.IsMinor).Scan(&contactID); err != nil {
		return nil, err
	}

	if _, err := tx.Exec(ctx,
		`INSERT INTO contact_relationships (contact_a_id, contact_b_id, type_id, is_active)
		 VALUES ($1, $2, $3, true)`, memberID, contactID, typeID); err != nil {
		return nil, err
	}

	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}

	return &FamilyMember{
		ContactID:    contactID,
		FirstName:    in.FirstName,
		LastName:     in.LastName,
		DisplayName:  display,
		BirthDate:    in.BirthDate,
		IsMinor:      in.IsMinor,
		Relationship: rel,
	}, nil
}

// RemoveFamilyMember deactivates the family relationship between the member and the
// given contact (soft: the contact itself is kept, and prior registrations stay valid).
func (s *Service) RemoveFamilyMember(ctx context.Context, memberID, contactID string) error {
	ct, err := s.db.Exec(ctx, `
		UPDATE contact_relationships
		SET is_active = false, end_date = current_date
		WHERE contact_a_id = $1 AND contact_b_id = $2 AND is_active
		  AND type_id IN (SELECT id FROM relationship_types WHERE name_a_b IN ('Parent of','Guardian of','Spouse of'))`,
		memberID, contactID)
	if err != nil {
		return err
	}
	if ct.RowsAffected() == 0 {
		return ErrNotFound
	}
	return nil
}
