// Package tasks implements assignable to-dos / reminders, optionally tied to a
// contact — the gift-officer workflow backbone.
package tasks

import (
	"context"
	"errors"
	"strconv"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// ErrNotFound is returned when a task is missing.
var ErrNotFound = errors.New("tasks: not found")

// Service coordinates tasks.
type Service struct{ db *pgxpool.Pool }

// New builds the service.
func New(db *pgxpool.Pool) *Service { return &Service{db: db} }

// Task is a to-do, enriched with assignee + contact names for display.
type Task struct {
	ID           string     `json:"id"`
	Title        string     `json:"title"`
	Notes        string     `json:"notes"`
	Status       string     `json:"status"`
	Priority     string     `json:"priority"`
	DueDate      *time.Time `json:"due_date,omitempty"`
	AssigneeID   *string    `json:"assignee_id,omitempty"`
	AssigneeName *string    `json:"assignee_name,omitempty"`
	ContactID    *string    `json:"contact_id,omitempty"`
	ContactName  *string    `json:"contact_name,omitempty"`
	CompletedAt  *time.Time `json:"completed_at,omitempty"`
	CreatedAt    time.Time  `json:"created_at"`
}

const cols = `t.id::text, t.title, t.notes, t.status, t.priority, t.due_date,
	t.assignee_id::text, u.display_name, t.contact_id::text, c.display_name, t.completed_at, t.created_at`

const from = `FROM tasks t
	LEFT JOIN users u ON u.id = t.assignee_id
	LEFT JOIN contacts c ON c.id = t.contact_id`

func scan(row pgx.Row) (*Task, error) {
	var t Task
	err := row.Scan(&t.ID, &t.Title, &t.Notes, &t.Status, &t.Priority, &t.DueDate,
		&t.AssigneeID, &t.AssigneeName, &t.ContactID, &t.ContactName, &t.CompletedAt, &t.CreatedAt)
	return &t, err
}

// Filter narrows a task list.
type Filter struct {
	AssigneeID string
	ContactID  string
	Status     string // open|done|cancelled; "" = all
	Mine       string // when set, assignee = this user id
}

// List returns tasks (open first, then by due date).
func (s *Service) List(ctx context.Context, f Filter) ([]Task, error) {
	where := "WHERE 1=1"
	args := []any{}
	add := func(cond string, v any) { args = append(args, v); where += cond }
	assignee := f.AssigneeID
	if f.Mine != "" {
		assignee = f.Mine
	}
	if assignee != "" {
		add(" AND t.assignee_id = $"+itoa(len(args)+1)+"::uuid", assignee)
	}
	if f.ContactID != "" {
		add(" AND t.contact_id = $"+itoa(len(args)+1)+"::uuid", f.ContactID)
	}
	if f.Status != "" {
		add(" AND t.status = $"+itoa(len(args)+1), f.Status)
	}
	rows, err := s.db.Query(ctx, `SELECT `+cols+` `+from+` `+where+`
		ORDER BY (t.status='open') DESC, t.due_date NULLS LAST, t.created_at DESC`, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Task{}
	for rows.Next() {
		t, err := scan(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, *t)
	}
	return out, rows.Err()
}

// Get returns one task by id.
func (s *Service) Get(ctx context.Context, id string) (*Task, error) {
	t, err := scan(s.db.QueryRow(ctx, `SELECT `+cols+` `+from+` WHERE t.id=$1`, id))
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrNotFound
	}
	return t, err
}

// Input creates or updates a task.
type Input struct {
	Title      string
	Notes      string
	Priority   string
	DueDate    string
	AssigneeID string
	ContactID  string
	Status     string
}

func parseDate(s string) *time.Time {
	if t, err := time.Parse("2006-01-02", s); err == nil {
		return &t
	}
	return nil
}

// Create inserts a task.
func (s *Service) Create(ctx context.Context, in Input, createdBy string) (*Task, error) {
	if in.Priority == "" {
		in.Priority = "normal"
	}
	id := ""
	err := s.db.QueryRow(ctx, `INSERT INTO tasks (title, notes, priority, due_date, assignee_id, contact_id, created_by)
		VALUES ($1,$2,$3,$4,NULLIF($5,'')::uuid,NULLIF($6,'')::uuid,NULLIF($7,'')::uuid) RETURNING id::text`,
		in.Title, in.Notes, in.Priority, parseDate(in.DueDate), in.AssigneeID, in.ContactID, createdBy).Scan(&id)
	if err != nil {
		return nil, err
	}
	return s.Get(ctx, id)
}

// Update edits a task; setting status=done stamps completed_at.
func (s *Service) Update(ctx context.Context, id string, in Input) (*Task, error) {
	var completed any
	if in.Status == "done" {
		completed = time.Now()
	}
	ct, err := s.db.Exec(ctx, `UPDATE tasks SET
		title=COALESCE(NULLIF($2,''), title),
		notes=$3, priority=COALESCE(NULLIF($4,''), priority), due_date=$5,
		assignee_id=NULLIF($6,'')::uuid,
		status=COALESCE(NULLIF($7,''), status),
		completed_at=CASE WHEN $7='done' THEN $8 WHEN $7 IN ('open','cancelled') THEN NULL ELSE completed_at END,
		updated_at=now() WHERE id=$1`,
		id, in.Title, in.Notes, in.Priority, parseDate(in.DueDate), in.AssigneeID, in.Status, completed)
	if err != nil {
		return nil, err
	}
	if ct.RowsAffected() == 0 {
		return nil, ErrNotFound
	}
	return s.Get(ctx, id)
}

// Delete removes a task.
func (s *Service) Delete(ctx context.Context, id string) error {
	ct, err := s.db.Exec(ctx, `DELETE FROM tasks WHERE id=$1`, id)
	if err != nil {
		return err
	}
	if ct.RowsAffected() == 0 {
		return ErrNotFound
	}
	return nil
}

// Counts is the my-tasks rollup for the dashboard.
type Counts struct {
	Open     int64 `json:"open"`
	Overdue  int64 `json:"overdue"`
	DueToday int64 `json:"due_today"`
}

// MyCounts returns open/overdue/due-today counts for a user.
func (s *Service) MyCounts(ctx context.Context, userID string) (*Counts, error) {
	c := &Counts{}
	err := s.db.QueryRow(ctx, `SELECT
		count(*) FILTER (WHERE status='open'),
		count(*) FILTER (WHERE status='open' AND due_date < current_date),
		count(*) FILTER (WHERE status='open' AND due_date = current_date)
		FROM tasks WHERE assignee_id=$1`, userID).Scan(&c.Open, &c.Overdue, &c.DueToday)
	return c, err
}

func itoa(n int) string { return strconv.Itoa(n) }
