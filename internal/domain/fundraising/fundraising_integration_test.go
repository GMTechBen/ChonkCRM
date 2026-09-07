//go:build integration

package fundraising

import (
	"context"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"gitlab.com/gmtech1/opencrm/internal/domain/crmcore"
	"gitlab.com/gmtech1/opencrm/internal/platform/adapters/payments"
	"gitlab.com/gmtech1/opencrm/internal/testutil"
)

func newSvc(t *testing.T) (*Service, *pgxpool.Pool) {
	pool := testutil.Pool(t)
	return NewService(pool, payments.NewMock(), crmcore.New(pool)), pool
}

// TestRecordDonationCreatesOrderAndReceipt covers the core money path: a completed
// donation produces an order + payment + a gift receipt with the right deductible.
func TestRecordDonationCreatesOrderAndReceipt(t *testing.T) {
	s, pool := newSvc(t)
	ctx := context.Background()
	cid := testutil.NewContact(t, pool, "Donor"+testutil.Rand())

	o, err := s.RecordDonation(ctx, DonationInput{
		ContactID: cid, AmountCents: 10000, Method: "cash", NonDeductibleCents: 2000, Source: "itest",
	}, "")
	if err != nil {
		t.Fatalf("RecordDonation: %v", err)
	}
	t.Cleanup(func() { _, _ = pool.Exec(ctx, `DELETE FROM orders WHERE id=$1`, o.ID) })
	if o.Status != "completed" || o.TotalCents != 10000 {
		t.Fatalf("order: status=%q total=%d, want completed/10000", o.Status, o.TotalCents)
	}
	full, _ := s.GetOrder(ctx, o.ID)
	if len(full.Payments) != 1 || full.Payments[0].AmountCents != 10000 {
		t.Fatalf("payments: %+v", full.Payments)
	}

	rec, err := s.OrderReceipt(ctx, o.ID)
	if err != nil || rec == nil {
		t.Fatalf("OrderReceipt: %v %v", err, rec)
	}
	if rec.DeductibleCents != 8000 { // 10000 - 2000 non-deductible
		t.Errorf("receipt deductible=%d, want 8000", rec.DeductibleCents)
	}

	// Annual statement aggregates this year's deductible donations.
	ann, err := s.IssueAnnualReceipt(ctx, cid, time.Now().Year())
	if err != nil {
		t.Fatalf("IssueAnnualReceipt: %v", err)
	}
	if ann.DeductibleCents < 8000 {
		t.Errorf("annual deductible=%d, want >= 8000", ann.DeductibleCents)
	}
}

// TestSoftCreditsAndMatchingGifts covers the attribution add-ons on an order.
func TestSoftCreditsAndMatchingGifts(t *testing.T) {
	s, pool := newSvc(t)
	ctx := context.Background()
	donor := testutil.NewContact(t, pool, "D"+testutil.Rand())
	solicitor := testutil.NewContact(t, pool, "S"+testutil.Rand())

	o, err := s.RecordDonation(ctx, DonationInput{ContactID: donor, AmountCents: 20000, Method: "card", Token: "tok", Source: "itest"}, "")
	if err != nil {
		t.Fatalf("RecordDonation: %v", err)
	}
	t.Cleanup(func() { _, _ = pool.Exec(ctx, `DELETE FROM orders WHERE id=$1`, o.ID) })

	if _, err := s.AddSoftCreditToOrder(ctx, o.ID, solicitor, 20000, "solicited"); err != nil {
		t.Fatalf("AddSoftCreditToOrder: %v", err)
	}
	mg, err := s.AddMatchingGiftToOrder(ctx, o.ID, nil, 20000)
	if err != nil {
		t.Fatalf("AddMatchingGiftToOrder: %v", err)
	}
	if mg.Status != "pending" {
		t.Errorf("new matching gift status=%q, want pending", mg.Status)
	}
	if _, err := s.UpdateMatchingGift(ctx, mg.ID, "received", nil); err != nil {
		t.Fatalf("UpdateMatchingGift: %v", err)
	}

	full, _ := s.GetOrder(ctx, o.ID)
	if len(full.SoftCredits) != 1 || full.SoftCredits[0].ContactID != solicitor {
		t.Errorf("soft credits: %+v", full.SoftCredits)
	}
	if len(full.MatchingGifts) != 1 || full.MatchingGifts[0].Status != "received" {
		t.Errorf("matching gifts: %+v", full.MatchingGifts)
	}
}

// TestRecurringLifecycle covers create → pause → resume (reschedules next run).
func TestRecurringLifecycle(t *testing.T) {
	s, pool := newSvc(t)
	ctx := context.Background()
	cid := testutil.NewContact(t, pool, "Sust"+testutil.Rand())

	p, err := s.CreateRecurringPlan(ctx, RecurringInput{ContactID: cid, AmountCents: 2500, Frequency: "month"})
	if err != nil {
		t.Fatalf("CreateRecurringPlan: %v", err)
	}
	t.Cleanup(func() { _, _ = pool.Exec(ctx, `DELETE FROM recurring_plans WHERE id=$1`, p.ID) })
	if p.Status != "active" {
		t.Fatalf("new plan status=%q, want active", p.Status)
	}

	paused := "paused"
	up, err := s.UpdateRecurringPlan(ctx, p.ID, RecurringUpdateInput{Status: &paused})
	if err != nil || up.Status != "paused" {
		t.Fatalf("pause: %v status=%q", err, up.Status)
	}

	// Resume with a cleared schedule reschedules next_run_at into the future.
	_, _ = pool.Exec(ctx, `UPDATE recurring_plans SET next_run_at=NULL WHERE id=$1`, p.ID)
	active := "active"
	res, err := s.UpdateRecurringPlan(ctx, p.ID, RecurringUpdateInput{Status: &active})
	if err != nil || res.Status != "active" {
		t.Fatalf("resume: %v status=%q", err, res.Status)
	}
	if res.NextRunAt == nil || !res.NextRunAt.After(time.Now()) {
		t.Errorf("resume did not reschedule next_run_at into the future: %v", res.NextRunAt)
	}
}
