package comms

import (
	"context"
	"encoding/json"
	"fmt"
	"time"
)

// Journey is a drip/nurture sequence.
type Journey struct {
	ID           string  `json:"id"`
	Name         string  `json:"name"`
	TriggerEvent *string `json:"trigger_event,omitempty"`
	IsActive     bool    `json:"is_active"`
	Steps        []Step  `json:"steps,omitempty"`
}

// Step is one node in a journey.
type Step struct {
	ID       string         `json:"id"`
	Position int            `json:"position"`
	Kind     string         `json:"kind"`
	Config   map[string]any `json:"config"`
}

// CreateJourney inserts a journey.
func (s *Service) CreateJourney(ctx context.Context, name, triggerEvent string) (*Journey, error) {
	j := &Journey{Name: name, IsActive: true}
	if triggerEvent != "" {
		j.TriggerEvent = &triggerEvent
	}
	err := s.db.QueryRow(ctx, `INSERT INTO journeys (name, trigger_event) VALUES ($1, NULLIF($2,'')) RETURNING id::text`,
		name, triggerEvent).Scan(&j.ID)
	return j, err
}

// AddStep appends a step at the next position.
func (s *Service) AddStep(ctx context.Context, journeyID, kind string, config map[string]any) (*Step, error) {
	if config == nil {
		config = map[string]any{}
	}
	var pos int
	_ = s.db.QueryRow(ctx, `SELECT COALESCE(max(position)+1,0) FROM journey_steps WHERE journey_id=$1`, journeyID).Scan(&pos)
	st := &Step{Position: pos, Kind: kind, Config: config}
	err := s.db.QueryRow(ctx, `INSERT INTO journey_steps (journey_id, position, kind, config)
		VALUES ($1,$2,$3,$4) RETURNING id::text`, journeyID, pos, kind, config).Scan(&st.ID)
	return st, err
}

// ListJourneys returns journeys with their steps.
func (s *Service) ListJourneys(ctx context.Context) ([]Journey, error) {
	rows, err := s.db.Query(ctx, `SELECT id::text, name, trigger_event, is_active FROM journeys ORDER BY created_at DESC`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var js []Journey
	for rows.Next() {
		var j Journey
		if err := rows.Scan(&j.ID, &j.Name, &j.TriggerEvent, &j.IsActive); err != nil {
			return nil, err
		}
		js = append(js, j)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	for i := range js {
		steps, err := s.steps(ctx, js[i].ID)
		if err != nil {
			return nil, err
		}
		js[i].Steps = steps
	}
	if js == nil {
		js = []Journey{}
	}
	return js, nil
}

// GetJourney returns one journey with its steps.
func (s *Service) GetJourney(ctx context.Context, id string) (*Journey, error) {
	var j Journey
	err := s.db.QueryRow(ctx, `SELECT id::text, name, trigger_event, is_active FROM journeys WHERE id=$1`, id).
		Scan(&j.ID, &j.Name, &j.TriggerEvent, &j.IsActive)
	if err != nil {
		return nil, ErrNotFound
	}
	steps, err := s.steps(ctx, id)
	if err != nil {
		return nil, err
	}
	j.Steps = steps
	return &j, nil
}

// UpdateStep replaces a step's kind + config.
func (s *Service) UpdateStep(ctx context.Context, stepID, kind string, config map[string]any) error {
	if config == nil {
		config = map[string]any{}
	}
	ct, err := s.db.Exec(ctx, `UPDATE journey_steps SET kind=$2, config=$3 WHERE id=$1`, stepID, kind, config)
	if err != nil {
		return err
	}
	if ct.RowsAffected() == 0 {
		return ErrNotFound
	}
	return nil
}

// DeleteStep removes a step. Positions may become non-contiguous, which is fine:
// steps are always read ORDER BY position, and enrollment progress is a slice
// index, not the stored position value.
func (s *Service) DeleteStep(ctx context.Context, journeyID, stepID string) error {
	_, err := s.db.Exec(ctx, `DELETE FROM journey_steps WHERE id=$1 AND journey_id=$2`, stepID, journeyID)
	return err
}

// ReorderSteps applies a new ordering (array of step ids in desired order).
// Positions are first bumped out of range to dodge the UNIQUE(journey_id,
// position) constraint during the in-place reshuffle, then set to 0..n-1.
func (s *Service) ReorderSteps(ctx context.Context, journeyID string, orderedIDs []string) error {
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	if _, err := tx.Exec(ctx, `UPDATE journey_steps SET position = position + 100000 WHERE journey_id=$1`, journeyID); err != nil {
		return err
	}
	for i, id := range orderedIDs {
		if _, err := tx.Exec(ctx, `UPDATE journey_steps SET position=$3 WHERE id=$1 AND journey_id=$2`, id, journeyID, i); err != nil {
			return err
		}
	}
	return tx.Commit(ctx)
}

func (s *Service) steps(ctx context.Context, journeyID string) ([]Step, error) {
	rows, err := s.db.Query(ctx, `SELECT id::text, position, kind, config FROM journey_steps
		WHERE journey_id=$1 ORDER BY position`, journeyID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Step{}
	for rows.Next() {
		var st Step
		if err := rows.Scan(&st.ID, &st.Position, &st.Kind, &st.Config); err != nil {
			return nil, err
		}
		out = append(out, st)
	}
	return out, rows.Err()
}

// Enroll adds a contact to a journey (idempotent per contact).
func (s *Service) Enroll(ctx context.Context, journeyID, contactID string) error {
	_, err := s.db.Exec(ctx, `INSERT INTO journey_enrollments (journey_id, contact_id) VALUES ($1,$2)
		ON CONFLICT (journey_id, contact_id) DO NOTHING`, journeyID, contactID)
	return err
}

// EnrollmentRow is a contact's enrollment status in a journey.
type EnrollmentRow struct {
	ContactID   string     `json:"contact_id"`
	ContactName string     `json:"contact_name"`
	Status      string     `json:"status"`
	CurrentStep int        `json:"current_step"`
	NextRunAt   *time.Time `json:"next_run_at,omitempty"`
	UpdatedAt   time.Time  `json:"updated_at"`
}

// Enrollments lists a journey's enrollments with contact names + progress.
func (s *Service) Enrollments(ctx context.Context, journeyID string) ([]EnrollmentRow, error) {
	rows, err := s.db.Query(ctx, `SELECT e.contact_id::text, COALESCE(c.display_name,''), e.status,
		e.current_step, e.next_run_at, e.updated_at
		FROM journey_enrollments e JOIN contacts c ON c.id=e.contact_id
		WHERE e.journey_id=$1 ORDER BY e.updated_at DESC LIMIT 500`, journeyID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []EnrollmentRow{}
	for rows.Next() {
		var r EnrollmentRow
		if err := rows.Scan(&r.ContactID, &r.ContactName, &r.Status, &r.CurrentStep, &r.NextRunAt, &r.UpdatedAt); err != nil {
			return nil, err
		}
		out = append(out, r)
	}
	return out, rows.Err()
}

// Unenroll cancels a contact's active enrollment in a journey.
func (s *Service) Unenroll(ctx context.Context, journeyID, contactID string) error {
	_, err := s.db.Exec(ctx, `UPDATE journey_enrollments SET status='cancelled', updated_at=now()
		WHERE journey_id=$1 AND contact_id=$2`, journeyID, contactID)
	return err
}

// DeleteJourney removes a journey and its steps/enrollments (cascade).
func (s *Service) DeleteJourney(ctx context.Context, id string) error {
	ct, err := s.db.Exec(ctx, `DELETE FROM journeys WHERE id=$1`, id)
	if err != nil {
		return err
	}
	if ct.RowsAffected() == 0 {
		return ErrNotFound
	}
	return nil
}

// EnrollByEvent enrolls a contact into every active journey triggered by an event.
func (s *Service) EnrollByEvent(ctx context.Context, event, contactID string) error {
	if contactID == "" {
		return nil
	}
	rows, err := s.db.Query(ctx, `SELECT id::text FROM journeys WHERE is_active AND trigger_event=$1`, event)
	if err != nil {
		return err
	}
	defer rows.Close()
	var ids []string
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err == nil {
			ids = append(ids, id)
		}
	}
	for _, jid := range ids {
		_ = s.Enroll(ctx, jid, contactID)
	}
	return nil
}

// ProcessDueEnrollments advances active enrollments whose next_run_at has passed.
// Each enrollment runs steps until it hits a wait (schedules the future) or ends.
func (s *Service) ProcessDueEnrollments(ctx context.Context, now time.Time, limit int) (int, error) {
	if limit <= 0 {
		limit = 200
	}
	rows, err := s.db.Query(ctx, `SELECT id::text, journey_id::text, contact_id::text, current_step
		FROM journey_enrollments WHERE status='active' AND next_run_at <= $1 ORDER BY next_run_at LIMIT $2`, now, limit)
	if err != nil {
		return 0, err
	}
	type enr struct{ id, journeyID, contactID string; step int }
	var due []enr
	for rows.Next() {
		var e enr
		if err := rows.Scan(&e.id, &e.journeyID, &e.contactID, &e.step); err != nil {
			rows.Close()
			return 0, err
		}
		due = append(due, e)
	}
	rows.Close()

	processed := 0
	for _, e := range due {
		steps, err := s.steps(ctx, e.journeyID)
		if err != nil {
			return processed, err
		}
		pos := e.step
		for {
			if pos >= len(steps) {
				_, _ = s.db.Exec(ctx, `UPDATE journey_enrollments SET status='completed', updated_at=now() WHERE id=$1`, e.id)
				break
			}
			st := steps[pos]
			if st.Kind == "wait" {
				secs := toInt(st.Config["seconds"])
				_, _ = s.db.Exec(ctx, `UPDATE journey_enrollments SET current_step=$1, next_run_at=$2, updated_at=now() WHERE id=$3`,
					pos+1, now.Add(time.Duration(secs)*time.Second), e.id)
				s.logJourney(ctx, e.id, pos, fmt.Sprintf("wait %ds", secs))
				break
			}
			s.execStep(ctx, e.contactID, st)
			s.logJourney(ctx, e.id, pos, "ran "+st.Kind)
			pos++
			_, _ = s.db.Exec(ctx, `UPDATE journey_enrollments SET current_step=$1, updated_at=now() WHERE id=$2`, pos, e.id)
		}
		processed++
	}
	return processed, nil
}

func (s *Service) execStep(ctx context.Context, contactID string, st Step) {
	switch st.Kind {
	case "email":
		if tid, _ := st.Config["template_id"].(string); tid != "" {
			_ = s.SendEmailToContact(ctx, contactID, tid)
		}
	case "sms":
		if tid, _ := st.Config["template_id"].(string); tid != "" {
			_ = s.SendSMSToContact(ctx, contactID, tid)
		}
	case "slack":
		url, _ := st.Config["webhook_url"].(string)
		text, _ := st.Config["text"].(string)
		_ = postSlack(ctx, url, text)
	case "tag":
		if tag, _ := st.Config["tag_id"].(string); tag != "" {
			_ = s.core.AttachTag(ctx, tag, "contact", contactID)
		}
	}
}

func (s *Service) logJourney(ctx context.Context, enrollmentID string, pos int, detail string) {
	_, _ = s.db.Exec(ctx, `INSERT INTO journey_events (enrollment_id, step_position, detail) VALUES ($1,$2,$3)`,
		enrollmentID, pos, detail)
}

func toInt(v any) int {
	switch n := v.(type) {
	case float64:
		return int(n)
	case int:
		return n
	case json.Number:
		i, _ := n.Int64()
		return int(i)
	default:
		return 0
	}
}
