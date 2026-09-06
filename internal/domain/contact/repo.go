package contact

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// ErrNotFound is returned when a contact does not exist (or is soft-deleted).
var ErrNotFound = errors.New("contact: not found")

// Repo is the contact data access layer (hand-written pgx for dynamic queries).
type Repo struct{ db *pgxpool.Pool }

// NewRepo builds a Repo.
func NewRepo(db *pgxpool.Pool) *Repo { return &Repo{db: db} }

const contactCols = `id::text, kind, first_name, last_name, org_name, display_name,
	lifecycle_stage, source, to_char(birth_date,'YYYY-MM-DD'), is_minor, is_deceased,
	do_not_email, do_not_phone, do_not_sms,
	preferred_channel, primary_chapter_id::text, custom, created_at, updated_at`

func scanContact(row pgx.Row) (*Contact, error) {
	var c Contact
	var customRaw []byte
	if err := row.Scan(&c.ID, &c.Kind, &c.FirstName, &c.LastName, &c.OrgName, &c.DisplayName,
		&c.LifecycleStage, &c.Source, &c.BirthDate, &c.IsMinor, &c.IsDeceased, &c.DoNotEmail, &c.DoNotPhone, &c.DoNotSMS,
		&c.PreferredChannel, &c.PrimaryChapterID, &customRaw, &c.CreatedAt, &c.UpdatedAt); err != nil {
		return nil, err
	}
	c.Custom = map[string]any{}
	if len(customRaw) > 0 {
		_ = json.Unmarshal(customRaw, &c.Custom)
	}
	return &c, nil
}

// Create inserts a contact plus its comms and tag links in a transaction.
func (r *Repo) Create(ctx context.Context, in Input, displayName string, custom map[string]any) (*Contact, error) {
	tx, err := r.db.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)

	customJSON, _ := json.Marshal(orEmpty(custom))
	var id string
	err = tx.QueryRow(ctx, `INSERT INTO contacts
		(kind, first_name, last_name, org_name, display_name, lifecycle_stage, source, birth_date, is_deceased,
		 preferred_channel, primary_chapter_id, do_not_email, do_not_phone, do_not_sms, custom)
		VALUES ($1,$2,$3,$4,$5,$6,$7,NULLIF($8,'')::date,$9,$10,NULLIF($11,'')::uuid,$12,$13,$14,$15)
		RETURNING id::text`,
		nz(in.Kind, "person"), in.FirstName, in.LastName, in.OrgName, displayName,
		in.LifecycleStage, in.Source, deref(in.BirthDate), derefBool(in.IsDeceased),
		in.PreferredChannel, deref(in.PrimaryChapterID),
		derefBool(in.DoNotEmail), derefBool(in.DoNotPhone), derefBool(in.DoNotSMS), customJSON).Scan(&id)
	if err != nil {
		return nil, err
	}

	if in.Emails != nil {
		if err := replaceEmails(ctx, tx, id, *in.Emails); err != nil {
			return nil, err
		}
	}
	if in.Phones != nil {
		if err := replacePhones(ctx, tx, id, *in.Phones); err != nil {
			return nil, err
		}
	}
	if in.Addresses != nil {
		if err := replaceAddresses(ctx, tx, id, *in.Addresses); err != nil {
			return nil, err
		}
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}
	return r.Get(ctx, id)
}

// Get returns a contact with its comms and tags.
func (r *Repo) Get(ctx context.Context, id string) (*Contact, error) {
	c, err := scanContact(r.db.QueryRow(ctx,
		`SELECT `+contactCols+` FROM contacts WHERE id=$1 AND deleted_at IS NULL`, id))
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	if err := r.loadRelated(ctx, c); err != nil {
		return nil, err
	}
	return c, nil
}

func (r *Repo) loadRelated(ctx context.Context, c *Contact) error {
	rows, err := r.db.Query(ctx,
		`SELECT id::text, address, coalesce(type,''), is_primary, is_bulk_ok, on_hold
		 FROM emails WHERE contact_id=$1 ORDER BY is_primary DESC`, c.ID)
	if err != nil {
		return err
	}
	for rows.Next() {
		var e Email
		var bulkOK bool
		if err := rows.Scan(&e.ID, &e.Address, &e.Type, &e.IsPrimary, &bulkOK, &e.OnHold); err != nil {
			rows.Close()
			return err
		}
		e.IsBulkOK = &bulkOK
		c.Emails = append(c.Emails, e)
	}
	rows.Close()

	rows, err = r.db.Query(ctx,
		`SELECT id::text, number_e164, coalesce(type,''), is_primary, sms_ok
		 FROM phones WHERE contact_id=$1 ORDER BY is_primary DESC`, c.ID)
	if err != nil {
		return err
	}
	for rows.Next() {
		var p Phone
		if err := rows.Scan(&p.ID, &p.NumberE164, &p.Type, &p.IsPrimary, &p.SMSOK); err != nil {
			rows.Close()
			return err
		}
		c.Phones = append(c.Phones, p)
	}
	rows.Close()

	rows, err = r.db.Query(ctx,
		`SELECT id::text, coalesce(type,''), coalesce(line1,''), coalesce(line2,''), coalesce(city,''),
		        coalesce(region,''), coalesce(postal_code,''), coalesce(country,''), is_primary
		 FROM addresses WHERE contact_id=$1 ORDER BY is_primary DESC`, c.ID)
	if err != nil {
		return err
	}
	for rows.Next() {
		var a Address
		if err := rows.Scan(&a.ID, &a.Type, &a.Line1, &a.Line2, &a.City, &a.Region,
			&a.PostalCode, &a.Country, &a.IsPrimary); err != nil {
			rows.Close()
			return err
		}
		c.Addresses = append(c.Addresses, a)
	}
	rows.Close()

	rows, err = r.db.Query(ctx,
		`SELECT tag_id::text FROM taggables WHERE entity_type='contact' AND entity_id=$1`, c.ID)
	if err != nil {
		return err
	}
	for rows.Next() {
		var t string
		if err := rows.Scan(&t); err != nil {
			rows.Close()
			return err
		}
		c.TagIDs = append(c.TagIDs, t)
	}
	rows.Close()
	return nil
}

// Update applies a partial update; comms arrays, when present, fully replace.
func (r *Repo) Update(ctx context.Context, id string, in Input, displayName *string, custom map[string]any) (*Contact, error) {
	tx, err := r.db.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)

	sets := []string{"updated_at = now()"}
	args := []any{}
	add := func(expr string, val any) {
		args = append(args, val)
		sets = append(sets, fmt.Sprintf("%s = $%d", expr, len(args)))
	}
	if in.Kind != "" {
		add("kind", in.Kind)
	}
	if in.FirstName != nil {
		add("first_name", *in.FirstName)
	}
	if in.LastName != nil {
		add("last_name", *in.LastName)
	}
	if in.OrgName != nil {
		add("org_name", *in.OrgName)
	}
	if displayName != nil {
		add("display_name", *displayName)
	}
	if in.LifecycleStage != nil {
		add("lifecycle_stage", *in.LifecycleStage)
	}
	if in.Source != nil {
		add("source", *in.Source)
	}
	if in.BirthDate != nil {
		if *in.BirthDate == "" {
			sets = append(sets, "birth_date = NULL")
		} else {
			args = append(args, *in.BirthDate)
			sets = append(sets, fmt.Sprintf("birth_date = $%d::date", len(args)))
		}
	}
	if in.IsDeceased != nil {
		add("is_deceased", *in.IsDeceased)
	}
	if in.PreferredChannel != nil {
		add("preferred_channel", *in.PreferredChannel)
	}
	if in.PrimaryChapterID != nil {
		args = append(args, *in.PrimaryChapterID)
		sets = append(sets, fmt.Sprintf("primary_chapter_id = NULLIF($%d,'')::uuid", len(args)))
	}
	if in.DoNotEmail != nil {
		add("do_not_email", *in.DoNotEmail)
	}
	if in.DoNotPhone != nil {
		add("do_not_phone", *in.DoNotPhone)
	}
	if in.DoNotSMS != nil {
		add("do_not_sms", *in.DoNotSMS)
	}
	if custom != nil {
		cj, _ := json.Marshal(custom)
		add("custom", cj)
	}

	args = append(args, id)
	q := fmt.Sprintf(`UPDATE contacts SET %s WHERE id=$%d AND deleted_at IS NULL`,
		strings.Join(sets, ", "), len(args))
	ct, err := tx.Exec(ctx, q, args...)
	if err != nil {
		return nil, err
	}
	if ct.RowsAffected() == 0 {
		return nil, ErrNotFound
	}

	if in.Emails != nil {
		if err := replaceEmails(ctx, tx, id, *in.Emails); err != nil {
			return nil, err
		}
	}
	if in.Phones != nil {
		if err := replacePhones(ctx, tx, id, *in.Phones); err != nil {
			return nil, err
		}
	}
	if in.Addresses != nil {
		if err := replaceAddresses(ctx, tx, id, *in.Addresses); err != nil {
			return nil, err
		}
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}
	return r.Get(ctx, id)
}

// SoftDelete marks a contact deleted.
func (r *Repo) SoftDelete(ctx context.Context, id string) error {
	ct, err := r.db.Exec(ctx,
		`UPDATE contacts SET deleted_at=now(), updated_at=now() WHERE id=$1 AND deleted_at IS NULL`, id)
	if err != nil {
		return err
	}
	if ct.RowsAffected() == 0 {
		return ErrNotFound
	}
	return nil
}

// Search runs a filtered, paginated contact search.
func (r *Repo) Search(ctx context.Context, p SearchParams) (*SearchResult, error) {
	where := []string{"deleted_at IS NULL"}
	args := []any{}
	next := func(v any) string { args = append(args, v); return fmt.Sprintf("$%d", len(args)) }

	if q := strings.TrimSpace(p.Query); q != "" {
		ph := next(q)
		where = append(where, fmt.Sprintf(
			"(search_tsv @@ plainto_tsquery('simple', %s) OR EXISTS "+
				"(SELECT 1 FROM emails e WHERE e.contact_id=contacts.id AND e.address ILIKE '%%'||%s||'%%'))",
			ph, ph))
	}
	if p.ChapterID != "" {
		where = append(where, "primary_chapter_id = "+next(p.ChapterID)+"::uuid")
	} else if len(p.ChapterScopes) > 0 {
		where = append(where, "primary_chapter_id = ANY("+next(p.ChapterScopes)+"::uuid[])")
	}
	if p.TagID != "" {
		where = append(where, "EXISTS (SELECT 1 FROM taggables t WHERE t.entity_type='contact' "+
			"AND t.entity_id=contacts.id AND t.tag_id="+next(p.TagID)+"::uuid)")
	}
	whereSQL := strings.Join(where, " AND ")

	var total int64
	if err := r.db.QueryRow(ctx, "SELECT count(*) FROM contacts WHERE "+whereSQL, args...).Scan(&total); err != nil {
		return nil, err
	}

	limit := p.Limit
	if limit <= 0 || limit > 200 {
		limit = 50
	}
	lph := next(limit)
	oph := next(p.Offset)
	rows, err := r.db.Query(ctx,
		"SELECT "+contactCols+" FROM contacts WHERE "+whereSQL+
			" ORDER BY lower(display_name) LIMIT "+lph+" OFFSET "+oph, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := &SearchResult{Total: total, Limit: limit, Offset: p.Offset, Contacts: []Contact{}}
	for rows.Next() {
		c, err := scanContact(rows)
		if err != nil {
			return nil, err
		}
		out.Contacts = append(out.Contacts, *c)
	}
	return out, rows.Err()
}

// --- comms replace helpers ---

func replaceEmails(ctx context.Context, tx pgx.Tx, id string, items []Email) error {
	if _, err := tx.Exec(ctx, `DELETE FROM emails WHERE contact_id=$1`, id); err != nil {
		return err
	}
	for _, e := range items {
		bulkOK := true // default true unless explicitly disabled
		if e.IsBulkOK != nil {
			bulkOK = *e.IsBulkOK
		}
		if _, err := tx.Exec(ctx,
			`INSERT INTO emails (contact_id, address, type, is_primary, is_bulk_ok, on_hold)
			 VALUES ($1,$2,NULLIF($3,''),$4,$5,$6)`,
			id, e.Address, e.Type, e.IsPrimary, bulkOK, e.OnHold); err != nil {
			return err
		}
	}
	return nil
}

func replacePhones(ctx context.Context, tx pgx.Tx, id string, items []Phone) error {
	if _, err := tx.Exec(ctx, `DELETE FROM phones WHERE contact_id=$1`, id); err != nil {
		return err
	}
	for _, p := range items {
		if _, err := tx.Exec(ctx,
			`INSERT INTO phones (contact_id, number_e164, type, is_primary, sms_ok)
			 VALUES ($1,$2,NULLIF($3,''),$4,$5)`,
			id, p.NumberE164, p.Type, p.IsPrimary, p.SMSOK); err != nil {
			return err
		}
	}
	return nil
}

func replaceAddresses(ctx context.Context, tx pgx.Tx, id string, items []Address) error {
	if _, err := tx.Exec(ctx, `DELETE FROM addresses WHERE contact_id=$1`, id); err != nil {
		return err
	}
	for _, a := range items {
		country := a.Country
		if country == "" {
			country = "US"
		}
		if _, err := tx.Exec(ctx,
			`INSERT INTO addresses (contact_id, type, line1, line2, city, region, postal_code, country, is_primary)
			 VALUES ($1,NULLIF($2,''),NULLIF($3,''),NULLIF($4,''),NULLIF($5,''),NULLIF($6,''),NULLIF($7,''),$8,$9)`,
			id, a.Type, a.Line1, a.Line2, a.City, a.Region, a.PostalCode, country, a.IsPrimary); err != nil {
			return err
		}
	}
	return nil
}

func nz(s, def string) string {
	if s == "" {
		return def
	}
	return s
}
func deref(s *string) string {
	if s == nil {
		return ""
	}
	return *s
}
func derefBool(b *bool) bool { return b != nil && *b }
func orEmpty(m map[string]any) map[string]any {
	if m == nil {
		return map[string]any{}
	}
	return m
}
