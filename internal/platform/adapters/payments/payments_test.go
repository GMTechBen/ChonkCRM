package payments

import (
	"context"
	"testing"

	"gitlab.com/gmtech1/opencrm/internal/platform/ports"
)

func TestManualCharge(t *testing.T) {
	res, err := NewManual().Charge(context.Background(), ports.ChargeRequest{AmountCents: 5000})
	if err != nil {
		t.Fatal(err)
	}
	if res.Status != "completed" {
		t.Errorf("status = %q, want completed", res.Status)
	}
	// Offline gifts have no fee; net equals gross.
	if res.FeeCents != 0 || res.NetCents != 5000 {
		t.Errorf("manual fee/net = %d/%d, want 0/5000", res.FeeCents, res.NetCents)
	}
}

func TestMockChargeAppliesFee(t *testing.T) {
	// 2.2% + 30¢ on $100.00 = 220 + 30 = 250¢ fee.
	res, err := NewMock().Charge(context.Background(), ports.ChargeRequest{AmountCents: 10000})
	if err != nil {
		t.Fatal(err)
	}
	if res.FeeCents != 250 {
		t.Errorf("fee = %d, want 250", res.FeeCents)
	}
	if res.NetCents != 10000-250 {
		t.Errorf("net = %d, want %d", res.NetCents, 10000-250)
	}
	if res.ProcessorTxnID == "" {
		t.Error("mock should return a processor txn id")
	}
}

func TestMockRefund(t *testing.T) {
	res, err := NewMock().Refund(context.Background(), ports.RefundRequest{AmountCents: 100})
	if err != nil {
		t.Fatal(err)
	}
	if res.Status != "completed" || res.ProcessorRefundID == "" {
		t.Errorf("refund = %+v", res)
	}
}

func TestProcessorsSatisfyInterface(t *testing.T) {
	var _ ports.PaymentProcessor = NewManual()
	var _ ports.PaymentProcessor = NewMock()
	if NewManual().Name() != "manual" || NewMock().Name() != "mock" {
		t.Error("processor names wrong")
	}
}
