package contact

import "context"

// Export returns a full JSON-able snapshot of everything the CRM holds about a
// contact (GDPR/CCPA data-access request).
func (s *Service) Export(ctx context.Context, id string) (map[string]any, error) {
	c, err := s.Get(ctx, id)
	if err != nil {
		return nil, err
	}
	out := map[string]any{"contact": c}

	collect := func(key, q string) error {
		rows, err := s.db.Query(ctx, q, id)
		if err != nil {
			return err
		}
		defer rows.Close()
		list := []map[string]any{}
		fds := rows.FieldDescriptions()
		for rows.Next() {
			vals, err := rows.Values()
			if err != nil {
				return err
			}
			m := map[string]any{}
			for i, fd := range fds {
				m[string(fd.Name)] = vals[i]
			}
			list = append(list, m)
		}
		out[key] = list
		return rows.Err()
	}

	if err := collect("notes", `SELECT subject, body, created_at FROM notes WHERE entity_type='contact' AND entity_id=$1`); err != nil {
		return nil, err
	}
	if err := collect("activities", `SELECT type, subject, occurred_at FROM activities WHERE contact_id=$1`); err != nil {
		return nil, err
	}
	if err := collect("orders", `SELECT id::text, status, total_cents, currency, created_at FROM orders WHERE contact_id=$1`); err != nil {
		return nil, err
	}
	if err := collect("memberships", `SELECT type_id::text, start_date, end_date FROM memberships WHERE contact_id=$1`); err != nil {
		return nil, err
	}
	if err := collect("registrations", `SELECT event_id::text, status, amount_cents FROM registrations WHERE contact_id=$1`); err != nil {
		return nil, err
	}
	if err := collect("hours_log", `SELECT hours, source, activity_date FROM hours_log WHERE contact_id=$1`); err != nil {
		return nil, err
	}
	return out, nil
}

// Erase performs a right-to-be-forgotten: strips PII and comms, removes any
// portal login, and soft-deletes the contact. Financial rows (orders/payments)
// are retained for accounting but no longer carry identifying detail.
func (s *Service) Erase(ctx context.Context, id string) error {
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	ct, err := tx.Exec(ctx, `UPDATE contacts SET
		first_name=NULL, last_name=NULL, org_name=NULL, display_name='[erased]',
		birth_date=NULL, custom='{}'::jsonb, do_not_email=true, do_not_phone=true, do_not_sms=true,
		source='erased', updated_at=now(), deleted_at=now()
		WHERE id=$1 AND deleted_at IS NULL`, id)
	if err != nil {
		return err
	}
	if ct.RowsAffected() == 0 {
		return ErrNotFound
	}
	for _, q := range []string{
		`DELETE FROM emails WHERE contact_id=$1`,
		`DELETE FROM phones WHERE contact_id=$1`,
		`DELETE FROM addresses WHERE contact_id=$1`,
		`DELETE FROM notes WHERE entity_type='contact' AND entity_id=$1`,
		`DELETE FROM constituents WHERE contact_id=$1`,
	} {
		if _, err := tx.Exec(ctx, q, id); err != nil {
			return err
		}
	}
	return tx.Commit(ctx)
}
