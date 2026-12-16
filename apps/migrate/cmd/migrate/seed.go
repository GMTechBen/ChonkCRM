package main

import (
	"context"
	"crypto/rand"
	"encoding/base64"
	"fmt"
	"os"

	"github.com/jackc/pgx/v5/pgxpool"

	"gitlab.com/gmtech1/chonk/internal/auth"
)

// Chapters are silly cat "clowders" (joke filler content — see db/bulk_seed.sql).
// Slugs are kept stable as internal ids; only the display names are cat-themed.
var chapters = []struct{ name, slug, region string }{
	{"All Clowders", "all-chapters", "Everywhere cats nap"},
	{"Sunbeam Society", "cascades-to-sound", "Warmest windowsills"},
	{"Box Fort Brigade", "west-sound", "Cardboard district"},
	{"Midnight Zoomies Club", "south-sound", "3am territory"},
	{"The Loaf Lounge", "central", "Bread-shaped quarter"},
	{"Scratching Post Posse", "east", "Upholstery hills"},
	{"Toe Bean Township", "southwest", "Jellybean flats"},
	{"Catnip Gardens", "methow", "The herb district"},
	{"Hairball Heights", "cowlitz-naches", "Upper coughlands"},
	{"Windowsill Watchers", "columbia-basin", "Bird-TV borough"},
	{"Purr Valley", "kittitas", "Rumble country"},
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
	adminEmail = "admin@chonk.local"
	adminRole  = "Administrator"
)

// adminSeedPassword returns the admin password to seed: SEED_ADMIN_PASSWORD if set,
// otherwise a freshly generated random one (printed once after seeding). No
// superuser password is hardcoded anywhere.
func adminSeedPassword() (pw string, generated bool) {
	if pw = os.Getenv("SEED_ADMIN_PASSWORD"); pw != "" {
		return pw, false
	}
	b := make([]byte, 12)
	_, _ = rand.Read(b)
	return base64.RawURLEncoding.EncodeToString(b), true
}

func seed(ctx context.Context, db *pgxpool.Pool) error {
	// Chapters
	for _, c := range chapters {
		if _, err := db.Exec(ctx,
			`INSERT INTO chapters (name, slug, region) VALUES ($1,$2,$3)
			 ON CONFLICT (slug) DO UPDATE SET name=EXCLUDED.name, region=EXCLUDED.region`, c.name, c.slug, c.region); err != nil {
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

	// Admin user — password from SEED_ADMIN_PASSWORD or a generated random one.
	adminPassword, adminPasswordGenerated := adminSeedPassword()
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

	// Optional GA4 measurement ID — pin it at setup via SEED_GA_MEASUREMENT_ID
	// (e.g. "G-XXXXXXXXXX"). Left unset, analytics stays off until configured in
	// the Settings UI. Updates the single org_settings row seeded by migration.
	if ga := os.Getenv("SEED_GA_MEASUREMENT_ID"); ga != "" {
		if _, err := db.Exec(ctx,
			`UPDATE org_settings SET ga_measurement_id=$1, updated_at=now() WHERE id`, ga); err != nil {
			return fmt.Errorf("seed ga measurement id: %w", err)
		}
	}

	// Sample custom field defs on contacts
	customFields := []struct {
		key, label, dataType, group, options string
	}{
		{"breed", "Breed", "select", "Cat Profile",
			`["Tabby","Maine Coon","Siamese","Ragdoll","Persian","Bengal","Sphynx","Orange Tabby","Tuxedo","Calico","Void (Solid Black)","Russian Blue","British Shorthair","Scottish Fold","Munchkin","Chonky Shorthair","Dumpster Gremlin","Business-Casual Tux","Discount Leopard","Single Brain Cell"]`},
		{"tricks", "Tricks Learned", "multiselect", "Cat Profile",
			`["High Five","Sit","Fetch a Hair Tie","Zoomies on Command","Toilet Trained","Opens Doors","Plays Dead for Treats","Knocks Things Off Tables","Comes When Ignored","Advanced Loafing"]`},
		{"collar_size", "Collar Size", "select", "Cat Profile", `["S","M","L","Chonk"]`},
		{"training", "Training Achievement", "text", "Cat Profile", `[]`},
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
		{"Mittens", "Pawsworth", "mittens@chonkmail.example"},
		{"Chonk", "Supreme", "chonk.supreme@chonkmail.example"},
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

	fmt.Printf("seed complete: %d chapters, admin=%s, role=%s\n",
		len(chapters), adminEmail, adminRole)
	if adminPasswordGenerated {
		fmt.Printf("  generated admin password: %s\n  (set SEED_ADMIN_PASSWORD to choose your own)\n", adminPassword)
	}
	return nil
}
