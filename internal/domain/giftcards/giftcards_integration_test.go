//go:build integration

package giftcards

import (
	"context"
	"testing"

	"gitlab.com/gmtech1/opencrm/internal/platform/adapters/payments"
	"gitlab.com/gmtech1/opencrm/internal/testutil"
)

// TestGiftCardLedger exercises issue → redeem (partial, over-balance) → adjust →
// void and asserts balance + ledger integrity throughout.
func TestGiftCardLedger(t *testing.T) {
	pool := testutil.Pool(t)
	ctx := context.Background()
	s := New(pool, payments.NewMock())

	card, err := s.Issue(ctx, IssueInput{InitialCents: 5000, Scope: "any"})
	if err != nil {
		t.Fatalf("Issue: %v", err)
	}
	t.Cleanup(func() { _, _ = pool.Exec(ctx, `DELETE FROM gift_cards WHERE id=$1`, card.ID) })
	if card.BalanceCents != 5000 || card.InitialCents != 5000 || card.Status != "active" || card.Code == "" {
		t.Fatalf("issued card wrong: %+v", card)
	}

	got, err := s.GetByCode(ctx, card.Code)
	if err != nil || got.ID != card.ID {
		t.Fatalf("GetByCode: %v %+v", err, got)
	}

	// Partial redeem.
	applied, after, err := s.Redeem(ctx, card.Code, 2000, "any", "", nil, nil)
	if err != nil {
		t.Fatalf("Redeem partial: %v", err)
	}
	if applied != 2000 || after.BalanceCents != 3000 {
		t.Fatalf("partial redeem: applied=%d balance=%d, want 2000/3000", applied, after.BalanceCents)
	}

	// Over-balance redeem caps at the remaining balance.
	applied, after, err = s.Redeem(ctx, card.Code, 9999, "any", "", nil, nil)
	if err != nil {
		t.Fatalf("Redeem over: %v", err)
	}
	if applied != 3000 || after.BalanceCents != 0 {
		t.Fatalf("over redeem: applied=%d balance=%d, want 3000/0", applied, after.BalanceCents)
	}

	// No balance left → redeem errors.
	if _, _, err := s.Redeem(ctx, card.Code, 100, "any", "", nil, nil); err == nil {
		t.Fatal("expected error redeeming an empty card")
	}

	// Ledger integrity: transactions' amounts reconcile to the initial value and
	// the final balance_after is 0.
	var totalRedeemed, lastBalanceAfter int64
	rows, err := pool.Query(ctx, `SELECT amount_cents, balance_after_cents FROM gift_card_transactions
		WHERE gift_card_id=$1 AND kind='redeem' ORDER BY created_at`, card.ID)
	if err != nil {
		t.Fatalf("ledger query: %v", err)
	}
	for rows.Next() {
		var amt, bal int64
		_ = rows.Scan(&amt, &bal)
		totalRedeemed += amt
		lastBalanceAfter = bal
	}
	rows.Close()
	// Redeem amounts are stored as negative debits; they must reconcile to the
	// full initial value and drain the balance to zero.
	if totalRedeemed != -5000 {
		t.Errorf("redeemed total %d, want -5000 (ledger doesn't reconcile)", totalRedeemed)
	}
	if lastBalanceAfter != 0 {
		t.Errorf("final balance_after %d, want 0", lastBalanceAfter)
	}
}

func TestGiftCardAdjustAndVoid(t *testing.T) {
	pool := testutil.Pool(t)
	ctx := context.Background()
	s := New(pool, payments.NewMock())

	card, err := s.Issue(ctx, IssueInput{InitialCents: 1000, Scope: "any"})
	if err != nil {
		t.Fatalf("Issue: %v", err)
	}
	t.Cleanup(func() { _, _ = pool.Exec(ctx, `DELETE FROM gift_cards WHERE id=$1`, card.ID) })

	up, err := s.Adjust(ctx, card.ID, 500, "comp", nil)
	if err != nil || up.BalanceCents != 1500 {
		t.Fatalf("Adjust +500: %v balance=%d want 1500", err, up.BalanceCents)
	}
	down, err := s.Adjust(ctx, card.ID, -300, "correction", nil)
	if err != nil || down.BalanceCents != 1200 {
		t.Fatalf("Adjust -300: %v balance=%d want 1200", err, down.BalanceCents)
	}

	voided, err := s.Void(ctx, card.ID, nil)
	if err != nil || voided.Status != "void" {
		t.Fatalf("Void: %v status=%q want void", err, voided.Status)
	}
	if _, _, err := s.Redeem(ctx, card.Code, 100, "any", "", nil, nil); err == nil {
		t.Fatal("expected error redeeming a voided card")
	}
}
