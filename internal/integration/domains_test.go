//go:build integration

package integration

import (
	"context"
	"testing"

	"gitlab.com/gmtech1/opencrm/internal/domain/events"
	"gitlab.com/gmtech1/opencrm/internal/domain/membership"
	"gitlab.com/gmtech1/opencrm/internal/domain/pledges"
	"gitlab.com/gmtech1/opencrm/internal/testutil"
)

// TestMembershipJoinAndTierChange: join a tier, then switch the record to another
// tier via UpdateMembership.
func TestMembershipJoinAndTierChange(t *testing.T) {
	s := newServices(t)
	ctx := context.Background()
	cid := testutil.NewContact(t, s.DB, "Mem"+testutil.Rand())

	t1, err := s.Membership.CreateType(ctx, membership.MembershipType{Name: "IT Basic " + testutil.Rand(), DurationUnit: "year", DurationInterval: 1})
	if err != nil {
		t.Fatalf("CreateType basic: %v", err)
	}
	t2, err := s.Membership.CreateType(ctx, membership.MembershipType{Name: "IT Plus " + testutil.Rand(), DurationUnit: "year", DurationInterval: 1})
	if err != nil {
		t.Fatalf("CreateType plus: %v", err)
	}
	t.Cleanup(func() {
		_, _ = s.DB.Exec(ctx, `DELETE FROM membership_types WHERE id IN ($1,$2)`, t1.ID, t2.ID)
	})

	m, err := s.Membership.Join(ctx, membership.JoinInput{ContactID: cid, TypeID: t1.ID}, "")
	if err != nil {
		t.Fatalf("Join: %v", err)
	}
	t.Cleanup(func() { _, _ = s.DB.Exec(ctx, `DELETE FROM memberships WHERE id=$1`, m.ID) })
	if m.Status != "current" {
		t.Fatalf("joined membership status=%q, want current", m.Status)
	}

	swapped, err := s.Membership.UpdateMembership(ctx, m.ID, membership.UpdateMembershipInput{TypeID: &t2.ID}, "")
	if err != nil {
		t.Fatalf("UpdateMembership tier change: %v", err)
	}
	if swapped.TypeID != t2.ID {
		t.Errorf("tier change: type=%s, want %s", swapped.TypeID, t2.ID)
	}
}

// TestCommercePurchaseDecrementsInventory: a store purchase decrements on-hand
// stock and opens a fulfillment record.
func TestCommercePurchaseDecrementsInventory(t *testing.T) {
	s := newServices(t)
	ctx := context.Background()

	p, err := s.Commerce.CreateProduct(ctx, "it-prod-"+testutil.Rand(), "IT Product", "physical", nil)
	if err != nil {
		t.Fatalf("CreateProduct: %v", err)
	}
	t.Cleanup(func() { _, _ = s.DB.Exec(ctx, `DELETE FROM products WHERE id=$1`, p.ID) })
	v, err := s.Commerce.AddVariant(ctx, p.ID, "Default", nil, 2500, nil, 10)
	if err != nil {
		t.Fatalf("AddVariant: %v", err)
	}

	order, err := s.Commerce.PublicBuy(ctx, v.ID, 2, "buyer-"+testutil.Rand()+"@example.com", "B", "Uyer", "cash", "", 0, "")
	if err != nil {
		t.Fatalf("PublicBuy: %v", err)
	}
	t.Cleanup(func() { _, _ = s.DB.Exec(ctx, `DELETE FROM orders WHERE id=$1`, order.ID) })

	got, _ := s.Commerce.GetProduct(ctx, p.ID)
	if len(got.Variants) != 1 || got.Variants[0].OnHand != 8 {
		t.Errorf("inventory after buying 2 of 10: %+v, want on_hand 8", got.Variants)
	}
	var fulfillments int
	_ = s.DB.QueryRow(ctx, `SELECT count(*) FROM fulfillments WHERE order_id=$1`, order.ID).Scan(&fulfillments)
	if fulfillments != 1 {
		t.Errorf("fulfillment rows=%d, want 1", fulfillments)
	}
}

// TestEventRegistration: registering a contact increments the event's count.
func TestEventRegistration(t *testing.T) {
	s := newServices(t)
	ctx := context.Background()
	cid := testutil.NewContact(t, s.DB, "Reg"+testutil.Rand())

	ev, err := s.Events.CreateEvent(ctx, events.EventInput{Slug: "it-ev-" + testutil.Rand(), Title: "IT Event", Capacity: 10})
	if err != nil {
		t.Fatalf("CreateEvent: %v", err)
	}
	t.Cleanup(func() { _, _ = s.DB.Exec(ctx, `DELETE FROM events WHERE id=$1`, ev.ID) })

	if _, err := s.Events.Register(ctx, events.RegisterInput{ContactID: cid, EventID: ev.ID}, ""); err != nil {
		t.Fatalf("Register: %v", err)
	}
	got, _ := s.Events.GetEvent(ctx, ev.ID)
	if got.Registered != 1 {
		t.Errorf("registered=%d, want 1", got.Registered)
	}
}

// TestPledgeSchedule: a pledge generates an installment schedule summing to total.
func TestPledgeSchedule(t *testing.T) {
	s := newServices(t)
	ctx := context.Background()
	cid := testutil.NewContact(t, s.DB, "Pledge"+testutil.Rand())

	pl, err := s.Pledges.Create(ctx, pledges.Input{ContactID: cid, AmountCents: 30000, Installments: 3, Frequency: "month"})
	if err != nil {
		t.Fatalf("Create pledge: %v", err)
	}
	t.Cleanup(func() { _, _ = s.DB.Exec(ctx, `DELETE FROM pledges WHERE id=$1`, pl.ID) })

	got, err := s.Pledges.Get(ctx, pl.ID)
	if err != nil {
		t.Fatalf("Get pledge: %v", err)
	}
	if len(got.Schedule) != 3 {
		t.Fatalf("schedule installments=%d, want 3", len(got.Schedule))
	}
	var sum int64
	for _, inst := range got.Schedule {
		sum += inst.AmountCents
	}
	if sum != 30000 {
		t.Errorf("installments sum=%d, want 30000", sum)
	}
}
