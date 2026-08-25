// Package cases implements CiviCase-style case management: a tracked matter tied
// to a contact with a type, status workflow, priority, and assignee.
package cases

import (
	"context"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// ErrNotFound is returned when a case is missing.
var ErrNotFound = errors.New("cases: not found")

// Service coordinates cases.
type Service struct{ db *pgxpool.Pool }

// New builds the service.
func New(db *pgxpool.Pool) *Service { return &Service{db: db} }

// Named is a case type option.
type CaseType struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}

// Case is a tracked matter, enriched with contact/type/assignee names.
type Case struct {
	ID          string     `json:"id"`
	ContactID   string     `json:"contact_id"`
	ContactName string     `json:"contact_name"`
	CaseTypeID  *string    `json:"case_type_id,omitempty"`
	CaseType    *string    `json:"case_type,omitempty"`
	Subject     string     `json:"subject"`
	Status      string     `json:"status"`
	Priority    string     `json:"priority"`
	AssigneeID  *string    `json:"assignee_id,omitempty"`
	Assignee    *string    `json:"assignee,omitempty"`
	OpenedDate  time.Time  `json:"opened_date"`
	ClosedDate  *time.Time `json:"closed_date,omitempty"`
	Details     string     `json:"details"`
	CreatedAt   time.Time  `json:"created_at"`
}

const cols = `k.id::text, k.contact_id::text, c.display_name, k.case_type_id::text, ct.name,
	k.subject, k.status, k.priority, k.assignee_id::text, u.display_name, k.opened_date, k.closed_date, k.details, k.created_at`

const from = `FROM cases k
	JOIN contacts c ON c.id=k.contact_id
	LEFT JOIN case_types ct ON ct.id=k.case_type_id
	LEFT JOIN users u ON u.id=k.assignee_id`

func scan(row pgx.Row) (*Case, error) {
	var k Case
	err := row.Scan(&k.ID, &k.ContactID, &k.ContactName, &k.CaseTypeID, &k.CaseType, &k.Subject,
		&k.Status, &k.Priority, &k.AssigneeID, &k.Assignee, &k.OpenedDate, &k.ClosedDate, &k.Details, &k.CreatedAt)
	return &k, err
}

// ListTypes returns active case types.
func (s *Service) ListTypes(ctx context.Context) ([]CaseType, error) {
	rows, err := s.db.Query(ctx, `SELECT id::text, name FROM case_types WHERE is_active ORDER BY name`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []CaseType{}
	for rows.Next() {
		var n CaseType
		if err := rows.Scan(&n.ID, &n.Name); err != nil {
			return nil, err
		}
		out = append(out, n)
	}
	return out, rows.Err()
}

// List returns cases, optionally filtered by status or contact.
func (s *Service) List(ctx context.Context, status, contactID string) ([]Case, error) {
	where := "WHERE 1=1"
	args := []any{}
	if status != "" {
		args = append(args, status)
		where += " AND k.status=$1"
	}
	if contactID != "" {
		args = append(args, contactID)
		where += " AND k.contact_id=$" + itoa(len(args)) + "::uuid"
	}
	rows, err := s.db.Query(ctx, `SELECT `+cols+` `+from+` `+where+`
		ORDER BY (k.status='open') DESC, k.opened_date DESC`, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Case{}
	for rows.Next() {
		k, err := scan(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, *k)
	}
	return out, rows.Err()
}

// Get returns one case.
func (s *Service) Get(ctx context.Context, id string) (*Case, error) {
	k, err := scan(s.db.QueryRow(ctx, `SELECT `+cols+` `+from+` WHERE k.id=$1`, id))
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrNotFound
	}
	return k, err
}

// Input creates or updates a case.
type Input struct {
	ContactID  string
	CaseTypeID string
	Subject    string
	Status     string
	Priority   string
	AssigneeID string
	Details    string
}

// Create inserts a case.
func (s *Service) Create(ctx context.Context, in Input) (*Case, error) {
	id := ""
	err := s.db.QueryRow(ctx, `INSERT INTO cases (contact_id, case_type_id, subject, priority, assignee_id, details)
		VALUES ($1,NULLIF($2,'')::uuid,$3,COALESCE(NULLIF($4,''),'normal'),NULLIF($5,'')::uuid,$6) RETURNING id::text`,
		in.ContactID, in.CaseTypeID, in.Subject, in.Priority, in.AssigneeID, in.Details).Scan(&id)
	if err != nil {
		return nil, err
	}
	return s.Get(ctx, id)
}

// Update edits a case; closing stamps closed_date.
func (s *Service) Update(ctx context.Context, id string, in Input) (*Case, error) {
	ct, err := s.db.Exec(ctx, `UPDATE cases SET
		subject=COALESCE(NULLIF($2,''),subject),
		case_type_id=NULLIF($3,'')::uuid,
		status=COALESCE(NULLIF($4,''),status),
		priority=COALESCE(NULLIF($5,''),priority),
		assignee_id=NULLIF($6,'')::uuid,
		details=$7,
		closed_date=CASE WHEN $4 IN ('resolved','closed') THEN COALESCE(closed_date, current_date)
		                 WHEN $4='open' THEN NULL ELSE closed_date END,
		updated_at=now() WHERE id=$1`,
		id, in.Subject, in.CaseTypeID, in.Status, in.Priority, in.AssigneeID, in.Details)
	if err != nil {
		return nil, err
	}
	if ct.RowsAffected() == 0 {
		return nil, ErrNotFound
	}
	return s.Get(ctx, id)
}

// StatusCount is cases per status.
type CaseStatusCount struct {
	Status string `json:"status"`
	Count  int64  `json:"count"`
}

// Stats is the cases dashboard rollup.
type CaseStats struct {
	Open     int64         `json:"open"`
	Resolved int64         `json:"resolved"`
	ByStatus []CaseStatusCount `json:"by_status"`
}

// Stats computes case counts.
func (s *Service) Stats(ctx context.Context) (*CaseStats, error) {
	st := &CaseStats{ByStatus: []CaseStatusCount{}}
	_ = s.db.QueryRow(ctx, `SELECT count(*) FILTER (WHERE status='open'), count(*) FILTER (WHERE status IN ('resolved','closed')) FROM cases`).Scan(&st.Open, &st.Resolved)
	rows, err := s.db.Query(ctx, `SELECT status, count(*) FROM cases GROUP BY status ORDER BY 1`)
	if err == nil {
		for rows.Next() {
			var sc CaseStatusCount
			if rows.Scan(&sc.Status, &sc.Count) == nil {
				st.ByStatus = append(st.ByStatus, sc)
			}
		}
		rows.Close()
	}
	return st, nil
}

func itoa(n int) string {
	if n < 10 {
		return string(rune('0' + n))
	}
	return "10"
}
