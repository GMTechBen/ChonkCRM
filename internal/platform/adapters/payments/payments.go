// Package payments provides PaymentProcessor adapters. `manual` records offline
// gifts (cash/check), `mock` simulates card success for local testing, and
// `stripe` talks to the real Stripe API (functional when a key is configured).
package payments

import (
	"context"

	"github.com/google/uuid"

	"gitlab.com/gmtech1/opencrm/internal/platform/ports"
)

// Manual records offline gifts. There is no external gateway; charges complete
// immediately and refunds are bookkeeping only.
type Manual struct{}

// NewManual returns the offline processor.
func NewManual() *Manual { return &Manual{} }

func (Manual) Name() string { return "manual" }

func (Manual) Charge(_ context.Context, req ports.ChargeRequest) (ports.ChargeResult, error) {
	return ports.ChargeResult{
		ProcessorTxnID: "",
		Status:         "completed",
		FeeCents:       0,
		NetCents:       req.AmountCents,
	}, nil
}

func (Manual) Refund(_ context.Context, _ ports.RefundRequest) (ports.RefundResult, error) {
	return ports.RefundResult{Status: "completed"}, nil
}

var _ ports.PaymentProcessor = (*Manual)(nil)

// Mock simulates a card processor for local end-to-end testing (e.g. exercising
// the recurring-billing job) without real credentials.
type Mock struct{}

// NewMock returns the simulated processor.
func NewMock() *Mock { return &Mock{} }

func (Mock) Name() string { return "mock" }

func (Mock) Charge(_ context.Context, req ports.ChargeRequest) (ports.ChargeResult, error) {
	// Emulate a typical 2.2% + 30¢ processing fee.
	fee := req.AmountCents*22/1000 + 30
	return ports.ChargeResult{
		ProcessorTxnID: "mock_" + uuid.NewString(),
		Status:         "completed",
		FeeCents:       fee,
		NetCents:       req.AmountCents - fee,
	}, nil
}

func (Mock) Refund(_ context.Context, _ ports.RefundRequest) (ports.RefundResult, error) {
	return ports.RefundResult{ProcessorRefundID: "mock_re_" + uuid.NewString(), Status: "completed"}, nil
}

var _ ports.PaymentProcessor = (*Mock)(nil)
