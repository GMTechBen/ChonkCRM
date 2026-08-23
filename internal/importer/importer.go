// Package importer maps a live CiviCRM MySQL database into the new Postgres
// schema. It is idempotent: every imported row carries legacy_civi_id +
// legacy_table, so re-running upserts rather than duplicating. It emits a parity
// report (source vs. target counts) so a cutover only proceeds when green.
//
// The provided schema dump is schema-only; in production this runs against a
// CiviCRM read-replica (CIVI_MYSQL_DSN). Missing source tables are skipped so
// the importer degrades gracefully across CiviCRM versions.
package importer

import (
	"context"
	"database/sql"
	"fmt"
	"log/slog"

	_ "github.com/go-sql-driver/mysql"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Report captures source vs. target counts per entity for parity checks.
type Report struct {
	Contacts  Pair `json:"contacts"`
	Emails    Pair `json:"emails"`
	Phones    Pair `json:"phones"`
	Addresses Pair `json:"addresses"`
	Tags      Pair `json:"tags"`
}

// Pair is a source/target count.
type Pair struct {
	Source int64 `json:"source"`
	Target int64 `json:"target"`
}

// Importer runs the CiviCRM -> Postgres migration.
type Importer struct {
	my  *sql.DB
	pg  *pgxpool.Pool
	log *slog.Logger
	// legacyContactID (CiviCRM) -> new contact UUID
	contactMap map[int64]string
	// legacyTagID -> new tag UUID
	tagMap map[int64]string
}

// New opens the MySQL source and returns an Importer.
func New(ctx context.Context, mysqlDSN string, pg *pgxpool.Pool, log *slog.Logger) (*Importer, error) {
	my, err := sql.Open("mysql", mysqlDSN)
	if err != nil {
		return nil, fmt.Errorf("open mysql: %w", err)
	}
	if err := my.PingContext(ctx); err != nil {
		return nil, fmt.Errorf("ping mysql: %w", err)
	}
	return &Importer{my: my, pg: pg, log: log,
		contactMap: map[int64]string{}, tagMap: map[int64]string{}}, nil
}

// Close releases the MySQL connection.
func (i *Importer) Close() error { return i.my.Close() }

// Run executes all import stages and returns a parity report.
func (i *Importer) Run(ctx context.Context) (*Report, error) {
	r := &Report{}
	if err := i.importContacts(ctx, r); err != nil {
		return nil, fmt.Errorf("contacts: %w", err)
	}
	if err := i.importEmails(ctx, r); err != nil {
		return nil, fmt.Errorf("emails: %w", err)
	}
	if err := i.importPhones(ctx, r); err != nil {
		return nil, fmt.Errorf("phones: %w", err)
	}
	if err := i.importAddresses(ctx, r); err != nil {
		return nil, fmt.Errorf("addresses: %w", err)
	}
	if err := i.importTags(ctx, r); err != nil {
		return nil, fmt.Errorf("tags: %w", err)
	}
	return r, nil
}

func kindFromCivi(t string) string {
	switch t {
	case "Organization":
		return "organization"
	case "Household":
		return "household"
	default:
		return "person"
	}
}

func (i *Importer) importContacts(ctx context.Context, r *Report) error {
	if !i.tableExists(ctx, "civicrm_contact") {
		i.log.Warn("civicrm_contact missing; skipping")
		return nil
	}
	rows, err := i.my.QueryContext(ctx, `SELECT id, contact_type,
		COALESCE(first_name,''), COALESCE(last_name,''), COALESCE(organization_name,''),
		COALESCE(household_name,''), COALESCE(display_name,''), COALESCE(source,'')
		FROM civicrm_contact WHERE COALESCE(is_deleted,0)=0`)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var id int64
		var ctype, first, last, org, household, display, source string
		if err := rows.Scan(&id, &ctype, &first, &last, &org, &household, &display, &source); err != nil {
			return err
		}
		kind := kindFromCivi(ctype)
		if display == "" {
			display = firstNonEmpty(display, org, household, join(first, last))
		}
		var newID string
		err := i.pg.QueryRow(ctx, `INSERT INTO contacts
			(kind, first_name, last_name, org_name, display_name, source, legacy_civi_id, legacy_table)
			VALUES ($1,NULLIF($2,''),NULLIF($3,''),NULLIF($4,''),$5,NULLIF($6,''),$7,'civicrm_contact')
			ON CONFLICT (legacy_table, legacy_civi_id) WHERE legacy_civi_id IS NOT NULL
			DO UPDATE SET kind=EXCLUDED.kind, first_name=EXCLUDED.first_name, last_name=EXCLUDED.last_name,
			              org_name=EXCLUDED.org_name, display_name=EXCLUDED.display_name, updated_at=now()
			RETURNING id::text`,
			kind, first, last, firstNonEmpty(org, household), display, source, id).Scan(&newID)
		if err != nil {
			return err
		}
		i.contactMap[id] = newID
		r.Contacts.Target++
	}
	if err := rows.Err(); err != nil {
		return err
	}
	r.Contacts.Source = i.sourceCount(ctx, "SELECT count(*) FROM civicrm_contact WHERE COALESCE(is_deleted,0)=0")
	return nil
}

func (i *Importer) importEmails(ctx context.Context, r *Report) error {
	if !i.tableExists(ctx, "civicrm_email") {
		return nil
	}
	// Idempotent: clear emails for the contacts we manage, then reinsert.
	for _, newID := range i.contactMap {
		if _, err := i.pg.Exec(ctx, `DELETE FROM emails WHERE contact_id=$1`, newID); err != nil {
			return err
		}
	}
	rows, err := i.my.QueryContext(ctx, `SELECT contact_id, COALESCE(email,''),
		COALESCE(is_primary,0), COALESCE(is_bulkmail,0), COALESCE(on_hold,0)
		FROM civicrm_email WHERE email IS NOT NULL AND email<>''`)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var cid int64
		var email string
		var isPrimary, isBulk, onHold int
		if err := rows.Scan(&cid, &email, &isPrimary, &isBulk, &onHold); err != nil {
			return err
		}
		newID, ok := i.contactMap[cid]
		if !ok {
			continue
		}
		if _, err := i.pg.Exec(ctx,
			`INSERT INTO emails (contact_id, address, is_primary, is_bulk_ok, on_hold)
			 VALUES ($1,$2,$3,$4,$5)`,
			newID, email, isPrimary == 1, isBulk == 1, onHold == 1); err != nil {
			return err
		}
		r.Emails.Target++
	}
	r.Emails.Source = i.sourceCount(ctx, "SELECT count(*) FROM civicrm_email WHERE email IS NOT NULL AND email<>''")
	return rows.Err()
}

func (i *Importer) importPhones(ctx context.Context, r *Report) error {
	if !i.tableExists(ctx, "civicrm_phone") {
		return nil
	}
	for _, newID := range i.contactMap {
		if _, err := i.pg.Exec(ctx, `DELETE FROM phones WHERE contact_id=$1`, newID); err != nil {
			return err
		}
	}
	rows, err := i.my.QueryContext(ctx, `SELECT contact_id, COALESCE(phone,''), COALESCE(is_primary,0)
		FROM civicrm_phone WHERE phone IS NOT NULL AND phone<>''`)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var cid int64
		var phone string
		var isPrimary int
		if err := rows.Scan(&cid, &phone, &isPrimary); err != nil {
			return err
		}
		newID, ok := i.contactMap[cid]
		if !ok {
			continue
		}
		if _, err := i.pg.Exec(ctx,
			`INSERT INTO phones (contact_id, number_e164, is_primary) VALUES ($1,$2,$3)`,
			newID, phone, isPrimary == 1); err != nil {
			return err
		}
		r.Phones.Target++
	}
	r.Phones.Source = i.sourceCount(ctx, "SELECT count(*) FROM civicrm_phone WHERE phone IS NOT NULL AND phone<>''")
	return rows.Err()
}

func (i *Importer) importAddresses(ctx context.Context, r *Report) error {
	if !i.tableExists(ctx, "civicrm_address") {
		return nil
	}
	for _, newID := range i.contactMap {
		if _, err := i.pg.Exec(ctx, `DELETE FROM addresses WHERE contact_id=$1`, newID); err != nil {
			return err
		}
	}
	rows, err := i.my.QueryContext(ctx, `SELECT contact_id, COALESCE(street_address,''),
		COALESCE(supplemental_address_1,''), COALESCE(city,''), COALESCE(postal_code,''), COALESCE(is_primary,0)
		FROM civicrm_address`)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var cid int64
		var line1, line2, city, postal string
		var isPrimary int
		if err := rows.Scan(&cid, &line1, &line2, &city, &postal, &isPrimary); err != nil {
			return err
		}
		newID, ok := i.contactMap[cid]
		if !ok {
			continue
		}
		if _, err := i.pg.Exec(ctx,
			`INSERT INTO addresses (contact_id, line1, line2, city, postal_code, is_primary)
			 VALUES ($1,NULLIF($2,''),NULLIF($3,''),NULLIF($4,''),NULLIF($5,''),$6)`,
			newID, line1, line2, city, postal, isPrimary == 1); err != nil {
			return err
		}
		r.Addresses.Target++
	}
	r.Addresses.Source = i.sourceCount(ctx, "SELECT count(*) FROM civicrm_address")
	return rows.Err()
}

func (i *Importer) importTags(ctx context.Context, r *Report) error {
	if !i.tableExists(ctx, "civicrm_tag") {
		return nil
	}
	rows, err := i.my.QueryContext(ctx, `SELECT id, name, COALESCE(description,'') FROM civicrm_tag`)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var id int64
		var name, desc string
		if err := rows.Scan(&id, &name, &desc); err != nil {
			return err
		}
		_ = desc
		var newID string
		err := i.pg.QueryRow(ctx,
			`INSERT INTO tags (name, label, legacy_civi_id)
			 VALUES ($1,$2,$3)
			 ON CONFLICT (name) DO UPDATE SET label=EXCLUDED.label, legacy_civi_id=EXCLUDED.legacy_civi_id
			 RETURNING id::text`, name, name, id).Scan(&newID)
		if err != nil {
			return err
		}
		i.tagMap[id] = newID
		r.Tags.Target++
	}
	if err := rows.Err(); err != nil {
		return err
	}
	r.Tags.Source = i.sourceCount(ctx, "SELECT count(*) FROM civicrm_tag")

	// entity_tag -> taggables (contacts only)
	if i.tableExists(ctx, "civicrm_entity_tag") {
		etRows, err := i.my.QueryContext(ctx,
			`SELECT entity_id, tag_id FROM civicrm_entity_tag WHERE entity_table='civicrm_contact'`)
		if err != nil {
			return err
		}
		defer etRows.Close()
		for etRows.Next() {
			var entityID, tagID int64
			if err := etRows.Scan(&entityID, &tagID); err != nil {
				return err
			}
			cNew, ok1 := i.contactMap[entityID]
			tNew, ok2 := i.tagMap[tagID]
			if !ok1 || !ok2 {
				continue
			}
			if _, err := i.pg.Exec(ctx,
				`INSERT INTO taggables (tag_id, entity_type, entity_id) VALUES ($1,'contact',$2)
				 ON CONFLICT DO NOTHING`, tNew, cNew); err != nil {
				return err
			}
		}
		if err := etRows.Err(); err != nil {
			return err
		}
	}
	return nil
}

// --- helpers ---

func (i *Importer) tableExists(ctx context.Context, name string) bool {
	var n int
	err := i.my.QueryRowContext(ctx,
		`SELECT count(*) FROM information_schema.tables WHERE table_schema=DATABASE() AND table_name=?`,
		name).Scan(&n)
	return err == nil && n > 0
}

func (i *Importer) sourceCount(ctx context.Context, q string) int64 {
	var n int64
	_ = i.my.QueryRowContext(ctx, q).Scan(&n)
	return n
}

func firstNonEmpty(vals ...string) string {
	for _, v := range vals {
		if v != "" {
			return v
		}
	}
	return ""
}

func join(a, b string) string {
	if a == "" && b == "" {
		return ""
	}
	if a == "" {
		return b
	}
	if b == "" {
		return a
	}
	return a + " " + b
}
