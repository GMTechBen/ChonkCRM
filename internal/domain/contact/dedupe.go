package contact

import "context"

// DupGroup is a set of likely-duplicate contacts sharing a match key.
type DupGroup struct {
	Reason   string        `json:"reason"` // "email" | "name"
	Key      string        `json:"key"`
	Contacts []DupContact  `json:"contacts"`
}

// DupContact is a minimal contact in a duplicate group.
type DupContact struct {
	ID          string `json:"id"`
	DisplayName string `json:"display_name"`
}

// FindDuplicates returns duplicate candidates by shared email and by identical name.
func (s *Service) FindDuplicates(ctx context.Context, limit int) ([]DupGroup, error) {
	if limit <= 0 || limit > 500 {
		limit = 100
	}
	var groups []DupGroup

	// By shared email address.
	rows, err := s.db.Query(ctx, `
		SELECT lower(e.address) AS k,
		       array_agg(DISTINCT c.id::text) AS ids,
		       array_agg(DISTINCT c.display_name) AS names
		FROM emails e JOIN contacts c ON c.id=e.contact_id AND c.deleted_at IS NULL
		GROUP BY lower(e.address) HAVING count(DISTINCT c.id) > 1
		LIMIT $1`, limit)
	if err != nil {
		return nil, err
	}
	for rows.Next() {
		var key string
		var ids, names []string
		if err := rows.Scan(&key, &ids, &names); err != nil {
			rows.Close()
			return nil, err
		}
		groups = append(groups, dupGroup("email", key, ids, names))
	}
	rows.Close()

	// By identical first+last name.
	rows, err = s.db.Query(ctx, `
		SELECT lower(first_name)||' '||lower(last_name) AS k,
		       array_agg(id::text) AS ids,
		       array_agg(display_name) AS names
		FROM contacts
		WHERE deleted_at IS NULL AND first_name IS NOT NULL AND last_name IS NOT NULL
		  AND first_name <> '' AND last_name <> ''
		GROUP BY 1 HAVING count(*) > 1
		LIMIT $1`, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var key string
		var ids, names []string
		if err := rows.Scan(&key, &ids, &names); err != nil {
			return nil, err
		}
		groups = append(groups, dupGroup("name", key, ids, names))
	}
	return groups, rows.Err()
}

func dupGroup(reason, key string, ids, names []string) DupGroup {
	g := DupGroup{Reason: reason, Key: key}
	for i, id := range ids {
		name := ""
		if i < len(names) {
			name = names[i]
		}
		g.Contacts = append(g.Contacts, DupContact{ID: id, DisplayName: name})
	}
	return g
}

// Merge folds the duplicate contact into the primary: all child records are
// reassigned, then the duplicate is soft-deleted. The primary's own fields win.
func (s *Service) Merge(ctx context.Context, primaryID, dupID string) error {
	if primaryID == dupID {
		return invalid("cannot merge a contact into itself")
	}
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)

	// Ensure both exist and are live.
	var n int
	if err := tx.QueryRow(ctx,
		`SELECT count(*) FROM contacts WHERE id IN ($1,$2) AND deleted_at IS NULL`,
		primaryID, dupID).Scan(&n); err != nil {
		return err
	}
	if n != 2 {
		return ErrNotFound
	}

	// Two-param reassignments (both $1=primary and $2=dup are referenced). For
	// list_members/taggables we first move non-conflicting rows to the primary.
	for _, q := range []string{
		`UPDATE emails    SET contact_id=$1 WHERE contact_id=$2`,
		`UPDATE phones    SET contact_id=$1 WHERE contact_id=$2`,
		`UPDATE addresses SET contact_id=$1 WHERE contact_id=$2`,
		`UPDATE notes     SET entity_id=$1  WHERE entity_type='contact' AND entity_id=$2`,
		`UPDATE activities SET contact_id=$1 WHERE contact_id=$2`,
		`UPDATE list_members SET contact_id=$1 WHERE contact_id=$2
		   AND NOT EXISTS (SELECT 1 FROM list_members x WHERE x.list_id=list_members.list_id AND x.contact_id=$1)`,
		`UPDATE taggables SET entity_id=$1 WHERE entity_type='contact' AND entity_id=$2
		   AND NOT EXISTS (SELECT 1 FROM taggables x WHERE x.tag_id=taggables.tag_id AND x.entity_type='contact' AND x.entity_id=$1)`,
		`UPDATE contact_relationships SET contact_a_id=$1 WHERE contact_a_id=$2`,
		`UPDATE contact_relationships SET contact_b_id=$1 WHERE contact_b_id=$2`,
	} {
		if _, err := tx.Exec(ctx, q, primaryID, dupID); err != nil {
			return err
		}
	}
	// Single-param cleanups: drop the dup's leftover (conflicting) links, then
	// any self-relationships created by the reassignment.
	if _, err := tx.Exec(ctx, `DELETE FROM list_members WHERE contact_id=$1`, dupID); err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, `DELETE FROM taggables WHERE entity_type='contact' AND entity_id=$1`, dupID); err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, `DELETE FROM contact_relationships WHERE contact_a_id=contact_b_id`); err != nil {
		return err
	}

	// Soft-delete the duplicate, tagging its source for traceability.
	if _, err := tx.Exec(ctx,
		`UPDATE contacts SET deleted_at=now(), updated_at=now(),
		 source=coalesce(source,'')||' merged_into:'||$1 WHERE id=$2`,
		primaryID, dupID); err != nil {
		return err
	}
	return tx.Commit(ctx)
}
