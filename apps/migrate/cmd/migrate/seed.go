package main

import (
	"context"
	"fmt"

	"github.com/jackc/pgx/v5/pgxpool"

	"gitlab.com/gmtech1/opencrm/internal/auth"
)

// Chonk's regional chapters (from the CiviCRM event-location list).
var chapters = []struct{ name, slug, region string }{
	{"All Chapters", "all-chapters", "Statewide"},
	{"Cascades to Sound", "cascades-to-sound", "Central Puget Sound"},
	{"West Sound", "west-sound", "Kitsap"},
	{"South Sound", "south-sound", "Pierce/Thurston"},
	{"Central", "central", "Central WA"},
	{"East", "east", "Eastern WA"},
	{"Southwest", "southwest", "SW WA"},
	{"Methow", "methow", "Methow Valley"},
	{"Cowlitz-Naches", "cowlitz-naches", "Cowlitz/Naches"},
	{"Columbia Basin", "columbia-basin", "Columbia Basin"},
	{"Kittitas", "kittitas", "Kittitas"},
}

var permissions = []string{
	"*",
	"contacts.read", "contacts.write",
	"donations.read", "donations.write",
	"events.read", "events.write",
	"memberships.read", "memberships.write",
	"volunteers.read", "volunteers.write",
	"commerce.read", "commerce.write",
	"comms.read", "comms.write",
	"grants.read", "grants.write",
	"tasks.read", "tasks.write",
	"pledges.read", "pledges.write",
	"cases.read", "cases.write",
	"pipeline.read", "pipeline.write",
	"surveys.read", "surveys.write",
	"automations.read", "automations.write",
	"tiers.read", "tiers.write",
	"ai.read", "ai.write",
	"admin",
}

const (
	adminEmail    = "admin@opencrm.local"
	adminPassword = "REDACTED" // dev only
	adminRole     = "Administrator"
)

func seed(ctx context.Context, db *pgxpool.Pool) error {
	// Chapters
	for _, c := range chapters {
		if _, err := db.Exec(ctx,
			`INSERT INTO chapters (name, slug, region) VALUES ($1,$2,$3)
			 ON CONFLICT (slug) DO NOTHING`, c.name, c.slug, c.region); err != nil {
			return fmt.Errorf("seed chapter %s: %w", c.slug, err)
		}
	}

	// Permissions
	for _, p := range permissions {
		if _, err := db.Exec(ctx,
			`INSERT INTO permissions (key) VALUES ($1) ON CONFLICT (key) DO NOTHING`, p); err != nil {
			return fmt.Errorf("seed permission %s: %w", p, err)
		}
	}

	// Administrator role granted "*"
	var roleID string
	if err := db.QueryRow(ctx,
		`INSERT INTO roles (name, description, is_system) VALUES ($1,$2,true)
		 ON CONFLICT (name) DO UPDATE SET description = EXCLUDED.description
		 RETURNING id`, adminRole, "Full access").Scan(&roleID); err != nil {
		return fmt.Errorf("seed role: %w", err)
	}
	if _, err := db.Exec(ctx,
		`INSERT INTO role_permissions (role_id, permission_id)
		 SELECT $1, id FROM permissions WHERE key = '*'
		 ON CONFLICT DO NOTHING`, roleID); err != nil {
		return fmt.Errorf("grant admin perm: %w", err)
	}

	// Admin user
	hash, err := auth.HashPassword(adminPassword)
	if err != nil {
		return err
	}
	var userID string
	if err := db.QueryRow(ctx,
		`INSERT INTO users (email, display_name, password_hash, is_active)
		 VALUES ($1,$2,$3,true)
		 ON CONFLICT (email) DO UPDATE SET password_hash = EXCLUDED.password_hash
		 RETURNING id`, adminEmail, "Admin", hash).Scan(&userID); err != nil {
		return fmt.Errorf("seed admin user: %w", err)
	}

	// Global admin assignment (chapter_id NULL) — guarded because NULLs are
	// distinct under the unique index.
	if _, err := db.Exec(ctx,
		`INSERT INTO role_assignments (user_id, role_id, chapter_id)
		 SELECT $1, $2, NULL
		 WHERE NOT EXISTS (
		   SELECT 1 FROM role_assignments
		   WHERE user_id = $1 AND role_id = $2 AND chapter_id IS NULL)`,
		userID, roleID); err != nil {
		return fmt.Errorf("assign admin role: %w", err)
	}

	// Sample custom field defs on contacts
	customFields := []struct {
		key, label, dataType, group, options string
	}{
		{"shirt_size", "Shirt Size", "select", "Merch", `["S","M","L","XL"]`},
		{"trail_skills", "Trail Skills", "multiselect", "Volunteer",
			`["sawyer","builder","ride_leader","first_aid"]`},
	}
	for _, f := range customFields {
		if _, err := db.Exec(ctx,
			`INSERT INTO custom_field_defs (entity_type, field_group, key, label, data_type, options)
			 VALUES ('contact',$1,$2,$3,$4,$5::jsonb)
			 ON CONFLICT (entity_type, key)
			 DO UPDATE SET label=EXCLUDED.label, data_type=EXCLUDED.data_type, options=EXCLUDED.options`,
			f.group, f.key, f.label, f.dataType, f.options); err != nil {
			return fmt.Errorf("seed custom field %s: %w", f.key, err)
		}
	}

	// A couple sample contacts scoped to a chapter
	var methow string
	_ = db.QueryRow(ctx, `SELECT id FROM chapters WHERE slug='methow'`).Scan(&methow)
	sampleContacts := []struct{ first, last, email string }{
		{"Dale", "Ramsey", "dale@example.org"},
		{"Priya", "Okafor", "priya@example.org"},
	}
	for _, sc := range sampleContacts {
		// Idempotent: skip if a contact with this seed email already exists.
		var exists bool
		if err := db.QueryRow(ctx,
			`SELECT EXISTS (SELECT 1 FROM emails WHERE lower(address) = lower($1))`,
			sc.email).Scan(&exists); err != nil {
			return fmt.Errorf("check sample contact: %w", err)
		}
		if exists {
			continue
		}
		var cid string
		if err := db.QueryRow(ctx,
			`INSERT INTO contacts (kind, first_name, last_name, display_name, primary_chapter_id, source)
			 VALUES ('person',$1,$2,$3, NULLIF($4,'')::uuid, 'seed')
			 RETURNING id`,
			sc.first, sc.last, sc.first+" "+sc.last, methow).Scan(&cid); err != nil {
			return fmt.Errorf("insert sample contact: %w", err)
		}
		if _, err := db.Exec(ctx,
			`INSERT INTO emails (contact_id, address, is_primary) VALUES ($1,$2,true)`,
			cid, sc.email); err != nil {
			return fmt.Errorf("insert sample email: %w", err)
		}
	}

	fmt.Printf("seed complete: %d chapters, admin=%s / %s, role=%s\n",
		len(chapters), adminEmail, adminPassword, adminRole)
	return nil
}
