package fundraising

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"gitlab.com/gmtech1/opencrm/internal/domain/crmcore"
	"gitlab.com/gmtech1/opencrm/internal/platform/ports"
)

// ErrNotFound is returned when an entity is missing.
var ErrNotFound = errors.New("fundraising: not found")

// ValidationError signals bad input (HTTP 422).
type ValidationError struct{ Msg string }

func (e *ValidationError) Error() string { return e.Msg }

// Service orchestrates fundraising.
type Service struct {
	db   *pgxpool.Pool
	pay  ports.PaymentProcessor
	core *crmcore.Service
}

// NewService builds the fundraising service.
func NewService(db *pgxpool.Pool, pay ports.PaymentProcessor, core *crmcore.Service) *Service {
	return &Service{db: db, pay: pay, core: core}
}

// ---------- Funds ----------

// CreateFund inserts a fund.
func (s *Service) CreateFund(ctx context.Context, name string, code, glCode, chapterID *string, deductible bool) (*Fund, error) {
	f := &Fund{Name: name, Code: code, GLCode: glCode, ChapterID: chapterID, IsDeductible: deductible, IsActive: true}
	err := s.db.QueryRow(ctx,
		`INSERT INTO funds (name, code, gl_code, chapter_id, is_deductible)
		 VALUES ($1,$2,$3,NULLIF($4,'')::uuid,$5) RETURNING id::text`,
		name, code, glCode, deref(chapterID), deductible).Scan(&f.ID)
	return f, err
}

// ListFunds returns active funds.
func (s *Service) ListFunds(ctx context.Context) ([]Fund, error) {
	rows, err := s.db.Query(ctx,
		`SELECT id::text, name, code, gl_code, chapter_id::text, is_deductible, is_active
		 FROM funds WHERE is_active ORDER BY name`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Fund{}
	for rows.Next() {
		var f Fund
		if err := rows.Scan(&f.ID, &f.Name, &f.Code, &f.GLCode, &f.ChapterID, &f.IsDeductible, &f.IsActive); err != nil {
			return nil, err
		}
		out = append(out, f)
	}
	return out, rows.Err()
}

// ---------- Campaigns ----------

// CreateCampaign inserts a campaign.
func (s *Service) CreateCampaign(ctx context.Context, name string, goalCents int64, chapterID *string) (*Campaign, error) {
	c := &Campaign{Name: name, GoalCents: goalCents, Currency: "USD", Status: "active", ChapterID: chapterID}
	err := s.db.QueryRow(ctx,
		`INSERT INTO campaigns (name, goal_cents, chapter_id) VALUES ($1,$2,NULLIF($3,'')::uuid)
		 RETURNING id::text`, name, goalCents, deref(chapterID)).Scan(&c.ID)
	return c, err
}

// UpdateCampaign edits a campaign's editable fields (the campaign creator/editor).
func (s *Service) UpdateCampaign(ctx context.Context, id, name string, description *string, goalCents int64, status string, start, end *time.Time) error {
	if status == "" {
		status = "active"
	}
	ct, err := s.db.Exec(ctx, `UPDATE campaigns SET
		name=$2, description=$3, goal_cents=$4, status=$5, start_date=$6, end_date=$7 WHERE id=$1`,
		id, name, description, goalCents, status, start, end)
	if err != nil {
		return err
	}
	if ct.RowsAffected() == 0 {
		return ErrNotFound
	}
	return nil
}

// ListCampaigns returns campaigns with money raised (completed orders).
func (s *Service) ListCampaigns(ctx context.Context) ([]Campaign, error) {
	rows, err := s.db.Query(ctx, `
		SELECT c.id::text, c.name, c.goal_cents, c.currency, c.status, c.chapter_id::text,
		       COALESCE((SELECT sum(o.total_cents) FROM orders o
		                 WHERE o.campaign_id=c.id AND o.status='completed'),0)
		FROM campaigns c ORDER BY c.created_at DESC`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Campaign{}
	for rows.Next() {
		var c Campaign
		if err := rows.Scan(&c.ID, &c.Name, &c.GoalCents, &c.Currency, &c.Status, &c.ChapterID, &c.RaisedCents); err != nil {
			return nil, err
		}
		out = append(out, c)
	}
	return out, rows.Err()
}

// OrderRow is a compact gift row for the fundraising list (order + donor name).
type OrderRow struct {
	ID          string    `json:"id"`
	ContactID   string    `json:"contact_id"`
	ContactName string    `json:"contact_name"`
	Status      string    `json:"status"`
	TotalCents  int64     `json:"total_cents"`
	Currency    string    `json:"currency"`
	CreatedAt   time.Time `json:"created_at"`
}

// RecentOrders lists the most recent orders across all contacts.
func (s *Service) RecentOrders(ctx context.Context, limit int) ([]OrderRow, error) {
	if limit <= 0 || limit > 500 {
		limit = 100
	}
	rows, err := s.db.Query(ctx, `
		SELECT o.id::text, o.contact_id::text, c.display_name, o.status, o.total_cents, o.currency, o.created_at
		FROM orders o JOIN contacts c ON c.id = o.contact_id
		ORDER BY o.created_at DESC LIMIT $1`, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []OrderRow{}
	for rows.Next() {
		var r OrderRow
		if err := rows.Scan(&r.ID, &r.ContactID, &r.ContactName, &r.Status, &r.TotalCents, &r.Currency, &r.CreatedAt); err != nil {
			return nil, err
		}
		out = append(out, r)
	}
	return out, rows.Err()
}

// CampaignDonor is a single donor's total to a campaign.
type CampaignDonor struct {
	ContactID   string `json:"contact_id"`
	DisplayName string `json:"display_name"`
	Cents       int64  `json:"cents"`
	Gifts       int64  `json:"gifts"`
}

// CampaignDetail is a campaign plus its progress rollup + top donors.
type CampaignDetail struct {
	Campaign   Campaign        `json:"campaign"`
	DonorCount int64           `json:"donor_count"`
	GiftCount  int64           `json:"gift_count"`
	TopDonors  []CampaignDonor `json:"top_donors"`
}

// GetCampaign returns one campaign with raised total + top donors.
func (s *Service) GetCampaign(ctx context.Context, id string) (*CampaignDetail, error) {
	var c Campaign
	err := s.db.QueryRow(ctx, `
		SELECT c.id::text, c.name, c.description, c.goal_cents, c.currency, c.status, c.chapter_id::text,
		       c.start_date, c.end_date,
		       COALESCE((SELECT sum(o.total_cents) FROM orders o
		                 WHERE o.campaign_id=c.id AND o.status='completed'),0)
		FROM campaigns c WHERE c.id=$1`, id).
		Scan(&c.ID, &c.Name, &c.Description, &c.GoalCents, &c.Currency, &c.Status, &c.ChapterID,
			&c.StartDate, &c.EndDate, &c.RaisedCents)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	d := &CampaignDetail{Campaign: c, TopDonors: []CampaignDonor{}}
	_ = s.db.QueryRow(ctx,
		`SELECT count(distinct o.contact_id), count(*) FROM orders o WHERE o.campaign_id=$1 AND o.status='completed'`, id).
		Scan(&d.DonorCount, &d.GiftCount)
	rows, err := s.db.Query(ctx, `
		SELECT o.contact_id::text, ct.display_name, sum(o.total_cents), count(*)
		FROM orders o JOIN contacts ct ON ct.id=o.contact_id
		WHERE o.campaign_id=$1 AND o.status='completed'
		GROUP BY 1,2 ORDER BY 3 DESC LIMIT 10`, id)
	if err != nil {
		return d, nil
	}
	defer rows.Close()
	for rows.Next() {
		var cd CampaignDonor
		if err := rows.Scan(&cd.ContactID, &cd.DisplayName, &cd.Cents, &cd.Gifts); err != nil {
			return d, nil
		}
		d.TopDonors = append(d.TopDonors, cd)
	}
	return d, nil
}

// ---------- Donations / Orders ----------

// RecordDonation creates an order + donation line item + payment. Offline methods
// (cash/check/ach/other) complete immediately; card uses the configured processor.
func (s *Service) RecordDonation(ctx context.Context, in DonationInput, actorID string) (*Order, error) {
	if in.AmountCents <= 0 {
		return nil, &ValidationError{Msg: "amount_cents must be positive"}
	}
	if in.ContactID == "" {
		return nil, &ValidationError{Msg: "contact_id is required"}
	}
	currency := orUSD(in.Currency)
	method := in.Method
	if method == "" {
		method = "cash"
	}

	// Charge (or record) first so we know the payment status.
	var charge ports.ChargeResult
	processor := "manual"
	if method == "card" {
		res, err := s.pay.Charge(ctx, ports.ChargeRequest{
			AmountCents: in.AmountCents, Currency: currency, Method: method,
			Token: in.Token, Description: "Donation",
		})
		if err != nil {
			return nil, err
		}
		charge = res
		processor = s.pay.Name()
	} else {
		charge = ports.ChargeResult{Status: "completed", NetCents: in.AmountCents}
	}

	tx, err := s.db.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)

	orderStatus := "pending"
	if charge.Status == "completed" {
		orderStatus = "completed"
	} else if charge.Status == "failed" {
		orderStatus = "failed"
	}

	var orderID string
	if err := tx.QueryRow(ctx, `INSERT INTO orders
		(contact_id, status, currency, total_cents, source, campaign_id, chapter_id,
		 donation_page_id, p2p_page_id)
		VALUES ($1,$2,$3,$4,NULLIF($5,''),NULLIF($6,'')::uuid,NULLIF($7,'')::uuid,
		        NULLIF($8,'')::uuid,NULLIF($9,'')::uuid) RETURNING id::text`,
		in.ContactID, orderStatus, currency, in.AmountCents, in.Source,
		deref(in.CampaignID), deref(in.ChapterID), deref(in.DonationPageID), deref(in.P2PPageID)).Scan(&orderID); err != nil {
		return nil, err
	}
	if _, err := tx.Exec(ctx, `INSERT INTO order_items
		(order_id, kind, label, amount_cents, fund_id, non_deductible_cents)
		VALUES ($1,'donation','Donation',$2,NULLIF($3,'')::uuid,$4)`,
		orderID, in.AmountCents, deref(in.FundID), in.NonDeductibleCents); err != nil {
		return nil, err
	}
	var paymentID string
	if err := tx.QueryRow(ctx, `INSERT INTO payments
		(order_id, contact_id, amount_cents, currency, method, processor, processor_txn_id,
		 status, fee_cents, net_cents, check_number)
		VALUES ($1,$2,$3,$4,$5,$6,NULLIF($7,''),$8,$9,$10,NULLIF($11,'')) RETURNING id::text`,
		orderID, in.ContactID, in.AmountCents, currency, method, processor, charge.ProcessorTxnID,
		charge.Status, charge.FeeCents, charge.NetCents, in.CheckNumber).Scan(&paymentID); err != nil {
		return nil, err
	}
	if in.SoftCreditContactID != nil && *in.SoftCreditContactID != "" {
		if _, err := tx.Exec(ctx,
			`INSERT INTO soft_credits (payment_id, contact_id, amount_cents) VALUES ($1,$2,$3)`,
			paymentID, *in.SoftCreditContactID, in.AmountCents); err != nil {
			return nil, err
		}
	}
	// Auto-generate a gift receipt record for completed gifts.
	if orderStatus == "completed" {
		deductible := in.AmountCents - in.NonDeductibleCents
		if _, err := tx.Exec(ctx,
			`INSERT INTO receipts (contact_id, order_id, kind, deductible_cents, currency, issued_at)
			 VALUES ($1,$2,'gift',$3,$4,now())`,
			in.ContactID, orderID, deductible, currency); err != nil {
			return nil, err
		}
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}

	// Best-effort activity on the timeline.
	if orderStatus == "completed" {
		subj := fmt.Sprintf("Donation %s", money(in.AmountCents, currency))
		_, _ = s.core.CreateActivity(ctx, crmcore.Activity{
			ContactID: in.ContactID, Type: "donation", Subject: &subj,
			CreatedBy: nonEmptyPtr(actorID),
		})
	}
	return s.GetOrder(ctx, orderID)
}

// LineItem is one line of a generic order (used by commerce/events checkout).
type LineItem struct {
	Kind               string  // donation|event_registration|membership|product
	Label              string
	AmountCents        int64
	Quantity           int
	FundID             *string
	EntityType         *string
	EntityID           *string
	NonDeductibleCents int64
}

// PlaceOrderInput places a multi-line order and charges it once.
type PlaceOrderInput struct {
	ContactID  string
	Currency   string
	Items      []LineItem
	Method     string
	Token      string
	Source     string
	CampaignID *string
	ChapterID  *string
}

// PlaceOrder creates an order + items + a single payment on the shared rails.
// Donations, event fees, memberships, and merch all funnel through here.
func (s *Service) PlaceOrder(ctx context.Context, in PlaceOrderInput, actorID string) (*Order, error) {
	if in.ContactID == "" {
		return nil, &ValidationError{Msg: "contact_id is required"}
	}
	var total int64
	for _, it := range in.Items {
		q := it.Quantity
		if q <= 0 {
			q = 1
		}
		total += it.AmountCents * int64(q)
	}
	if total < 0 {
		return nil, &ValidationError{Msg: "order total cannot be negative"}
	}
	currency := orUSD(in.Currency)
	method := in.Method
	if method == "" {
		method = "card"
	}

	var charge ports.ChargeResult
	processor := "manual"
	if method == "card" && total > 0 {
		res, err := s.pay.Charge(ctx, ports.ChargeRequest{
			AmountCents: total, Currency: currency, Method: method, Token: in.Token, Description: in.Source,
		})
		if err != nil {
			return nil, err
		}
		charge = res
		processor = s.pay.Name()
	} else {
		charge = ports.ChargeResult{Status: "completed", NetCents: total}
	}

	tx, err := s.db.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)

	orderStatus := "completed"
	if charge.Status == "failed" {
		orderStatus = "failed"
	} else if charge.Status == "pending" {
		orderStatus = "pending"
	}

	var orderID string
	if err := tx.QueryRow(ctx, `INSERT INTO orders
		(contact_id, status, currency, total_cents, source, campaign_id, chapter_id)
		VALUES ($1,$2,$3,$4,NULLIF($5,''),NULLIF($6,'')::uuid,NULLIF($7,'')::uuid) RETURNING id::text`,
		in.ContactID, orderStatus, currency, total, in.Source, deref(in.CampaignID), deref(in.ChapterID)).Scan(&orderID); err != nil {
		return nil, err
	}
	for _, it := range in.Items {
		q := it.Quantity
		if q <= 0 {
			q = 1
		}
		if _, err := tx.Exec(ctx, `INSERT INTO order_items
			(order_id, kind, label, amount_cents, quantity, fund_id, non_deductible_cents, entity_type, entity_id)
			VALUES ($1,$2,$3,$4,$5,NULLIF($6,'')::uuid,$7,$8,NULLIF($9,'')::uuid)`,
			orderID, it.Kind, it.Label, it.AmountCents, q, deref(it.FundID),
			it.NonDeductibleCents, it.EntityType, deref(it.EntityID)); err != nil {
			return nil, err
		}
	}
	if total > 0 {
		if _, err := tx.Exec(ctx, `INSERT INTO payments
			(order_id, contact_id, amount_cents, currency, method, processor, processor_txn_id, status, fee_cents, net_cents)
			VALUES ($1,$2,$3,$4,$5,$6,NULLIF($7,''),$8,$9,$10)`,
			orderID, in.ContactID, total, currency, method, processor, charge.ProcessorTxnID,
			charge.Status, charge.FeeCents, charge.NetCents); err != nil {
			return nil, err
		}
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}

	if orderStatus == "completed" && s.core != nil {
		subj := fmt.Sprintf("Order %s", money(total, currency))
		_, _ = s.core.CreateActivity(ctx, crmcore.Activity{
			ContactID: in.ContactID, Type: "order", Subject: &subj, CreatedBy: nonEmptyPtr(actorID),
		})
	}
	return s.GetOrder(ctx, orderID)
}

// GetOrder loads an order with items and payments.
func (s *Service) GetOrder(ctx context.Context, id string) (*Order, error) {
	var o Order
	err := s.db.QueryRow(ctx,
		`SELECT id::text, contact_id::text, status, currency, total_cents, source,
		        campaign_id::text, chapter_id::text, created_at
		 FROM orders WHERE id=$1`, id).
		Scan(&o.ID, &o.ContactID, &o.Status, &o.Currency, &o.TotalCents, &o.Source,
			&o.CampaignID, &o.ChapterID, &o.CreatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	if err := s.loadOrderChildren(ctx, &o); err != nil {
		return nil, err
	}
	return &o, nil
}

func (s *Service) loadOrderChildren(ctx context.Context, o *Order) error {
	irows, err := s.db.Query(ctx,
		`SELECT id::text, kind, label, amount_cents, quantity, fund_id::text, non_deductible_cents
		 FROM order_items WHERE order_id=$1`, o.ID)
	if err != nil {
		return err
	}
	for irows.Next() {
		var it OrderItem
		if err := irows.Scan(&it.ID, &it.Kind, &it.Label, &it.AmountCents, &it.Quantity, &it.FundID, &it.NonDeductibleCents); err != nil {
			irows.Close()
			return err
		}
		o.Items = append(o.Items, it)
	}
	irows.Close()

	prows, err := s.db.Query(ctx,
		`SELECT id::text, order_id::text, contact_id::text, amount_cents, currency, method, processor,
		        processor_txn_id, status, fee_cents, net_cents, received_at
		 FROM payments WHERE order_id=$1 ORDER BY received_at`, o.ID)
	if err != nil {
		return err
	}
	defer prows.Close()
	for prows.Next() {
		var p Payment
		if err := prows.Scan(&p.ID, &p.OrderID, &p.ContactID, &p.AmountCents, &p.Currency, &p.Method,
			&p.Processor, &p.ProcessorTxnID, &p.Status, &p.FeeCents, &p.NetCents, &p.ReceivedAt); err != nil {
			return err
		}
		o.Payments = append(o.Payments, p)
	}
	return prows.Err()
}

// GivingHistory returns a contact's orders (newest first) with items + payments.
func (s *Service) GivingHistory(ctx context.Context, contactID string) ([]Order, error) {
	rows, err := s.db.Query(ctx,
		`SELECT id::text FROM orders WHERE contact_id=$1 ORDER BY created_at DESC LIMIT 200`, contactID)
	if err != nil {
		return nil, err
	}
	var ids []string
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			rows.Close()
			return nil, err
		}
		ids = append(ids, id)
	}
	rows.Close()
	out := []Order{}
	for _, id := range ids {
		o, err := s.GetOrder(ctx, id)
		if err != nil {
			return nil, err
		}
		out = append(out, *o)
	}
	return out, nil
}

// RefundPayment refunds a payment (full if amountCents<=0).
func (s *Service) RefundPayment(ctx context.Context, paymentID string, amountCents int64, reason string) error {
	var p Payment
	err := s.db.QueryRow(ctx,
		`SELECT id::text, order_id::text, amount_cents, processor, processor_txn_id, status
		 FROM payments WHERE id=$1`, paymentID).
		Scan(&p.ID, &p.OrderID, &p.AmountCents, &p.Processor, &p.ProcessorTxnID, &p.Status)
	if errors.Is(err, pgx.ErrNoRows) {
		return ErrNotFound
	}
	if err != nil {
		return err
	}
	if amountCents <= 0 || amountCents > p.AmountCents {
		amountCents = p.AmountCents
	}
	var refundProcID string
	if p.Processor != "manual" && p.ProcessorTxnID != nil && *p.ProcessorTxnID != "" {
		res, err := s.pay.Refund(ctx, ports.RefundRequest{
			ProcessorTxnID: *p.ProcessorTxnID, AmountCents: amountCents, Reason: reason,
		})
		if err != nil {
			return err
		}
		refundProcID = res.ProcessorRefundID
	}
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	if _, err := tx.Exec(ctx,
		`INSERT INTO refunds (payment_id, amount_cents, reason, processor_refund_id)
		 VALUES ($1,$2,NULLIF($3,''),NULLIF($4,''))`,
		paymentID, amountCents, reason, refundProcID); err != nil {
		return err
	}
	full := amountCents >= p.AmountCents
	payStatus := "partially_refunded"
	orderStatus := "partially_refunded"
	if full {
		payStatus, orderStatus = "refunded", "refunded"
	}
	if _, err := tx.Exec(ctx, `UPDATE payments SET status=$1 WHERE id=$2`, payStatus, paymentID); err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, `UPDATE orders SET status=$1, updated_at=now() WHERE id=$2`, orderStatus, p.OrderID); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

// ---------- Recurring ----------

// CreateRecurringPlan schedules a recurring gift.
func (s *Service) CreateRecurringPlan(ctx context.Context, in RecurringInput) (*RecurringPlan, error) {
	if in.AmountCents <= 0 {
		return nil, &ValidationError{Msg: "amount_cents must be positive"}
	}
	freq := in.Frequency
	if freq == "" {
		freq = "month"
	}
	iv := in.IntervalCount
	if iv <= 0 {
		iv = 1
	}
	start := time.Now()
	if in.StartAt != nil {
		start = *in.StartAt
	}
	processor := "manual"
	if in.Token != "" {
		processor = s.pay.Name()
	}
	var id string
	err := s.db.QueryRow(ctx, `INSERT INTO recurring_plans
		(contact_id, amount_cents, currency, frequency, interval_count, fund_id, campaign_id,
		 processor, payment_token, next_run_at, installments_total)
		VALUES ($1,$2,$3,$4,$5,NULLIF($6,'')::uuid,NULLIF($7,'')::uuid,$8,NULLIF($9,''),$10,$11)
		RETURNING id::text`,
		in.ContactID, in.AmountCents, orUSD(in.Currency), freq, iv, deref(in.FundID),
		deref(in.CampaignID), processor, in.Token, start, in.InstallmentsTotal).Scan(&id)
	if err != nil {
		return nil, err
	}
	return s.getRecurring(ctx, id)
}

func (s *Service) getRecurring(ctx context.Context, id string) (*RecurringPlan, error) {
	var p RecurringPlan
	err := s.db.QueryRow(ctx, `SELECT id::text, contact_id::text, amount_cents, currency, frequency,
		interval_count, fund_id::text, campaign_id::text, processor, status, next_run_at,
		installments_total, installments_done, failure_count FROM recurring_plans WHERE id=$1`, id).
		Scan(&p.ID, &p.ContactID, &p.AmountCents, &p.Currency, &p.Frequency, &p.IntervalCount,
			&p.FundID, &p.CampaignID, &p.Processor, &p.Status, &p.NextRunAt,
			&p.InstallmentsTotal, &p.InstallmentsDone, &p.FailureCount)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrNotFound
	}
	return &p, err
}

// ListRecurring returns a contact's recurring plans.
func (s *Service) ListRecurring(ctx context.Context, contactID string) ([]RecurringPlan, error) {
	rows, err := s.db.Query(ctx, `SELECT id::text FROM recurring_plans WHERE contact_id=$1 ORDER BY created_at DESC`, contactID)
	if err != nil {
		return nil, err
	}
	var ids []string
	for rows.Next() {
		var id string
		_ = rows.Scan(&id)
		ids = append(ids, id)
	}
	rows.Close()
	out := []RecurringPlan{}
	for _, id := range ids {
		p, err := s.getRecurring(ctx, id)
		if err != nil {
			return nil, err
		}
		out = append(out, *p)
	}
	return out, nil
}

// ChargeDueRecurring processes active plans whose next_run_at has passed. Returns
// the number of plans processed. Used by the recurring-billing job.
func (s *Service) ChargeDueRecurring(ctx context.Context, now time.Time, limit int) (int, error) {
	if limit <= 0 {
		limit = 100
	}
	rows, err := s.db.Query(ctx,
		`SELECT id::text FROM recurring_plans
		 WHERE status='active' AND next_run_at IS NOT NULL AND next_run_at <= $1
		 ORDER BY next_run_at LIMIT $2`, now, limit)
	if err != nil {
		return 0, err
	}
	var ids []string
	for rows.Next() {
		var id string
		_ = rows.Scan(&id)
		ids = append(ids, id)
	}
	rows.Close()

	processed := 0
	for _, id := range ids {
		if err := s.chargeOnePlan(ctx, id); err != nil {
			// Record failure, keep going.
			_, _ = s.db.Exec(ctx,
				`UPDATE recurring_plans SET failure_count=failure_count+1, updated_at=now(),
				 status=CASE WHEN failure_count+1 >= 3 THEN 'failed' ELSE status END WHERE id=$1`, id)
			continue
		}
		processed++
	}
	return processed, nil
}

func (s *Service) chargeOnePlan(ctx context.Context, id string) error {
	p, err := s.getRecurring(ctx, id)
	if err != nil {
		return err
	}
	_, err = s.RecordDonation(ctx, DonationInput{
		ContactID: p.ContactID, AmountCents: p.AmountCents, Currency: p.Currency,
		FundID: p.FundID, CampaignID: p.CampaignID, Method: "card",
		Source: "recurring",
	}, "")
	if err != nil {
		return err
	}
	next := advance(now(p), p.Frequency, p.IntervalCount)
	done := p.InstallmentsDone + 1
	status := "active"
	var nextPtr any = next
	if p.InstallmentsTotal > 0 && done >= p.InstallmentsTotal {
		status = "completed"
		nextPtr = nil
	}
	_, err = s.db.Exec(ctx,
		`UPDATE recurring_plans SET installments_done=$1, next_run_at=$2, status=$3,
		 failure_count=0, updated_at=now() WHERE id=$4`, done, nextPtr, status, id)
	return err
}

// Summary aggregates completed giving over a date range.
func (s *Service) Summary(ctx context.Context, from, to time.Time) (*Summary, error) {
	sum := &Summary{ByFund: []SummaryBucket{}, ByCampaign: []SummaryBucket{}}
	if err := s.db.QueryRow(ctx,
		`SELECT COALESCE(sum(amount_cents),0), count(*) FROM payments
		 WHERE status='completed' AND received_at >= $1 AND received_at < $2`, from, to).
		Scan(&sum.TotalCents, &sum.Count); err != nil {
		return nil, err
	}
	frows, err := s.db.Query(ctx, `
		SELECT COALESCE(f.id::text,'unassigned'), COALESCE(f.name,'Unassigned'),
		       COALESCE(sum(oi.amount_cents),0), count(*)
		FROM order_items oi JOIN orders o ON o.id=oi.order_id
		LEFT JOIN funds f ON f.id=oi.fund_id
		WHERE o.status='completed' AND o.created_at >= $1 AND o.created_at < $2
		GROUP BY 1,2 ORDER BY 3 DESC`, from, to)
	if err != nil {
		return nil, err
	}
	for frows.Next() {
		var b SummaryBucket
		if err := frows.Scan(&b.Key, &b.Label, &b.Cents, &b.Count); err != nil {
			frows.Close()
			return nil, err
		}
		sum.ByFund = append(sum.ByFund, b)
	}
	frows.Close()

	crows, err := s.db.Query(ctx, `
		SELECT COALESCE(c.id::text,'none'), COALESCE(c.name,'No campaign'),
		       COALESCE(sum(o.total_cents),0), count(*)
		FROM orders o LEFT JOIN campaigns c ON c.id=o.campaign_id
		WHERE o.status='completed' AND o.created_at >= $1 AND o.created_at < $2
		GROUP BY 1,2 ORDER BY 3 DESC`, from, to)
	if err != nil {
		return nil, err
	}
	defer crows.Close()
	for crows.Next() {
		var b SummaryBucket
		if err := crows.Scan(&b.Key, &b.Label, &b.Cents, &b.Count); err != nil {
			return nil, err
		}
		sum.ByCampaign = append(sum.ByCampaign, b)
	}
	return sum, crows.Err()
}

// LapsedDonor is a donor who has stopped giving (LYBUNT/SYBUNT lists).
type LapsedDonor struct {
	ContactID     string     `json:"contact_id"`
	DisplayName   string     `json:"display_name"`
	LastGift      *time.Time `json:"last_gift,omitempty"`
	LifetimeCents int64      `json:"lifetime_cents"`
}

// Retention is the donor-retention + LYBUNT/SYBUNT analytics bundle.
type Retention struct {
	ThisYearDonors int64         `json:"this_year_donors"`
	LastYearDonors int64         `json:"last_year_donors"`
	RetainedCount  int64         `json:"retained_count"`
	RetentionRate  float64       `json:"retention_rate"` // 0-100
	LybuntCount    int64         `json:"lybunt_count"`
	SybuntCount    int64         `json:"sybunt_count"`
	Lybunt         []LapsedDonor `json:"lybunt"`
	Sybunt         []LapsedDonor `json:"sybunt"`
}

// Retention computes retention rate + LYBUNT (gave last year, not this) and
// SYBUNT (gave some prior year, not this) donor lists.
func (s *Service) Retention(ctx context.Context) (*Retention, error) {
	r := &Retention{Lybunt: []LapsedDonor{}, Sybunt: []LapsedDonor{}}
	_ = s.db.QueryRow(ctx, `
		WITH gy AS (
			SELECT contact_id, extract(year FROM received_at)::int AS yr
			FROM payments WHERE status='completed'
		),
		this AS (SELECT DISTINCT contact_id FROM gy WHERE yr = extract(year FROM now())::int),
		last AS (SELECT DISTINCT contact_id FROM gy WHERE yr = extract(year FROM now())::int - 1)
		SELECT (SELECT count(*) FROM this), (SELECT count(*) FROM last),
		       (SELECT count(*) FROM last l WHERE EXISTS (SELECT 1 FROM this t WHERE t.contact_id=l.contact_id))`).
		Scan(&r.ThisYearDonors, &r.LastYearDonors, &r.RetainedCount)
	if r.LastYearDonors > 0 {
		r.RetentionRate = float64(r.RetainedCount) / float64(r.LastYearDonors) * 100
	}

	load := func(lastYearOnly bool) ([]LapsedDonor, int64, error) {
		yearCond := "extract(year FROM p.received_at)::int = extract(year FROM now())::int - 1"
		if !lastYearOnly {
			yearCond = "extract(year FROM p.received_at)::int < extract(year FROM now())::int"
		}
		rows, err := s.db.Query(ctx, `
			SELECT c.id::text, c.display_name, max(p.received_at), sum(p.amount_cents)
			FROM payments p JOIN contacts c ON c.id=p.contact_id
			WHERE p.status='completed' AND `+yearCond+`
			  AND c.deleted_at IS NULL
			  AND NOT EXISTS (SELECT 1 FROM payments p2 WHERE p2.contact_id=p.contact_id
			      AND p2.status='completed' AND extract(year FROM p2.received_at)::int = extract(year FROM now())::int)
			GROUP BY c.id, c.display_name ORDER BY sum(p.amount_cents) DESC`)
		if err != nil {
			return nil, 0, err
		}
		defer rows.Close()
		out := []LapsedDonor{}
		for rows.Next() {
			var d LapsedDonor
			if err := rows.Scan(&d.ContactID, &d.DisplayName, &d.LastGift, &d.LifetimeCents); err != nil {
				return nil, 0, err
			}
			out = append(out, d)
		}
		return out, int64(len(out)), rows.Err()
	}
	var err error
	if r.Lybunt, r.LybuntCount, err = load(true); err != nil {
		return nil, err
	}
	if r.Sybunt, r.SybuntCount, err = load(false); err != nil {
		return nil, err
	}
	if len(r.Lybunt) > 50 {
		r.Lybunt = r.Lybunt[:50]
	}
	if len(r.Sybunt) > 50 {
		r.Sybunt = r.Sybunt[:50]
	}
	return r, nil
}

// DashboardStats is the KPI rollup for the command-center dashboard.
type DashboardStats struct {
	RaisedYTDCents       int64 `json:"raised_ytd_cents"`
	Raised30dCents       int64 `json:"raised_30d_cents"`
	Gifts30d             int64 `json:"gifts_30d"`
	Donors30d            int64 `json:"donors_30d"`
	ActiveMembers        int64 `json:"active_members"`
	ActiveRecurring      int64 `json:"active_recurring"`
	RecurringMonthlyCents int64 `json:"recurring_monthly_cents"`
	UpcomingEvents       int64 `json:"upcoming_events"`
	TotalContacts        int64 `json:"total_contacts"`
}

// Dashboard computes headline KPIs in a handful of cheap aggregate queries.
func (s *Service) Dashboard(ctx context.Context) (*DashboardStats, error) {
	d := &DashboardStats{}
	q := func(dst *int64, sql string) error { return s.db.QueryRow(ctx, sql).Scan(dst) }
	if err := q(&d.RaisedYTDCents,
		`SELECT COALESCE(sum(amount_cents),0) FROM payments WHERE status='completed' AND received_at >= date_trunc('year', now())`); err != nil {
		return nil, err
	}
	if err := s.db.QueryRow(ctx,
		`SELECT COALESCE(sum(amount_cents),0), count(*), count(distinct contact_id)
		 FROM payments WHERE status='completed' AND received_at >= now() - interval '30 days'`).
		Scan(&d.Raised30dCents, &d.Gifts30d, &d.Donors30d); err != nil {
		return nil, err
	}
	if err := q(&d.ActiveMembers,
		`SELECT count(*) FROM memberships WHERE end_date IS NULL OR end_date >= current_date`); err != nil {
		return nil, err
	}
	if err := s.db.QueryRow(ctx,
		`SELECT count(*), COALESCE(sum(CASE frequency
		    WHEN 'year' THEN amount_cents/12 WHEN 'week' THEN amount_cents*52/12
		    WHEN 'day' THEN amount_cents*30 ELSE amount_cents END),0)
		 FROM recurring_plans WHERE status='active'`).
		Scan(&d.ActiveRecurring, &d.RecurringMonthlyCents); err != nil {
		return nil, err
	}
	if err := q(&d.UpcomingEvents,
		`SELECT count(*) FROM events WHERE status='active' AND start_at >= now()`); err != nil {
		return nil, err
	}
	if err := q(&d.TotalContacts, `SELECT count(*) FROM contacts WHERE deleted_at IS NULL`); err != nil {
		return nil, err
	}
	return d, nil
}

// TrendPoint is one month of giving for the trend chart.
type TrendPoint struct {
	Month string `json:"month"` // YYYY-MM
	Cents int64  `json:"cents"`
	Count int64  `json:"count"`
}

// GivingTrend returns completed-gift totals per month for the last n months
// (gap-filled so months with no gifts still appear as zero).
func (s *Service) GivingTrend(ctx context.Context, months int) ([]TrendPoint, error) {
	if months <= 0 || months > 36 {
		months = 12
	}
	rows, err := s.db.Query(ctx,
		`SELECT to_char(m, 'YYYY-MM'), COALESCE(sum(p.amount_cents),0), count(p.id)
		 FROM generate_series(date_trunc('month', now()) - make_interval(months => $1 - 1),
		                      date_trunc('month', now()), interval '1 month') m
		 LEFT JOIN payments p ON p.status='completed' AND date_trunc('month', p.received_at) = m
		 GROUP BY m ORDER BY m`, months)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []TrendPoint{}
	for rows.Next() {
		var t TrendPoint
		if err := rows.Scan(&t.Month, &t.Cents, &t.Count); err != nil {
			return nil, err
		}
		out = append(out, t)
	}
	return out, rows.Err()
}

// --- helpers ---

func advance(base time.Time, freq string, n int) time.Time {
	if n <= 0 {
		n = 1
	}
	switch freq {
	case "day":
		return base.AddDate(0, 0, n)
	case "week":
		return base.AddDate(0, 0, 7*n)
	case "year":
		return base.AddDate(n, 0, 0)
	default:
		return base.AddDate(0, n, 0)
	}
}

func now(p *RecurringPlan) time.Time {
	if p.NextRunAt != nil {
		return *p.NextRunAt
	}
	return time.Now()
}

func money(cents int64, cur string) string {
	return fmt.Sprintf("%s %.2f", cur, float64(cents)/100)
}

func deref(s *string) string {
	if s == nil {
		return ""
	}
	return *s
}

func nonEmptyPtr(s string) *string {
	if s == "" {
		return nil
	}
	return &s
}

func orUSD(c string) string {
	if c == "" {
		return "USD"
	}
	return c
}
