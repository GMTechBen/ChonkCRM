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
	"os"
	"path/filepath"
	"strings"
	"time"

	_ "github.com/go-sql-driver/mysql"
	"github.com/jackc/pgx/v5/pgxpool"

	"gitlab.com/gmtech1/opencrm/internal/platform/ports"
)

// Report captures source vs. target counts per entity for parity checks.
type Report struct {
	Contacts      Pair `json:"contacts"`
	Emails        Pair `json:"emails"`
	Phones        Pair `json:"phones"`
	Addresses     Pair `json:"addresses"`
	Tags          Pair `json:"tags"`
	Funds         Pair `json:"funds"`
	Contributions Pair `json:"contributions"`
	Recurring     Pair `json:"recurring"`
	// StripeSubs reconciles adopted Stripe subscriptions: Source = recurs on a
	// Stripe processor, Target = plans imported with a preserved subscription id.
	StripeSubs Pair `json:"stripe_subs"`
	DonationPages   Pair `json:"donation_pages"`
	P2PPages        Pair `json:"p2p_pages"`
	MembershipTypes Pair `json:"membership_types"`
	Memberships     Pair `json:"memberships"`
	Events          Pair `json:"events"`
	Registrations   Pair `json:"registrations"`
	PromoCodes      Pair `json:"promo_codes"`
	Products        Pair `json:"products"`
	Opportunities   Pair `json:"opportunities"`
	// Files is populated only when file migration is enabled (BlobStore + source
	// dir); it is reported but not part of the parity gate.
	Files Pair `json:"files"`
	// TotalContributedCents lets us reconcile money source vs. target.
	SourceContributedCents int64 `json:"source_contributed_cents"`
	TargetContributedCents int64 `json:"target_contributed_cents"`
}

// Pair is a source/target count.
type Pair struct {
	Source int64 `json:"source"`
	Target int64 `json:"target"`
}

// CheckLine is one parity assertion (source vs target for an entity or money).
type CheckLine struct {
	Name   string `json:"name"`
	Source int64  `json:"source"`
	Target int64  `json:"target"`
	OK     bool   `json:"ok"`
	Note   string `json:"note,omitempty"`
}

// CheckResult is the full parity verdict. OK=false must BLOCK cutover.
type CheckResult struct {
	Lines []CheckLine `json:"lines"`
	OK    bool        `json:"ok"`
}

// Check reconciles source vs target across every entity plus money and adopted
// Stripe subscriptions. Cutover proceeds only when OK is true.
func (r *Report) Check() CheckResult {
	res := CheckResult{OK: true}
	add := func(name string, p Pair, note string) {
		ok := p.Source == p.Target
		if !ok {
			res.OK = false
		}
		res.Lines = append(res.Lines, CheckLine{Name: name, Source: p.Source, Target: p.Target, OK: ok, Note: note})
	}
	add("contacts", r.Contacts, "member/contact count")
	add("emails", r.Emails, "")
	add("phones", r.Phones, "")
	add("addresses", r.Addresses, "")
	add("tags", r.Tags, "")
	add("funds", r.Funds, "")
	add("contributions", r.Contributions, "")
	add("recurring_plans", r.Recurring, "")
	add("stripe_subs_adopted", r.StripeSubs, "subscriptions preserved, not recreated")
	add("donation_pages", r.DonationPages, "")
	add("p2p_pages", r.P2PPages, "")
	add("membership_types", r.MembershipTypes, "")
	add("memberships", r.Memberships, "")
	add("events", r.Events, "")
	add("registrations", r.Registrations, "")
	add("promo_codes", r.PromoCodes, "")
	add("products", r.Products, "")
	add("opportunities", r.Opportunities, "")

	// Money reconciliation (completed contributions), exact to the cent.
	moneyOK := r.SourceContributedCents == r.TargetContributedCents
	if !moneyOK {
		res.OK = false
	}
	res.Lines = append(res.Lines, CheckLine{
		Name: "contributed_cents", Source: r.SourceContributedCents, Target: r.TargetContributedCents,
		OK: moneyOK, Note: "completed contribution $ reconciliation",
	})
	return res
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
	// legacyFinancialTypeID -> new fund UUID
	fundMap map[int64]string
	// legacyMembershipTypeID -> new membership_type UUID
	membershipTypeMap map[int64]string
	// legacyMembershipID -> new membership UUID
	membershipMap map[int64]string
	// legacyEventID -> new event UUID
	eventMap map[int64]string
	// blob is the destination object store for migrated files (optional).
	blob ports.BlobStore
}

// SetBlob wires an object store so ImportFiles can migrate attachments. Optional
// — file migration only runs when both this and a source dir are provided.
func (i *Importer) SetBlob(bs ports.BlobStore) { i.blob = bs }

// New opens the MySQL source and returns an Importer. parseTime is forced on so
// DATE/DATETIME columns scan into time.Time.
func New(ctx context.Context, mysqlDSN string, pg *pgxpool.Pool, log *slog.Logger) (*Importer, error) {
	if !strings.Contains(mysqlDSN, "parseTime") {
		sep := "?"
		if strings.Contains(mysqlDSN, "?") {
			sep = "&"
		}
		mysqlDSN += sep + "parseTime=true"
	}
	my, err := sql.Open("mysql", mysqlDSN)
	if err != nil {
		return nil, fmt.Errorf("open mysql: %w", err)
	}
	if err := my.PingContext(ctx); err != nil {
		return nil, fmt.Errorf("ping mysql: %w", err)
	}
	return &Importer{my: my, pg: pg, log: log,
		contactMap: map[int64]string{}, tagMap: map[int64]string{}, fundMap: map[int64]string{},
		membershipTypeMap: map[int64]string{}, membershipMap: map[int64]string{},
		eventMap: map[int64]string{}}, nil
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
	if err := i.importFunds(ctx, r); err != nil {
		return nil, fmt.Errorf("funds: %w", err)
	}
	if err := i.importContributions(ctx, r); err != nil {
		return nil, fmt.Errorf("contributions: %w", err)
	}
	if err := i.importRecurring(ctx, r); err != nil {
		return nil, fmt.Errorf("recurring: %w", err)
	}
	if err := i.importContributionPages(ctx, r); err != nil {
		return nil, fmt.Errorf("contribution_pages: %w", err)
	}
	if err := i.importPCP(ctx, r); err != nil {
		return nil, fmt.Errorf("pcp: %w", err)
	}
	if err := i.importMembershipTypes(ctx, r); err != nil {
		return nil, fmt.Errorf("membership_types: %w", err)
	}
	if err := i.importMemberships(ctx, r); err != nil {
		return nil, fmt.Errorf("memberships: %w", err)
	}
	if err := i.importEvents(ctx, r); err != nil {
		return nil, fmt.Errorf("events: %w", err)
	}
	if err := i.importParticipants(ctx, r); err != nil {
		return nil, fmt.Errorf("participants: %w", err)
	}
	if err := i.importDiscounts(ctx, r); err != nil {
		return nil, fmt.Errorf("discounts: %w", err)
	}
	if err := i.importProducts(ctx, r); err != nil {
		return nil, fmt.Errorf("products: %w", err)
	}
	if err := i.importVolunteerProjects(ctx, r); err != nil {
		return nil, fmt.Errorf("volunteer_projects: %w", err)
	}
	return r, nil
}

// importVolunteerProjects best-effort maps the CiviVolunteer extension's projects
// to opportunities. Skills/certs/hours largely live in custom fields + activities
// (already imported) and vary per install, so they're not force-mapped here.
func (i *Importer) importVolunteerProjects(ctx context.Context, r *Report) error {
	if !i.tableExists(ctx, "civicrm_volunteer_project") {
		return nil
	}
	rows, err := i.my.QueryContext(ctx,
		`SELECT id, COALESCE(title,''), COALESCE(is_active,1) FROM civicrm_volunteer_project`)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var id int64
		var title string
		var active int
		if err := rows.Scan(&id, &title, &active); err != nil {
			return err
		}
		if _, err := i.pg.Exec(ctx, `INSERT INTO volunteer_opportunities
			(title, type, is_active, legacy_civi_id, legacy_table)
			VALUES ($1,'event',$2,$3,'civicrm_volunteer_project')
			ON CONFLICT (legacy_table, legacy_civi_id) WHERE legacy_civi_id IS NOT NULL
			DO UPDATE SET title=EXCLUDED.title`,
			firstNonEmpty(title, "Volunteer Project"), active == 1, id); err != nil {
			return err
		}
		r.Opportunities.Target++
	}
	if err := rows.Err(); err != nil {
		return err
	}
	r.Opportunities.Source = i.sourceCount(ctx, "SELECT count(*) FROM civicrm_volunteer_project")
	return nil
}

func (i *Importer) importProducts(ctx context.Context, r *Report) error {
	if !i.tableExists(ctx, "civicrm_product") {
		return nil
	}
	rows, err := i.my.QueryContext(ctx, `SELECT id, COALESCE(name,''), COALESCE(description,''),
		COALESCE(sku,''), COALESCE(price,0), COALESCE(is_active,1) FROM civicrm_product`)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var id int64
		var name, desc, sku string
		var price float64
		var active int
		if err := rows.Scan(&id, &name, &desc, &sku, &price, &active); err != nil {
			return err
		}
		var descPtr any
		if desc != "" {
			descPtr = desc
		}
		var newID string
		err := i.pg.QueryRow(ctx, `INSERT INTO products (slug, name, description, kind, is_active, legacy_civi_id, legacy_table)
			VALUES ($1,$2,$3,'physical',$4,$5,'civicrm_product')
			ON CONFLICT (legacy_table, legacy_civi_id) WHERE legacy_civi_id IS NOT NULL
			DO UPDATE SET name=EXCLUDED.name, description=EXCLUDED.description, updated_at=now()
			RETURNING id::text`,
			slugify(name, id), firstNonEmpty(name, "Product"), descPtr, active == 1, id).Scan(&newID)
		if err != nil {
			return err
		}
		// Rebuild the single default variant (idempotent).
		if _, err := i.pg.Exec(ctx, `DELETE FROM product_variants WHERE product_id=$1`, newID); err != nil {
			return err
		}
		var varID string
		if err := i.pg.QueryRow(ctx,
			`INSERT INTO product_variants (product_id, name, sku, price_cents) VALUES ($1,'',NULLIF($2,''),$3) RETURNING id::text`,
			newID, sku, int64(price*100+0.5)).Scan(&varID); err != nil {
			return err
		}
		if _, err := i.pg.Exec(ctx,
			`INSERT INTO inventory (variant_id, on_hand, backorder) VALUES ($1,0,true)`, varID); err != nil {
			return err
		}
		r.Products.Target++
	}
	if err := rows.Err(); err != nil {
		return err
	}
	r.Products.Source = i.sourceCount(ctx, "SELECT count(*) FROM civicrm_product")
	return nil
}

func civiParticipantStatus(id int64) string {
	switch id {
	case 2:
		return "attended"
	case 4:
		return "cancelled"
	default:
		return "registered"
	}
}

func (i *Importer) importEvents(ctx context.Context, r *Report) error {
	if !i.tableExists(ctx, "civicrm_event") {
		return nil
	}
	rows, err := i.my.QueryContext(ctx, `SELECT id, COALESCE(title,''), COALESCE(is_public,1),
		COALESCE(max_participants,0), start_date, end_date, COALESCE(is_active,1)
		FROM civicrm_event`)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var id, cap int64
		var title string
		var isPublic, active int
		var startAt, endAt *time.Time
		if err := rows.Scan(&id, &title, &isPublic, &cap, &startAt, &endAt, &active); err != nil {
			return err
		}
		status := "active"
		if active == 0 {
			status = "completed"
		}
		var newID string
		err := i.pg.QueryRow(ctx, `INSERT INTO events
			(slug, title, capacity, is_public, status, start_at, end_at, legacy_civi_id, legacy_table)
			VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'civicrm_event')
			ON CONFLICT (legacy_table, legacy_civi_id) WHERE legacy_civi_id IS NOT NULL
			DO UPDATE SET title=EXCLUDED.title, capacity=EXCLUDED.capacity, updated_at=now()
			RETURNING id::text`,
			slugify(title, id), firstNonEmpty(title, "Event"), cap, isPublic == 1, status, startAt, endAt, id).Scan(&newID)
		if err != nil {
			return err
		}
		i.eventMap[id] = newID
		r.Events.Target++
	}
	if err := rows.Err(); err != nil {
		return err
	}
	r.Events.Source = i.sourceCount(ctx, "SELECT count(*) FROM civicrm_event")
	return nil
}

func (i *Importer) importParticipants(ctx context.Context, r *Report) error {
	if !i.tableExists(ctx, "civicrm_participant") {
		return nil
	}
	rows, err := i.my.QueryContext(ctx, `SELECT id, COALESCE(contact_id,0), COALESCE(event_id,0),
		COALESCE(status_id,1), COALESCE(fee_amount,0) FROM civicrm_participant`)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var id, contactID, eventID, statusID int64
		var fee float64
		if err := rows.Scan(&id, &contactID, &eventID, &statusID, &fee); err != nil {
			return err
		}
		newContact, ok1 := i.contactMap[contactID]
		newEvent, ok2 := i.eventMap[eventID]
		if !ok1 || !ok2 {
			continue
		}
		if _, err := i.pg.Exec(ctx, `INSERT INTO registrations
			(event_id, contact_id, status, amount_cents, source, legacy_civi_id, legacy_table)
			VALUES ($1,$2,$3,$4,'civi',$5,'civicrm_participant')
			ON CONFLICT (legacy_table, legacy_civi_id) WHERE legacy_civi_id IS NOT NULL
			DO UPDATE SET status=EXCLUDED.status, amount_cents=EXCLUDED.amount_cents, updated_at=now()`,
			newEvent, newContact, civiParticipantStatus(statusID), int64(fee*100+0.5), id); err != nil {
			return err
		}
		r.Registrations.Target++
	}
	if err := rows.Err(); err != nil {
		return err
	}
	r.Registrations.Source = i.sourceCount(ctx, "SELECT count(*) FROM civicrm_participant")
	return nil
}

func (i *Importer) importDiscounts(ctx context.Context, r *Report) error {
	if !i.tableExists(ctx, "cividiscount_item") {
		return nil
	}
	rows, err := i.my.QueryContext(ctx, `SELECT id, COALESCE(code,''), COALESCE(amount,0),
		COALESCE(amount_type,''), COALESCE(count_max,0) FROM cividiscount_item`)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var id, countMax int64
		var code, amountType string
		var amount float64
		if err := rows.Scan(&id, &code, &amount, &amountType, &countMax); err != nil {
			return err
		}
		if code == "" {
			continue
		}
		dtype := "amount"
		value := int64(amount*100 + 0.5)
		if strings.Contains(strings.ToLower(amountType), "perc") {
			dtype = "percent"
			value = int64(amount + 0.5)
		}
		if _, err := i.pg.Exec(ctx, `INSERT INTO promo_codes
			(code, discount_type, discount_value, max_uses, legacy_civi_id, legacy_table)
			VALUES ($1,$2,$3,$4,$5,'cividiscount_item')
			ON CONFLICT (legacy_table, legacy_civi_id) WHERE legacy_civi_id IS NOT NULL
			DO UPDATE SET discount_type=EXCLUDED.discount_type, discount_value=EXCLUDED.discount_value`,
			code, dtype, value, countMax, id); err != nil {
			return err
		}
		r.PromoCodes.Target++
	}
	if err := rows.Err(); err != nil {
		return err
	}
	r.PromoCodes.Source = i.sourceCount(ctx, "SELECT count(*) FROM cividiscount_item")
	return nil
}

func civiDurationUnit(u string) string {
	switch u {
	case "month", "year", "lifetime":
		return u
	default:
		return "year" // clamp day/other to year (our schema's CHECK)
	}
}

func (i *Importer) importMembershipTypes(ctx context.Context, r *Report) error {
	if !i.tableExists(ctx, "civicrm_membership_type") {
		return nil
	}
	rows, err := i.my.QueryContext(ctx, `SELECT id, COALESCE(name,''), COALESCE(minimum_fee,0),
		COALESCE(duration_unit,'year'), COALESCE(duration_interval,1), COALESCE(financial_type_id,0)
		FROM civicrm_membership_type`)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var id, finType, interval int64
		var name, unit string
		var fee float64
		if err := rows.Scan(&id, &name, &fee, &unit, &interval, &finType); err != nil {
			return err
		}
		var fundID any
		if f, ok := i.fundMap[finType]; ok {
			fundID = f
		}
		var newID string
		err := i.pg.QueryRow(ctx, `INSERT INTO membership_types
			(name, price_cents, duration_unit, duration_interval, default_fund_id, legacy_civi_id, legacy_table)
			VALUES ($1,$2,$3,$4,$5,$6,'civicrm_membership_type')
			ON CONFLICT (legacy_table, legacy_civi_id) WHERE legacy_civi_id IS NOT NULL
			DO UPDATE SET name=EXCLUDED.name, price_cents=EXCLUDED.price_cents
			RETURNING id::text`,
			firstNonEmpty(name, "Membership"), int64(fee*100+0.5), civiDurationUnit(unit), interval, fundID, id).Scan(&newID)
		if err != nil {
			return err
		}
		i.membershipTypeMap[id] = newID
		r.MembershipTypes.Target++
	}
	if err := rows.Err(); err != nil {
		return err
	}
	r.MembershipTypes.Source = i.sourceCount(ctx, "SELECT count(*) FROM civicrm_membership_type")
	return nil
}

func (i *Importer) importMemberships(ctx context.Context, r *Report) error {
	if !i.tableExists(ctx, "civicrm_membership") {
		return nil
	}
	rows, err := i.my.QueryContext(ctx, `SELECT id, COALESCE(contact_id,0), COALESCE(membership_type_id,0),
		join_date, start_date, end_date, owner_membership_id
		FROM civicrm_membership`)
	if err != nil {
		return err
	}
	defer rows.Close()
	type ownerLink struct{ newID string; legacyOwner int64 }
	var links []ownerLink
	for rows.Next() {
		var id, contactID, typeID int64
		var joinDate, startDate, endDate *time.Time
		var ownerLegacy *int64
		if err := rows.Scan(&id, &contactID, &typeID, &joinDate, &startDate, &endDate, &ownerLegacy); err != nil {
			return err
		}
		newContact, ok1 := i.contactMap[contactID]
		newType, ok2 := i.membershipTypeMap[typeID]
		if !ok1 || !ok2 {
			continue
		}
		jd := coalesceDate(joinDate)
		sd := coalesceDate(startDate)
		var newID string
		err := i.pg.QueryRow(ctx, `INSERT INTO memberships
			(contact_id, type_id, join_date, start_date, end_date, source, legacy_civi_id, legacy_table)
			VALUES ($1,$2,$3,$4,$5,'civi',$6,'civicrm_membership')
			ON CONFLICT (legacy_table, legacy_civi_id) WHERE legacy_civi_id IS NOT NULL
			DO UPDATE SET type_id=EXCLUDED.type_id, end_date=EXCLUDED.end_date, updated_at=now()
			RETURNING id::text`,
			newContact, newType, jd, sd, endDate, id).Scan(&newID)
		if err != nil {
			return err
		}
		i.membershipMap[id] = newID
		if ownerLegacy != nil {
			links = append(links, ownerLink{newID: newID, legacyOwner: *ownerLegacy})
		}
		r.Memberships.Target++
	}
	if err := rows.Err(); err != nil {
		return err
	}
	// Second pass: resolve household/related owner links now that all rows exist.
	for _, l := range links {
		if ownerNew, ok := i.membershipMap[l.legacyOwner]; ok {
			if _, err := i.pg.Exec(ctx,
				`UPDATE memberships SET owner_membership_id=$1 WHERE id=$2`, ownerNew, l.newID); err != nil {
				return err
			}
		}
	}
	r.Memberships.Source = i.sourceCount(ctx, "SELECT count(*) FROM civicrm_membership")
	return nil
}

func coalesceDate(t *time.Time) time.Time {
	if t != nil {
		return *t
	}
	return time.Now()
}

// slugify makes a URL-safe, unique-per-legacy-id slug.
func slugify(title string, id int64) string {
	var b strings.Builder
	prev := false
	for _, r := range strings.ToLower(title) {
		if (r >= 'a' && r <= 'z') || (r >= '0' && r <= '9') {
			b.WriteRune(r)
			prev = false
		} else if !prev {
			b.WriteByte('-')
			prev = true
		}
	}
	s := strings.Trim(b.String(), "-")
	if s == "" {
		s = "page"
	}
	return fmt.Sprintf("%s-%d", s, id)
}

func (i *Importer) importContributionPages(ctx context.Context, r *Report) error {
	if !i.tableExists(ctx, "civicrm_contribution_page") {
		return nil
	}
	rows, err := i.my.QueryContext(ctx, `SELECT id, COALESCE(title,''), COALESCE(intro_text,''),
		COALESCE(is_active,1), COALESCE(financial_type_id,0), COALESCE(campaign_id,0)
		FROM civicrm_contribution_page`)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var id, finType, campID int64
		var title, intro string
		var active int
		if err := rows.Scan(&id, &title, &intro, &active, &finType, &campID); err != nil {
			return err
		}
		var fundID any
		if f, ok := i.fundMap[finType]; ok {
			fundID = f
		}
		var introPtr any
		if intro != "" {
			introPtr = intro
		}
		if _, err := i.pg.Exec(ctx, `INSERT INTO donation_pages
			(slug, title, intro, default_fund_id, is_active, legacy_civi_id, legacy_table)
			VALUES ($1,$2,$3,$4,$5,$6,'civicrm_contribution_page')
			ON CONFLICT (legacy_table, legacy_civi_id) WHERE legacy_civi_id IS NOT NULL
			DO UPDATE SET title=EXCLUDED.title, intro=EXCLUDED.intro, updated_at=now()`,
			slugify(title, id), firstNonEmpty(title, "Donation"), introPtr, fundID, active == 1, id); err != nil {
			return err
		}
		r.DonationPages.Target++
	}
	if err := rows.Err(); err != nil {
		return err
	}
	r.DonationPages.Source = i.sourceCount(ctx, "SELECT count(*) FROM civicrm_contribution_page")
	return nil
}

func (i *Importer) importPCP(ctx context.Context, r *Report) error {
	if !i.tableExists(ctx, "civicrm_pcp") {
		return nil
	}
	rows, err := i.my.QueryContext(ctx, `SELECT id, COALESCE(contact_id,0), COALESCE(title,''),
		COALESCE(goal_amount,0) FROM civicrm_pcp`)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var id, contactID int64
		var title string
		var goal float64
		if err := rows.Scan(&id, &contactID, &title, &goal); err != nil {
			return err
		}
		var owner any
		if c, ok := i.contactMap[contactID]; ok {
			owner = c
		}
		if _, err := i.pg.Exec(ctx, `INSERT INTO p2p_pages
			(slug, title, owner_contact_id, goal_cents, legacy_civi_id, legacy_table)
			VALUES ($1,$2,$3,$4,$5,'civicrm_pcp')
			ON CONFLICT (legacy_table, legacy_civi_id) WHERE legacy_civi_id IS NOT NULL
			DO UPDATE SET title=EXCLUDED.title, goal_cents=EXCLUDED.goal_cents`,
			slugify(title, id), firstNonEmpty(title, "Fundraiser"), owner, int64(goal*100+0.5), id); err != nil {
			return err
		}
		r.P2PPages.Target++
	}
	if err := rows.Err(); err != nil {
		return err
	}
	r.P2PPages.Source = i.sourceCount(ctx, "SELECT count(*) FROM civicrm_pcp")
	return nil
}

// civiContribStatus maps CiviCRM contribution_status_id to our order/payment status.
func civiContribStatus(id int64) string {
	switch id {
	case 1:
		return "completed"
	case 3:
		return "cancelled"
	case 4:
		return "failed"
	case 7:
		return "refunded"
	default:
		return "pending"
	}
}

func civiFrequency(unit string) string {
	switch unit {
	case "day", "week", "month", "year":
		return unit
	default:
		return "month"
	}
}

func (i *Importer) importFunds(ctx context.Context, r *Report) error {
	if !i.tableExists(ctx, "civicrm_financial_type") {
		return nil
	}
	rows, err := i.my.QueryContext(ctx,
		`SELECT id, name, COALESCE(is_deductible,1) FROM civicrm_financial_type`)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var id int64
		var name string
		var ded int
		if err := rows.Scan(&id, &name, &ded); err != nil {
			return err
		}
		var newID string
		err := i.pg.QueryRow(ctx, `INSERT INTO funds (name, is_deductible, legacy_civi_id, legacy_table)
			VALUES ($1,$2,$3,'civicrm_financial_type')
			ON CONFLICT (legacy_table, legacy_civi_id) WHERE legacy_civi_id IS NOT NULL
			DO UPDATE SET name=EXCLUDED.name, is_deductible=EXCLUDED.is_deductible
			RETURNING id::text`, name, ded == 1, id).Scan(&newID)
		if err != nil {
			return err
		}
		i.fundMap[id] = newID
		r.Funds.Target++
	}
	if err := rows.Err(); err != nil {
		return err
	}
	r.Funds.Source = i.sourceCount(ctx, "SELECT count(*) FROM civicrm_financial_type")
	return nil
}

func (i *Importer) importContributions(ctx context.Context, r *Report) error {
	if !i.tableExists(ctx, "civicrm_contribution") {
		return nil
	}
	rows, err := i.my.QueryContext(ctx, `SELECT id, contact_id,
		COALESCE(financial_type_id,0), COALESCE(total_amount,0), COALESCE(currency,'USD'),
		COALESCE(contribution_status_id,1), COALESCE(trxn_id,''), COALESCE(source,''),
		receive_date, COALESCE(is_test,0)
		FROM civicrm_contribution WHERE COALESCE(is_test,0)=0`)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var id, contactID, finType, statusID int64
		var amount float64
		var currency, trxn, source string
		var receiveDate *time.Time
		var isTest int
		if err := rows.Scan(&id, &contactID, &finType, &amount, &currency, &statusID,
			&trxn, &source, &receiveDate, &isTest); err != nil {
			return err
		}
		newContact, ok := i.contactMap[contactID]
		if !ok {
			continue // contact wasn't imported (deleted/missing)
		}
		cents := int64(amount*100 + 0.5)
		status := civiContribStatus(statusID)
		var fundID any
		if f, ok := i.fundMap[finType]; ok {
			fundID = f
		}
		recv := time.Now()
		if receiveDate != nil {
			recv = *receiveDate
		}

		// Upsert order by legacy id, then rebuild its children (idempotent).
		var orderID string
		if err := i.pg.QueryRow(ctx, `INSERT INTO orders
			(contact_id, status, currency, total_cents, source, legacy_civi_id, legacy_table)
			VALUES ($1,$2,$3,$4,NULLIF($5,''),$6,'civicrm_contribution')
			ON CONFLICT (legacy_table, legacy_civi_id) WHERE legacy_civi_id IS NOT NULL
			DO UPDATE SET status=EXCLUDED.status, total_cents=EXCLUDED.total_cents, updated_at=now()
			RETURNING id::text`, newContact, status, currency, cents, source, id).Scan(&orderID); err != nil {
			return err
		}
		if _, err := i.pg.Exec(ctx, `DELETE FROM order_items WHERE order_id=$1`, orderID); err != nil {
			return err
		}
		if _, err := i.pg.Exec(ctx, `DELETE FROM payments WHERE order_id=$1`, orderID); err != nil {
			return err
		}
		if _, err := i.pg.Exec(ctx, `INSERT INTO order_items (order_id, kind, label, amount_cents, fund_id)
			VALUES ($1,'donation','Contribution',$2,$3)`, orderID, cents, fundID); err != nil {
			return err
		}
		if _, err := i.pg.Exec(ctx, `INSERT INTO payments
			(order_id, contact_id, amount_cents, currency, method, processor, processor_txn_id,
			 status, net_cents, received_at, legacy_civi_id, legacy_table)
			VALUES ($1,$2,$3,$4,'other','import',NULLIF($5,''),$6,$3,$7,$8,'civicrm_contribution')`,
			orderID, newContact, cents, currency, trxn, status, recv, id); err != nil {
			return err
		}
		r.Contributions.Target++
		if status == "completed" {
			r.TargetContributedCents += cents
		}
	}
	if err := rows.Err(); err != nil {
		return err
	}
	r.Contributions.Source = i.sourceCount(ctx, "SELECT count(*) FROM civicrm_contribution WHERE COALESCE(is_test,0)=0")
	// Source money total for completed contributions (status 1), in cents.
	var srcDollars float64
	_ = i.my.QueryRowContext(ctx,
		`SELECT COALESCE(sum(total_amount),0) FROM civicrm_contribution
		 WHERE COALESCE(is_test,0)=0 AND contribution_status_id=1`).Scan(&srcDollars)
	r.SourceContributedCents = int64(srcDollars*100 + 0.5)
	return nil
}

// ImportFiles migrates CiviCRM attachments into the BlobStore. Bytes are read
// from filesDir (CiviCRM's upload dir, or a copy of it) and streamed to object
// storage; a row in `attachments` records the pointer + entity linkage. Runs
// only when a BlobStore is wired and filesDir is set. Idempotent by legacy id.
func (i *Importer) ImportFiles(ctx context.Context, filesDir string, r *Report) error {
	if i.blob == nil || filesDir == "" || !i.tableExists(ctx, "civicrm_file") {
		return nil
	}
	// Map file_id -> (civi entity_table, entity_id) via civicrm_entity_file.
	type ef struct {
		table string
		id    int64
	}
	links := map[int64]ef{}
	if i.tableExists(ctx, "civicrm_entity_file") {
		lr, err := i.my.QueryContext(ctx, `SELECT file_id, entity_table, entity_id FROM civicrm_entity_file`)
		if err == nil {
			for lr.Next() {
				var fid, eid int64
				var tbl string
				if lr.Scan(&fid, &tbl, &eid) == nil {
					links[fid] = ef{table: tbl, id: eid}
				}
			}
			lr.Close()
		}
	}

	rows, err := i.my.QueryContext(ctx, `SELECT id, COALESCE(uri,''), COALESCE(mime_type,'') FROM civicrm_file`)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var id int64
		var uri, mime string
		if err := rows.Scan(&id, &uri, &mime); err != nil {
			return err
		}
		r.Files.Source++
		if uri == "" {
			continue
		}
		// CiviCRM stores files flat in the upload dir under their uri (basename).
		path := filepath.Join(filesDir, filepath.Base(uri))
		f, err := os.Open(path)
		if err != nil {
			i.log.Warn("skip missing file", "id", id, "path", path, "err", err)
			continue
		}
		info, _ := f.Stat()
		key := fmt.Sprintf("civicrm/file/%d/%s", id, filepath.Base(uri))
		if err := i.blob.Put(ctx, key, mime, f); err != nil {
			f.Close()
			return fmt.Errorf("blob put %s: %w", key, err)
		}
		f.Close()

		// Best-effort entity linkage: map CiviCRM contact files to our contacts;
		// other entities keep the legacy table name and a NULL id (bytes are still
		// preserved and queryable by legacy id).
		entityType := "file"
		var entityID any
		if link, ok := links[id]; ok {
			entityType = strings.TrimPrefix(link.table, "civicrm_")
			if entityType == "contact" {
				if uuid, ok := i.contactMap[link.id]; ok {
					entityID = uuid
				}
			}
		}
		var size int64
		if info != nil {
			size = info.Size()
		}
		if _, err := i.pg.Exec(ctx, `INSERT INTO attachments
			(entity_type, entity_id, blob_key, filename, mime_type, size_bytes, legacy_civi_id, legacy_table)
			VALUES ($1,$2,$3,$4,$5,$6,$7,'civicrm_file')
			ON CONFLICT (legacy_table, legacy_civi_id) WHERE legacy_civi_id IS NOT NULL
			DO UPDATE SET blob_key=EXCLUDED.blob_key, size_bytes=EXCLUDED.size_bytes`,
			entityType, entityID, key, filepath.Base(uri), mime, size, id); err != nil {
			return err
		}
		r.Files.Target++
	}
	return rows.Err()
}

func (i *Importer) importRecurring(ctx context.Context, r *Report) error {
	if !i.tableExists(ctx, "civicrm_contribution_recur") {
		return nil
	}

	// Probe optional columns/tables — Stripe linkage lives in different places
	// across CiviCRM versions and the Stripe extension.
	hasProcID := i.columnExists(ctx, "civicrm_contribution_recur", "processor_id")
	hasTrxn := i.columnExists(ctx, "civicrm_contribution_recur", "trxn_id")
	hasPPID := i.columnExists(ctx, "civicrm_contribution_recur", "payment_processor_id")
	hasStatus := i.columnExists(ctx, "civicrm_contribution_recur", "contribution_status_id")

	stripePP := i.stripeProcessorIDs(ctx)             // payment_processor_id set that is Stripe
	stripeCust := i.stripeCustomerMap(ctx)            // civi contact_id -> Stripe customer id
	col := func(name string, present bool) string {   // NULL literal for absent columns
		if present {
			return name
		}
		return "NULL"
	}
	q := fmt.Sprintf(`SELECT id, contact_id, COALESCE(amount,0),
		COALESCE(currency,'USD'), COALESCE(frequency_unit,'month'), COALESCE(frequency_interval,1),
		next_sched_contribution_date, COALESCE(installments,0),
		%s, %s, %s, %s
		FROM civicrm_contribution_recur`,
		col("processor_id", hasProcID), col("trxn_id", hasTrxn),
		col("payment_processor_id", hasPPID), col("contribution_status_id", hasStatus))
	rows, err := i.my.QueryContext(ctx, q)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var id, contactID, interval, installments int64
		var amount float64
		var currency, unit string
		var nextDate *time.Time
		var processorID, trxnID *string
		var ppID, statusID *int64
		if err := rows.Scan(&id, &contactID, &amount, &currency, &unit, &interval, &nextDate, &installments,
			&processorID, &trxnID, &ppID, &statusID); err != nil {
			return err
		}
		newContact, ok := i.contactMap[contactID]
		if !ok {
			continue
		}
		cents := int64(amount*100 + 0.5)

		// Adopt, don't recreate: if this recur is on a Stripe processor, preserve
		// the live subscription id (+ customer id) so cutover keeps charging the
		// SAME Stripe subscription. Otherwise mark it 'import' for manual review.
		processor := "import"
		var subID, custID *string
		isStripe := ppID != nil && stripePP[*ppID]
		if isStripe {
			processor = "stripe"
			if s := firstNonEmptyPtr(processorID, trxnID); s != "" {
				subID = &s
			}
			if cid, ok := stripeCust[contactID]; ok && cid != "" {
				custID = &cid
			}
		}
		status := "active"
		if statusID != nil {
			status = civiRecurStatus(*statusID)
		}

		_, err := i.pg.Exec(ctx, `INSERT INTO recurring_plans
			(contact_id, amount_cents, currency, frequency, interval_count, processor,
			 status, next_run_at, installments_total, processor_subscription_id,
			 processor_customer_id, legacy_civi_id, legacy_table)
			VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,'civicrm_contribution_recur')
			ON CONFLICT (legacy_table, legacy_civi_id) WHERE legacy_civi_id IS NOT NULL
			DO UPDATE SET amount_cents=EXCLUDED.amount_cents, next_run_at=EXCLUDED.next_run_at,
				processor=EXCLUDED.processor, status=EXCLUDED.status,
				processor_subscription_id=EXCLUDED.processor_subscription_id,
				processor_customer_id=EXCLUDED.processor_customer_id, updated_at=now()`,
			newContact, cents, currency, civiFrequency(unit), interval, processor,
			status, nextDate, installments, subID, custID, id)
		if err != nil {
			return err
		}
		r.Recurring.Target++
		if isStripe && subID != nil {
			r.StripeSubs.Target++
		}
	}
	if err := rows.Err(); err != nil {
		return err
	}
	r.Recurring.Source = i.sourceCount(ctx, "SELECT count(*) FROM civicrm_contribution_recur")
	r.StripeSubs.Source = i.stripeRecurSourceCount(ctx, stripePP)
	return nil
}

// stripeProcessorIDs returns the set of civicrm_payment_processor ids that are
// Stripe (matched by class_name or name), across live + test rows.
func (i *Importer) stripeProcessorIDs(ctx context.Context) map[int64]bool {
	out := map[int64]bool{}
	if !i.tableExists(ctx, "civicrm_payment_processor") {
		return out
	}
	rows, err := i.my.QueryContext(ctx,
		`SELECT id FROM civicrm_payment_processor
		 WHERE class_name LIKE '%Stripe%' OR name LIKE '%Stripe%' OR payment_processor_type_id IN
		   (SELECT id FROM civicrm_payment_processor_type WHERE name LIKE '%Stripe%')`)
	if err != nil {
		// payment_processor_type may not exist; fall back to a simpler match.
		rows, err = i.my.QueryContext(ctx,
			`SELECT id FROM civicrm_payment_processor WHERE class_name LIKE '%Stripe%' OR name LIKE '%Stripe%'`)
		if err != nil {
			return out
		}
	}
	defer rows.Close()
	for rows.Next() {
		var id int64
		if rows.Scan(&id) == nil {
			out[id] = true
		}
	}
	return out
}

// stripeCustomerMap maps CiviCRM contact_id -> Stripe customer id from the Stripe
// extension's table (column names vary; probed).
func (i *Importer) stripeCustomerMap(ctx context.Context) map[int64]string {
	out := map[int64]string{}
	if !i.tableExists(ctx, "civicrm_stripe_customers") {
		return out
	}
	if !i.columnExists(ctx, "civicrm_stripe_customers", "contact_id") {
		return out
	}
	custCol := "id"
	if i.columnExists(ctx, "civicrm_stripe_customers", "customer_id") {
		custCol = "customer_id"
	}
	rows, err := i.my.QueryContext(ctx, fmt.Sprintf(
		`SELECT contact_id, %s FROM civicrm_stripe_customers WHERE contact_id IS NOT NULL`, custCol))
	if err != nil {
		return out
	}
	defer rows.Close()
	for rows.Next() {
		var cid int64
		var cust string
		if rows.Scan(&cid, &cust) == nil {
			out[cid] = cust
		}
	}
	return out
}

// stripeRecurSourceCount counts source recurs that sit on a Stripe processor —
// the number we must adopt (preserve a subscription id for).
func (i *Importer) stripeRecurSourceCount(ctx context.Context, stripePP map[int64]bool) int64 {
	if len(stripePP) == 0 || !i.columnExists(ctx, "civicrm_contribution_recur", "payment_processor_id") {
		return 0
	}
	ids := make([]string, 0, len(stripePP))
	for id := range stripePP {
		ids = append(ids, fmt.Sprintf("%d", id))
	}
	return i.sourceCount(ctx, fmt.Sprintf(
		"SELECT count(*) FROM civicrm_contribution_recur WHERE payment_processor_id IN (%s)",
		strings.Join(ids, ",")))
}

func firstNonEmptyPtr(vals ...*string) string {
	for _, v := range vals {
		if v != nil && strings.TrimSpace(*v) != "" {
			return strings.TrimSpace(*v)
		}
	}
	return ""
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

// columnExists reports whether a column is present — CiviCRM schemas drift
// across versions and extensions, so recurring/Stripe columns are probed rather
// than assumed.
func (i *Importer) columnExists(ctx context.Context, table, col string) bool {
	var n int
	err := i.my.QueryRowContext(ctx,
		`SELECT count(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name=? AND column_name=?`,
		table, col).Scan(&n)
	return err == nil && n > 0
}

// civiRecurStatus maps CiviCRM contribution_status_id to our recurring_plans
// status. Defaults to active so an unknown/blank status still gets adopted
// (safer for cutover — we'd rather adopt and pause than silently drop a sub).
func civiRecurStatus(id int64) string {
	switch id {
	case 1: // Completed
		return "completed"
	case 3: // Cancelled
		return "cancelled"
	case 4: // Failed
		return "failed"
	case 5: // In Progress
		return "active"
	default:
		return "active"
	}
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
