package contact

import (
	"context"
	"fmt"
	"strings"

	"github.com/jackc/pgx/v5/pgxpool"
)

// Service adds validation + derivation on top of the repository.
type Service struct {
	repo *Repo
	db   *pgxpool.Pool
}

// NewService builds the contact service.
func NewService(db *pgxpool.Pool) *Service {
	return &Service{repo: NewRepo(db), db: db}
}

// ValidationError signals bad input (mapped to HTTP 422 by the handler).
type ValidationError struct{ Msg string }

func (e *ValidationError) Error() string { return e.Msg }

func invalid(format string, a ...any) error { return &ValidationError{Msg: fmt.Sprintf(format, a...)} }

// Create validates and inserts a contact.
func (s *Service) Create(ctx context.Context, in Input) (*Contact, error) {
	if err := s.validateCustom(ctx, in.Custom, true); err != nil {
		return nil, err
	}
	name := deriveDisplayName(in, "")
	if name == "" {
		return nil, invalid("a name is required (first/last, org_name, or display_name)")
	}
	return s.repo.Create(ctx, in, name, in.Custom)
}

// Update validates and applies a partial update.
func (s *Service) Update(ctx context.Context, id string, in Input) (*Contact, error) {
	if in.Custom != nil {
		if err := s.validateCustom(ctx, in.Custom, false); err != nil {
			return nil, err
		}
	}
	var namePtr *string
	if in.DisplayName != nil || in.FirstName != nil || in.LastName != nil || in.OrgName != nil {
		existing, err := s.repo.Get(ctx, id)
		if err != nil {
			return nil, err
		}
		name := deriveDisplayName(in, existing.merged())
		namePtr = &name
	}
	return s.repo.Update(ctx, id, in, namePtr, in.Custom)
}

// Get returns a contact.
func (s *Service) Get(ctx context.Context, id string) (*Contact, error) { return s.repo.Get(ctx, id) }

// SoftDelete removes a contact.
func (s *Service) SoftDelete(ctx context.Context, id string) error { return s.repo.SoftDelete(ctx, id) }

// Search lists contacts.
func (s *Service) Search(ctx context.Context, p SearchParams) (*SearchResult, error) {
	return s.repo.Search(ctx, p)
}

// FindOrCreateByEmail returns the id of the contact owning the email, creating a
// new person contact (with the email + optional name/chapter) if none exists.
// Used by public/guest donation flows.
func (s *Service) FindOrCreateByEmail(ctx context.Context, email, first, last, chapterID string) (string, error) {
	var id string
	err := s.db.QueryRow(ctx,
		`SELECT c.id::text FROM emails e JOIN contacts c ON c.id=e.contact_id
		 WHERE lower(e.address)=lower($1) AND c.deleted_at IS NULL
		 ORDER BY c.created_at LIMIT 1`, email).Scan(&id)
	if err == nil {
		return id, nil
	}
	in := Input{Kind: "person", Source: strPtr("public"),
		Emails: &[]Email{{Address: email, IsPrimary: true}}}
	if first != "" {
		in.FirstName = &first
	}
	if last != "" {
		in.LastName = &last
	}
	if first == "" && last == "" {
		in.DisplayName = &email // guest donors often provide only an email
	}
	if chapterID != "" {
		in.PrimaryChapterID = &chapterID
	}
	c, err := s.Create(ctx, in)
	if err != nil {
		return "", err
	}
	return c.ID, nil
}

// FindOrCreateByPhone returns the id of the contact owning the phone number,
// creating a new person contact if none exists. Used by text-to-give (SMS), where
// the sender's number is the only identifier.
func (s *Service) FindOrCreateByPhone(ctx context.Context, phone, first, last string) (string, error) {
	var id string
	err := s.db.QueryRow(ctx,
		`SELECT c.id::text FROM phones p JOIN contacts c ON c.id=p.contact_id
		 WHERE p.number_e164=$1 AND c.deleted_at IS NULL
		 ORDER BY c.created_at LIMIT 1`, phone).Scan(&id)
	if err == nil {
		return id, nil
	}
	in := Input{Kind: "person", Source: strPtr("sms"),
		Phones: &[]Phone{{NumberE164: phone, IsPrimary: true}}}
	if first != "" {
		in.FirstName = &first
	}
	if last != "" {
		in.LastName = &last
	}
	if first == "" && last == "" {
		in.DisplayName = &phone
	}
	c, err := s.Create(ctx, in)
	if err != nil {
		return "", err
	}
	return c.ID, nil
}

func strPtr(s string) *string { return &s }

type fieldDef struct {
	dataType string
	required bool
	options  []string
}

func (s *Service) loadDefs(ctx context.Context) (map[string]fieldDef, error) {
	rows, err := s.db.Query(ctx,
		`SELECT key, data_type, is_required, options FROM custom_field_defs
		 WHERE entity_type='contact' AND is_active`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	defs := map[string]fieldDef{}
	for rows.Next() {
		var key, dt string
		var req bool
		var opts []string
		if err := rows.Scan(&key, &dt, &req, &opts); err != nil {
			return nil, err
		}
		defs[key] = fieldDef{dataType: dt, required: req, options: opts}
	}
	return defs, rows.Err()
}

func (s *Service) validateCustom(ctx context.Context, custom map[string]any, checkRequired bool) error {
	defs, err := s.loadDefs(ctx)
	if err != nil {
		return err
	}
	for k := range custom {
		if _, ok := defs[k]; !ok {
			return invalid("unknown custom field %q", k)
		}
	}
	for key, def := range defs {
		v, present := custom[key]
		if !present {
			if checkRequired && def.required {
				return invalid("custom field %q is required", key)
			}
			continue
		}
		if err := checkType(key, def, v); err != nil {
			return err
		}
	}
	return nil
}

func checkType(key string, def fieldDef, v any) error {
	switch def.dataType {
	case "string", "date":
		if _, ok := v.(string); !ok {
			return invalid("custom field %q must be a string", key)
		}
	case "int", "float", "money":
		if _, ok := v.(float64); !ok { // JSON numbers decode to float64
			return invalid("custom field %q must be a number", key)
		}
	case "bool":
		if _, ok := v.(bool); !ok {
			return invalid("custom field %q must be a boolean", key)
		}
	case "select":
		sv, ok := v.(string)
		if !ok || !contains(def.options, sv) {
			return invalid("custom field %q must be one of: %s", key, strings.Join(def.options, ", "))
		}
	case "multiselect":
		arr, ok := v.([]any)
		if !ok {
			return invalid("custom field %q must be an array", key)
		}
		for _, e := range arr {
			sv, ok := e.(string)
			if !ok || !contains(def.options, sv) {
				return invalid("custom field %q values must be among: %s", key, strings.Join(def.options, ", "))
			}
		}
	}
	return nil
}

func contains(list []string, s string) bool {
	for _, x := range list {
		if x == s {
			return true
		}
	}
	return false
}

// merged returns a compact representation of the existing name for derivation.
func (c *Contact) merged() string { return c.DisplayName }

func deriveDisplayName(in Input, fallback string) string {
	if in.DisplayName != nil && strings.TrimSpace(*in.DisplayName) != "" {
		return strings.TrimSpace(*in.DisplayName)
	}
	if strings.EqualFold(in.Kind, "organization") && in.OrgName != nil {
		return strings.TrimSpace(*in.OrgName)
	}
	first := strings.TrimSpace(deref(in.FirstName))
	last := strings.TrimSpace(deref(in.LastName))
	if n := strings.TrimSpace(first + " " + last); n != "" {
		return n
	}
	if in.OrgName != nil && strings.TrimSpace(*in.OrgName) != "" {
		return strings.TrimSpace(*in.OrgName)
	}
	return fallback
}
