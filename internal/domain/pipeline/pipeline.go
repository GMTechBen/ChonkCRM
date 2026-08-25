// Package pipeline implements a moves-management / major-gift pipeline: prospects
// (opportunities) move through cultivation stages toward a gift, visualized as a
// Kanban board. Each stage change is logged as a move for the cultivation history.
package pipeline

import (
	"context"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// ErrNotFound is returned when an opportunity is missing.
var ErrNotFound = errors.New("pipeline: not found")

// Stages is the ordered set of moves-management stages.
var Stages = []struct{ Key, Label string }{
	{"identification", "Identification"},
	{"qualification", "Qualification"},
	{"cultivation", "Cultivation"},
	{"solicitation", "Solicitation"},
	{"stewardship", "Stewardship"},
}

func validStage(s string) bool {
	for _, st := range Stages {
		if st.Key == s {
			return true
		}
	}
	return false
}

// Service coordinates the pipeline.
type Service struct{ db *pgxpool.Pool }

// New builds the service.
func New(db *pgxpool.Pool) *Service { return &Service{db: db} }

// PipelineOpportunity is a tracked ask, enriched with contact + owner names.
type PipelineOpportunity struct {
	ID             string     `json:"id"`
	ContactID      string     `json:"contact_id"`
	ContactName    string     `json:"contact_name"`
	OwnerID        *string    `json:"owner_id,omitempty"`
	OwnerName      *string    `json:"owner_name,omitempty"`
	Title          string     `json:"title"`
	Stage          string     `json:"stage"`
	Status         string     `json:"status"`
	AmountCents    int64      `json:"amount_cents"`
	Probability    int        `json:"probability"`
	ExpectedClose  *time.Time `json:"expected_close,omitempty"`
	FundID         *string    `json:"fund_id,omitempty"`
	CampaignID     *string    `json:"campaign_id,omitempty"`
	NextAction     string     `json:"next_action"`
	NextActionDate *time.Time `json:"next_action_date,omitempty"`
	Notes          string     `json:"notes"`
	ClosedAt       *time.Time `json:"closed_at,omitempty"`
	CreatedAt      time.Time  `json:"created_at"`
	UpdatedAt      time.Time  `json:"updated_at"`
	Moves          []PipelineMove `json:"moves,omitempty"`
}

// Move is one logged stage change.
type PipelineMove struct {
	FromStage *string   `json:"from_stage,omitempty"`
	ToStage   *string   `json:"to_stage,omitempty"`
	Note      string    `json:"note"`
	Actor     *string   `json:"actor,omitempty"`
	At        time.Time `json:"at"`
}

// StageColumn is one Kanban column: a stage plus its opportunities and rollups.
type StageColumn struct {
	Stage         string        `json:"stage"`
	Label         string        `json:"label"`
	Count         int           `json:"count"`
	TotalCents    int64         `json:"total_cents"`
	WeightedCents int64         `json:"weighted_cents"`
	Opportunities []PipelineOpportunity `json:"opportunities"`
}

// PipelineBoard is the full Kanban board (open opportunities grouped by stage).
type PipelineBoard struct {
	Columns []StageColumn `json:"columns"`
}

// StageCount is a per-stage rollup for the summary.
type StageCount struct {
	Stage         string `json:"stage"`
	Label         string `json:"label"`
	Count         int64  `json:"count"`
	TotalCents    int64  `json:"total_cents"`
	WeightedCents int64  `json:"weighted_cents"`
}

// PipelineSummary is the pipeline dashboard rollup.
type PipelineSummary struct {
	OpenCount     int64        `json:"open_count"`
	OpenCents     int64        `json:"open_cents"`
	WeightedCents int64        `json:"weighted_cents"`
	WonCount      int64        `json:"won_count"`
	WonYtdCents   int64        `json:"won_ytd_cents"`
	LostCount     int64        `json:"lost_count"`
	ByStage       []StageCount `json:"by_stage"`
}

const cols = `o.id::text, o.contact_id::text, c.display_name, o.owner_id::text, u.display_name,
	o.title, o.stage, o.status, o.amount_cents, o.probability, o.expected_close,
	o.fund_id::text, o.campaign_id::text, o.next_action, o.next_action_date, o.notes,
	o.closed_at, o.created_at, o.updated_at`

const from = `FROM opportunities o
	JOIN contacts c ON c.id=o.contact_id
	LEFT JOIN users u ON u.id=o.owner_id`

func scan(row pgx.Row) (*PipelineOpportunity, error) {
	var o PipelineOpportunity
	err := row.Scan(&o.ID, &o.ContactID, &o.ContactName, &o.OwnerID, &o.OwnerName, &o.Title,
		&o.Stage, &o.Status, &o.AmountCents, &o.Probability, &o.ExpectedClose, &o.FundID,
		&o.CampaignID, &o.NextAction, &o.NextActionDate, &o.Notes, &o.ClosedAt, &o.CreatedAt, &o.UpdatedAt)
	return &o, err
}

// Board returns open opportunities grouped into Kanban columns by stage.
func (s *Service) Board(ctx context.Context) (*PipelineBoard, error) {
	rows, err := s.db.Query(ctx, `SELECT `+cols+` `+from+`
		WHERE o.status='open' ORDER BY o.amount_cents DESC, o.updated_at DESC`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	byStage := map[string][]PipelineOpportunity{}
	for rows.Next() {
		o, err := scan(rows)
		if err != nil {
			return nil, err
		}
		byStage[o.Stage] = append(byStage[o.Stage], *o)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	board := &PipelineBoard{Columns: make([]StageColumn, 0, len(Stages))}
	for _, st := range Stages {
		col := StageColumn{Stage: st.Key, Label: st.Label, Opportunities: byStage[st.Key]}
		if col.Opportunities == nil {
			col.Opportunities = []PipelineOpportunity{}
		}
		for _, o := range col.Opportunities {
			col.Count++
			col.TotalCents += o.AmountCents
			col.WeightedCents += o.AmountCents * int64(o.Probability) / 100
		}
		board.Columns = append(board.Columns, col)
	}
	return board, nil
}

// List returns opportunities, optionally filtered by status/stage/owner/contact.
func (s *Service) List(ctx context.Context, status, stage, ownerID, contactID string) ([]PipelineOpportunity, error) {
	where := "WHERE 1=1"
	args := []any{}
	add := func(clause string, v any) {
		args = append(args, v)
		where += clause + "$" + itoa(len(args))
	}
	if status != "" {
		add(" AND o.status=", status)
	}
	if stage != "" {
		add(" AND o.stage=", stage)
	}
	if ownerID != "" {
		add(" AND o.owner_id=", ownerID)
		where += "::uuid"
	}
	if contactID != "" {
		add(" AND o.contact_id=", contactID)
		where += "::uuid"
	}
	rows, err := s.db.Query(ctx, `SELECT `+cols+` `+from+` `+where+`
		ORDER BY (o.status='open') DESC, o.amount_cents DESC`, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []PipelineOpportunity{}
	for rows.Next() {
		o, err := scan(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, *o)
	}
	return out, rows.Err()
}

// Get returns one opportunity with its move history.
func (s *Service) Get(ctx context.Context, id string) (*PipelineOpportunity, error) {
	o, err := scan(s.db.QueryRow(ctx, `SELECT `+cols+` `+from+` WHERE o.id=$1`, id))
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	rows, err := s.db.Query(ctx, `SELECT a.from_stage, a.to_stage, a.note, u.display_name, a.at
		FROM opportunity_activities a LEFT JOIN users u ON u.id=a.actor_id
		WHERE a.opportunity_id=$1 ORDER BY a.at DESC`, id)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	o.Moves = []PipelineMove{}
	for rows.Next() {
		var m PipelineMove
		if err := rows.Scan(&m.FromStage, &m.ToStage, &m.Note, &m.Actor, &m.At); err != nil {
			return nil, err
		}
		o.Moves = append(o.Moves, m)
	}
	return o, nil
}

// Input creates or updates an opportunity.
type Input struct {
	ContactID      string
	OwnerID        string
	Title          string
	Stage          string
	AmountCents    int64
	Probability    int
	ExpectedClose  string
	FundID         string
	CampaignID     string
	NextAction     string
	NextActionDate string
	Notes          string
}

// Create inserts an opportunity and logs the initial stage.
func (s *Service) Create(ctx context.Context, in Input, actorID string) (*PipelineOpportunity, error) {
	if in.Stage == "" || !validStage(in.Stage) {
		in.Stage = "identification"
	}
	id := ""
	err := s.db.QueryRow(ctx, `INSERT INTO opportunities
		(contact_id, owner_id, title, stage, amount_cents, probability, expected_close,
		 fund_id, campaign_id, next_action, next_action_date, notes)
		VALUES ($1,NULLIF($2,'')::uuid,$3,$4,$5,$6,NULLIF($7,'')::date,
		        NULLIF($8,'')::uuid,NULLIF($9,'')::uuid,$10,NULLIF($11,'')::date,$12)
		RETURNING id::text`,
		in.ContactID, in.OwnerID, in.Title, in.Stage, in.AmountCents, in.Probability, in.ExpectedClose,
		in.FundID, in.CampaignID, in.NextAction, in.NextActionDate, in.Notes).Scan(&id)
	if err != nil {
		return nil, err
	}
	_, _ = s.db.Exec(ctx, `INSERT INTO opportunity_activities (opportunity_id, to_stage, note, actor_id)
		VALUES ($1,$2,'created',NULLIF($3,'')::uuid)`, id, in.Stage, actorID)
	return s.Get(ctx, id)
}

// Update edits an opportunity's fields (not the stage; use Move for that).
func (s *Service) Update(ctx context.Context, id string, in Input) (*PipelineOpportunity, error) {
	ct, err := s.db.Exec(ctx, `UPDATE opportunities SET
		title=COALESCE(NULLIF($2,''),title),
		owner_id=NULLIF($3,'')::uuid,
		amount_cents=$4,
		probability=$5,
		expected_close=NULLIF($6,'')::date,
		fund_id=NULLIF($7,'')::uuid,
		campaign_id=NULLIF($8,'')::uuid,
		next_action=$9,
		next_action_date=NULLIF($10,'')::date,
		notes=$11,
		updated_at=now() WHERE id=$1`,
		id, in.Title, in.OwnerID, in.AmountCents, in.Probability, in.ExpectedClose,
		in.FundID, in.CampaignID, in.NextAction, in.NextActionDate, in.Notes)
	if err != nil {
		return nil, err
	}
	if ct.RowsAffected() == 0 {
		return nil, ErrNotFound
	}
	return s.Get(ctx, id)
}

// Move changes an opportunity's stage (or wins/loses it) and logs the move.
// A toStage of "won" or "lost" closes the opportunity; a real stage re-opens it.
func (s *Service) Move(ctx context.Context, id, toStage, note, actorID string) (*PipelineOpportunity, error) {
	var cur string
	if err := s.db.QueryRow(ctx, `SELECT stage FROM opportunities WHERE id=$1`, id).Scan(&cur); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, ErrNotFound
		}
		return nil, err
	}
	var q string
	switch toStage {
	case "won", "lost":
		q = `UPDATE opportunities SET status=$2, closed_at=now(), updated_at=now() WHERE id=$1`
		if _, err := s.db.Exec(ctx, q, id, toStage); err != nil {
			return nil, err
		}
	default:
		if !validStage(toStage) {
			toStage = cur
		}
		q = `UPDATE opportunities SET stage=$2, status='open', closed_at=NULL, updated_at=now() WHERE id=$1`
		if _, err := s.db.Exec(ctx, q, id, toStage); err != nil {
			return nil, err
		}
	}
	_, _ = s.db.Exec(ctx, `INSERT INTO opportunity_activities (opportunity_id, from_stage, to_stage, note, actor_id)
		VALUES ($1,$2,$3,$4,NULLIF($5,'')::uuid)`, id, cur, toStage, note, actorID)
	return s.Get(ctx, id)
}

// Summary computes pipeline totals for the dashboard header.
func (s *Service) Summary(ctx context.Context) (*PipelineSummary, error) {
	sm := &PipelineSummary{ByStage: []StageCount{}}
	_ = s.db.QueryRow(ctx, `SELECT
		count(*) FILTER (WHERE status='open'),
		COALESCE(sum(amount_cents) FILTER (WHERE status='open'),0),
		COALESCE(sum(amount_cents*probability/100) FILTER (WHERE status='open'),0),
		count(*) FILTER (WHERE status='won'),
		COALESCE(sum(amount_cents) FILTER (WHERE status='won' AND date_trunc('year',closed_at)=date_trunc('year',now())),0),
		count(*) FILTER (WHERE status='lost')
		FROM opportunities`).Scan(&sm.OpenCount, &sm.OpenCents, &sm.WeightedCents,
		&sm.WonCount, &sm.WonYtdCents, &sm.LostCount)
	counts := map[string]StageCount{}
	rows, err := s.db.Query(ctx, `SELECT stage, count(*), COALESCE(sum(amount_cents),0),
		COALESCE(sum(amount_cents*probability/100),0)
		FROM opportunities WHERE status='open' GROUP BY stage`)
	if err == nil {
		for rows.Next() {
			var sc StageCount
			if rows.Scan(&sc.Stage, &sc.Count, &sc.TotalCents, &sc.WeightedCents) == nil {
				counts[sc.Stage] = sc
			}
		}
		rows.Close()
	}
	for _, st := range Stages {
		sc := counts[st.Key]
		sc.Stage, sc.Label = st.Key, st.Label
		sm.ByStage = append(sm.ByStage, sc)
	}
	return sm, nil
}

func itoa(n int) string {
	if n < 10 {
		return string(rune('0' + n))
	}
	return "10"
}
