// Package pledges implements CiviPledge-style pledges: a total commitment split
// into a scheduled series of installments, with payments recorded as real gifts.
package pledges

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"gitlab.com/gmtech1/opencrm/internal/domain/fundraising"
)

// ErrNotFound is returned when a pledge/installment is missing.
var ErrNotFound = errors.New("pledges: not found")

// Service coordinates pledges.
type Service struct {
	db *pgxpool.Pool
	fr *fundraising.Service
}

// New builds the service.
func New(db *pgxpool.Pool, fr *fundraising.Service) *Service { return &Service{db: db, fr: fr} }

// Installment is one scheduled payment of a pledge.
type Installment struct {
	ID          string     `json:"id"`
	Seq         int        `json:"seq"`
	DueDate     time.Time  `json:"due_date"`
	AmountCents int64      `json:"amount_cents"`
	Status      string     `json:"status"`
	PaidDate    *time.Time `json:"paid_date,omitempty"`
	OrderID     *string    `json:"order_id,omitempty"`
}

// Pledge is a commitment, enriched with contact name + progress.
type Pledge struct {
	ID          string        `json:"id"`
	ContactID   string        `json:"contact_id"`
	ContactName string        `json:"contact_name"`
	AmountCents int64         `json:"amount_cents"`
	Currency    string        `json:"currency"`
	Installments int          `json:"installments"`
	Frequency   string        `json:"frequency"`
	StartDate   time.Time     `json:"start_date"`
	Status      string        `json:"status"`
	FundID      *string       `json:"fund_id,omitempty"`
	CampaignID  *string       `json:"campaign_id,omitempty"`
	Notes       string        `json:"notes"`
	PaidCents   int64         `json:"paid_cents"`
	CreatedAt   time.Time     `json:"created_at"`
	Schedule    []Installment `json:"schedule,omitempty"`
}

func advance(base time.Time, freq string, n int) time.Time {
	switch freq {
	case "week":
		return base.AddDate(0, 0, 7*n)
	case "quarter":
		return base.AddDate(0, 3*n, 0)
	case "year":
		return base.AddDate(n, 0, 0)
	default: // month
		return base.AddDate(0, n, 0)
	}
}

// Input creates a pledge.
type Input struct {
	ContactID    string
	AmountCents  int64
	Installments int
	Frequency    string
	StartDate    string
	FundID       string
	CampaignID   string
	Notes        string
}

// Create inserts a pledge and generates its installment schedule.
func (s *Service) Create(ctx context.Context, in Input) (*Pledge, error) {
	if in.Installments < 1 {
		in.Installments = 1
	}
	if in.Frequency == "" {
		in.Frequency = "month"
	}
	start := time.Now()
	if t, err := time.Parse("2006-01-02", in.StartDate); err == nil {
		start = t
	}
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)
	id := ""
	err = tx.QueryRow(ctx, `INSERT INTO pledges
		(contact_id, amount_cents, installments, frequency, start_date, fund_id, campaign_id, notes)
		VALUES ($1,$2,$3,$4,$5,NULLIF($6,'')::uuid,NULLIF($7,'')::uuid,$8) RETURNING id::text`,
		in.ContactID, in.AmountCents, in.Installments, in.Frequency, start, in.FundID, in.CampaignID, in.Notes).Scan(&id)
	if err != nil {
		return nil, err
	}
	per := in.AmountCents / int64(in.Installments)
	for i := 0; i < in.Installments; i++ {
		amt := per
		if i == in.Installments-1 { // last installment takes the remainder
			amt = in.AmountCents - per*int64(in.Installments-1)
		}
		if _, err := tx.Exec(ctx, `INSERT INTO pledge_installments (pledge_id, seq, due_date, amount_cents)
			VALUES ($1,$2,$3,$4)`, id, i+1, advance(start, in.Frequency, i), amt); err != nil {
			return nil, err
		}
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}
	return s.Get(ctx, id)
}

const listCols = `p.id::text, p.contact_id::text, c.display_name, p.amount_cents, p.currency,
	p.installments, p.frequency, p.start_date, p.status, p.fund_id::text, p.campaign_id::text, p.notes,
	COALESCE((SELECT sum(amount_cents) FROM pledge_installments i WHERE i.pledge_id=p.id AND i.status='paid'),0), p.created_at`

func scanPledge(row pgx.Row) (*Pledge, error) {
	var p Pledge
	err := row.Scan(&p.ID, &p.ContactID, &p.ContactName, &p.AmountCents, &p.Currency, &p.Installments,
		&p.Frequency, &p.StartDate, &p.Status, &p.FundID, &p.CampaignID, &p.Notes, &p.PaidCents, &p.CreatedAt)
	return &p, err
}

// List returns pledges (newest first).
func (s *Service) List(ctx context.Context) ([]Pledge, error) {
	rows, err := s.db.Query(ctx, `SELECT `+listCols+` FROM pledges p JOIN contacts c ON c.id=p.contact_id ORDER BY p.created_at DESC`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Pledge{}
	for rows.Next() {
		p, err := scanPledge(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, *p)
	}
	return out, rows.Err()
}

// Get returns one pledge with its schedule.
func (s *Service) Get(ctx context.Context, id string) (*Pledge, error) {
	p, err := scanPledge(s.db.QueryRow(ctx, `SELECT `+listCols+` FROM pledges p JOIN contacts c ON c.id=p.contact_id WHERE p.id=$1`, id))
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	rows, err := s.db.Query(ctx, `SELECT id::text, seq, due_date, amount_cents, status, paid_date, order_id::text
		FROM pledge_installments WHERE pledge_id=$1 ORDER BY seq`, id)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	p.Schedule = []Installment{}
	for rows.Next() {
		var it Installment
		if err := rows.Scan(&it.ID, &it.Seq, &it.DueDate, &it.AmountCents, &it.Status, &it.PaidDate, &it.OrderID); err != nil {
			return nil, err
		}
		p.Schedule = append(p.Schedule, it)
	}
	return p, nil
}

// UpdateInput carries editable pledge fields (all optional).
type UpdateInput struct {
	Status     *string `json:"status,omitempty"` // planned|active|completed|cancelled
	Notes      *string `json:"notes,omitempty"`
	FundID     *string `json:"fund_id,omitempty"`
	CampaignID *string `json:"campaign_id,omitempty"`
}

// Update applies partial edits to a pledge (status, notes, designation). The
// installment schedule is not regenerated.
func (s *Service) Update(ctx context.Context, id string, in UpdateInput) (*Pledge, error) {
	sets := []string{"updated_at=now()"}
	args := []any{}
	add := func(frag string, v any) { args = append(args, v); sets = append(sets, fmt.Sprintf(frag, len(args))) }
	if in.Status != nil {
		switch *in.Status {
		case "planned", "active", "completed", "cancelled":
		default:
			return nil, errors.New("invalid status")
		}
		add("status=$%d", *in.Status)
	}
	if in.Notes != nil {
		add("notes=$%d", *in.Notes)
	}
	if in.FundID != nil {
		add("fund_id=NULLIF($%d,'')::uuid", *in.FundID)
	}
	if in.CampaignID != nil {
		add("campaign_id=NULLIF($%d,'')::uuid", *in.CampaignID)
	}
	args = append(args, id)
	ct, err := s.db.Exec(ctx, fmt.Sprintf("UPDATE pledges SET %s WHERE id=$%d", strings.Join(sets, ", "), len(args)), args...)
	if err != nil {
		return nil, err
	}
	if ct.RowsAffected() == 0 {
		return nil, ErrNotFound
	}
	return s.Get(ctx, id)
}

// Pay marks an installment paid and records the gift through the order model.
func (s *Service) Pay(ctx context.Context, pledgeID, installmentID, method, actorID string) error {
	var amount int64
	var contactID, currency string
	var fundID *string
	err := s.db.QueryRow(ctx, `SELECT i.amount_cents, p.contact_id::text, p.currency, p.fund_id::text
		FROM pledge_installments i JOIN pledges p ON p.id=i.pledge_id
		WHERE i.id=$1 AND i.pledge_id=$2 AND i.status='pending'`, installmentID, pledgeID).Scan(&amount, &contactID, &currency, &fundID)
	if errors.Is(err, pgx.ErrNoRows) {
		return ErrNotFound
	}
	if err != nil {
		return err
	}
	if method == "" {
		method = "check"
	}
	_ = currency
	order, err := s.fr.RecordDonation(ctx, fundraising.DonationInput{
		ContactID: contactID, AmountCents: amount, FundID: fundID, Method: method,
	}, actorID)
	if err != nil {
		return err
	}
	if _, err := s.db.Exec(ctx, `UPDATE pledge_installments SET status='paid', paid_date=current_date, order_id=$2 WHERE id=$1`,
		installmentID, order.ID); err != nil {
		return err
	}
	// Auto-complete the pledge when every installment is paid.
	_, _ = s.db.Exec(ctx, `UPDATE pledges SET status='completed', updated_at=now()
		WHERE id=$1 AND NOT EXISTS (SELECT 1 FROM pledge_installments WHERE pledge_id=$1 AND status='pending')`, pledgeID)
	return nil
}

// Stats is the pledges dashboard rollup.
type PledgeStats struct {
	TotalPledgedCents int64 `json:"total_pledged_cents"`
	PaidCents         int64 `json:"paid_cents"`
	OutstandingCents  int64 `json:"outstanding_cents"`
	DueThisMonthCents int64 `json:"due_this_month_cents"`
	ActiveCount       int64 `json:"active_count"`
}

// Stats computes pledge totals.
func (s *Service) Stats(ctx context.Context) (*PledgeStats, error) {
	st := &PledgeStats{}
	_ = s.db.QueryRow(ctx, `SELECT
		COALESCE(sum(amount_cents),0), count(*) FILTER (WHERE status='active')
		FROM pledges WHERE status IN ('active','completed')`).Scan(&st.TotalPledgedCents, &st.ActiveCount)
	_ = s.db.QueryRow(ctx, `SELECT
		COALESCE(sum(amount_cents) FILTER (WHERE status='paid'),0),
		COALESCE(sum(amount_cents) FILTER (WHERE status='pending'),0),
		COALESCE(sum(amount_cents) FILTER (WHERE status='pending' AND date_trunc('month',due_date)=date_trunc('month',now())),0)
		FROM pledge_installments`).Scan(&st.PaidCents, &st.OutstandingCents, &st.DueThisMonthCents)
	return st, nil
}
