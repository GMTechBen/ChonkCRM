// Package grants implements the grants pipeline: foundation/government grant
// records tracked from prospect through award, reporting, and close, with
// deadline tracking and a pipeline rollup for the dashboard.
package grants

import (
	"context"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// ErrNotFound is returned when a grant is missing.
var ErrNotFound = errors.New("grants: not found")

// Service coordinates grants.
type Service struct{ db *pgxpool.Pool }

// New builds the service.
func New(db *pgxpool.Pool) *Service { return &Service{db: db} }

// Grant is a single grant record.
type Grant struct {
	ID                   string     `json:"id"`
	Name                 string     `json:"name"`
	Grantor              string     `json:"grantor"`
	Program              string     `json:"program"`
	Status               string     `json:"status"`
	AmountRequestedCents int64      `json:"amount_requested_cents"`
	AmountAwardedCents   int64      `json:"amount_awarded_cents"`
	Currency             string     `json:"currency"`
	FundID               *string    `json:"fund_id,omitempty"`
	ContactID            *string    `json:"contact_id,omitempty"`
	SubmittedDate        *time.Time `json:"submitted_date,omitempty"`
	DecisionDate         *time.Time `json:"decision_date,omitempty"`
	ReportDueDate        *time.Time `json:"report_due_date,omitempty"`
	Notes                string     `json:"notes"`
	CreatedAt            time.Time  `json:"created_at"`
}

const cols = `id::text, name, grantor, program, status, amount_requested_cents, amount_awarded_cents,
	currency, fund_id::text, contact_id::text, submitted_date, decision_date, report_due_date, notes, created_at`

func scan(row pgx.Row) (*Grant, error) {
	var g Grant
	err := row.Scan(&g.ID, &g.Name, &g.Grantor, &g.Program, &g.Status, &g.AmountRequestedCents,
		&g.AmountAwardedCents, &g.Currency, &g.FundID, &g.ContactID, &g.SubmittedDate,
		&g.DecisionDate, &g.ReportDueDate, &g.Notes, &g.CreatedAt)
	return &g, err
}

// List returns all grants (newest first).
func (s *Service) List(ctx context.Context) ([]Grant, error) {
	rows, err := s.db.Query(ctx, `SELECT `+cols+` FROM grants ORDER BY created_at DESC`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Grant{}
	for rows.Next() {
		g, err := scan(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, *g)
	}
	return out, rows.Err()
}

// Get returns one grant by id.
func (s *Service) Get(ctx context.Context, id string) (*Grant, error) {
	g, err := scan(s.db.QueryRow(ctx, `SELECT `+cols+` FROM grants WHERE id=$1`, id))
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrNotFound
	}
	return g, err
}

// Input creates or updates a grant.
type Input struct {
	Name                 string
	Grantor              string
	Program              string
	Status               string
	AmountRequestedCents int64
	AmountAwardedCents   int64
	FundID               string
	SubmittedDate        string
	DecisionDate         string
	ReportDueDate        string
	Notes                string
}

func parseDate(s string) *time.Time {
	if t, err := time.Parse("2006-01-02", s); err == nil {
		return &t
	}
	return nil
}

// Create inserts a grant.
func (s *Service) Create(ctx context.Context, in Input) (*Grant, error) {
	if in.Status == "" {
		in.Status = "prospect"
	}
	id := ""
	err := s.db.QueryRow(ctx, `INSERT INTO grants
		(name, grantor, program, status, amount_requested_cents, amount_awarded_cents,
		 fund_id, submitted_date, decision_date, report_due_date, notes)
		VALUES ($1,$2,$3,$4,$5,$6,NULLIF($7,'')::uuid,$8,$9,$10,$11) RETURNING id::text`,
		in.Name, in.Grantor, in.Program, in.Status, in.AmountRequestedCents, in.AmountAwardedCents,
		in.FundID, parseDate(in.SubmittedDate), parseDate(in.DecisionDate), parseDate(in.ReportDueDate), in.Notes).Scan(&id)
	if err != nil {
		return nil, err
	}
	return s.Get(ctx, id)
}

// Update edits a grant.
func (s *Service) Update(ctx context.Context, id string, in Input) (*Grant, error) {
	if in.Status == "" {
		in.Status = "prospect"
	}
	ct, err := s.db.Exec(ctx, `UPDATE grants SET
		name=$2, grantor=$3, program=$4, status=$5, amount_requested_cents=$6, amount_awarded_cents=$7,
		fund_id=NULLIF($8,'')::uuid, submitted_date=$9, decision_date=$10, report_due_date=$11, notes=$12, updated_at=now()
		WHERE id=$1`,
		id, in.Name, in.Grantor, in.Program, in.Status, in.AmountRequestedCents, in.AmountAwardedCents,
		in.FundID, parseDate(in.SubmittedDate), parseDate(in.DecisionDate), parseDate(in.ReportDueDate), in.Notes)
	if err != nil {
		return nil, err
	}
	if ct.RowsAffected() == 0 {
		return nil, ErrNotFound
	}
	return s.Get(ctx, id)
}

// Delete removes a grant.
func (s *Service) Delete(ctx context.Context, id string) error {
	ct, err := s.db.Exec(ctx, `DELETE FROM grants WHERE id=$1`, id)
	if err != nil {
		return err
	}
	if ct.RowsAffected() == 0 {
		return ErrNotFound
	}
	return nil
}

// StatusCount is grants + pipeline value in a status.
type StatusCount struct {
	Status string `json:"status"`
	Count  int64  `json:"count"`
	Cents  int64  `json:"cents"`
}

// Deadline is an upcoming grant report/decision date.
type Deadline struct {
	ID      string    `json:"id"`
	Name    string    `json:"name"`
	Grantor string    `json:"grantor"`
	DueDate time.Time `json:"due_date"`
	Kind    string    `json:"kind"`
}

// Stats is the grants dashboard rollup.
type PipelineStats struct {
	TotalAwardedCents  int64         `json:"total_awarded_cents"`
	PipelineCents      int64         `json:"pipeline_cents"`     // requested, not yet awarded/declined
	OpenCount          int64         `json:"open_count"`
	ByStatus           []StatusCount `json:"by_status"`
	UpcomingDeadlines  []Deadline    `json:"upcoming_deadlines"`
}

// Stats computes the grants pipeline rollup.
func (s *Service) Stats(ctx context.Context) (*PipelineStats, error) {
	st := &PipelineStats{ByStatus: []StatusCount{}, UpcomingDeadlines: []Deadline{}}
	_ = s.db.QueryRow(ctx, `SELECT
		COALESCE(sum(amount_awarded_cents) FILTER (WHERE status IN ('awarded','reporting','closed')),0),
		COALESCE(sum(amount_requested_cents) FILTER (WHERE status IN ('prospect','applied')),0),
		count(*) FILTER (WHERE status IN ('prospect','applied','awarded','reporting'))
		FROM grants`).Scan(&st.TotalAwardedCents, &st.PipelineCents, &st.OpenCount)

	rows, err := s.db.Query(ctx, `SELECT status, count(*),
		COALESCE(sum(CASE WHEN status IN ('awarded','reporting','closed') THEN amount_awarded_cents ELSE amount_requested_cents END),0)
		FROM grants GROUP BY status ORDER BY 1`)
	if err == nil {
		for rows.Next() {
			var sc StatusCount
			if rows.Scan(&sc.Status, &sc.Count, &sc.Cents) == nil {
				st.ByStatus = append(st.ByStatus, sc)
			}
		}
		rows.Close()
	}

	drows, err := s.db.Query(ctx, `SELECT id::text, name, grantor, report_due_date, 'report'
		FROM grants WHERE report_due_date IS NOT NULL AND report_due_date >= current_date
		ORDER BY report_due_date LIMIT 8`)
	if err == nil {
		for drows.Next() {
			var d Deadline
			if drows.Scan(&d.ID, &d.Name, &d.Grantor, &d.DueDate, &d.Kind) == nil {
				st.UpcomingDeadlines = append(st.UpcomingDeadlines, d)
			}
		}
		drows.Close()
	}
	return st, nil
}
