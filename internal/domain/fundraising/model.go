// Package fundraising implements funds, campaigns, and the unified order model
// (orders -> order_items + payments), recurring plans, refunds, and receipts.
// All money is integer cents.
package fundraising

import "time"

// Fund is a designation money is allocated to.
type Fund struct {
	ID           string  `json:"id"`
	Name         string  `json:"name"`
	Code         *string `json:"code,omitempty"`
	GLCode       *string `json:"gl_code,omitempty"`
	ChapterID    *string `json:"chapter_id,omitempty"`
	IsDeductible bool    `json:"is_deductible"`
	IsActive     bool    `json:"is_active"`
}

// Campaign is an appeal with a goal; RaisedCents is computed.
type Campaign struct {
	ID          string     `json:"id"`
	Name        string     `json:"name"`
	Description *string    `json:"description,omitempty"`
	GoalCents   int64      `json:"goal_cents"`
	Currency    string     `json:"currency"`
	Status      string     `json:"status"`
	ChapterID   *string    `json:"chapter_id,omitempty"`
	StartDate   *time.Time `json:"start_date,omitempty"`
	EndDate     *time.Time `json:"end_date,omitempty"`
	RaisedCents int64      `json:"raised_cents"`
}

// OrderItem is one line of an order.
type OrderItem struct {
	ID                 string  `json:"id"`
	Kind               string  `json:"kind"`
	Label              *string `json:"label,omitempty"`
	AmountCents        int64   `json:"amount_cents"`
	Quantity           int     `json:"quantity"`
	FundID             *string `json:"fund_id,omitempty"`
	NonDeductibleCents int64   `json:"non_deductible_cents"`
}

// Payment is a payment against an order.
type Payment struct {
	ID             string    `json:"id"`
	OrderID        string    `json:"order_id"`
	ContactID      string    `json:"contact_id"`
	AmountCents    int64     `json:"amount_cents"`
	Currency       string    `json:"currency"`
	Method         string    `json:"method"`
	Processor      string    `json:"processor"`
	ProcessorTxnID *string   `json:"processor_txn_id,omitempty"`
	Status         string    `json:"status"`
	FeeCents       int64     `json:"fee_cents"`
	NetCents       int64     `json:"net_cents"`
	ReceivedAt     time.Time `json:"received_at"`
}

// Order is a checkout container.
type Order struct {
	ID          string      `json:"id"`
	ContactID   string      `json:"contact_id"`
	Status      string      `json:"status"`
	Currency    string      `json:"currency"`
	TotalCents  int64       `json:"total_cents"`
	Source      *string     `json:"source,omitempty"`
	CampaignID  *string     `json:"campaign_id,omitempty"`
	ChapterID   *string     `json:"chapter_id,omitempty"`
	CreatedAt   time.Time   `json:"created_at"`
	Items       []OrderItem `json:"items,omitempty"`
	Payments    []Payment   `json:"payments,omitempty"`
	SoftCredits []SoftCredit `json:"soft_credits,omitempty"`
	MatchingGifts []MatchingGift `json:"matching_gifts,omitempty"`
}

// SoftCredit credits a secondary contact for a gift (e.g. the solicitor or a
// household partner) without double-counting hard revenue.
type SoftCredit struct {
	ID          string `json:"id"`
	PaymentID   string `json:"payment_id"`
	ContactID   string `json:"contact_id"`
	ContactName string `json:"contact_name"`
	AmountCents int64  `json:"amount_cents"`
	Type        string `json:"type"`
}

// MatchingGift tracks an employer match against a gift through its lifecycle.
type MatchingGift struct {
	ID              string `json:"id"`
	PaymentID       string `json:"payment_id"`
	DonorName       string `json:"donor_name,omitempty"`
	EmployerContactID *string `json:"employer_contact_id,omitempty"`
	EmployerName    string `json:"employer_name,omitempty"`
	AmountCents     int64  `json:"amount_cents"`
	Status          string `json:"status"`
}

// RecurringPlan is a scheduled recurring gift.
type RecurringPlan struct {
	ID               string     `json:"id"`
	ContactID        string     `json:"contact_id"`
	AmountCents      int64      `json:"amount_cents"`
	Currency         string     `json:"currency"`
	Frequency        string     `json:"frequency"`
	IntervalCount    int        `json:"interval_count"`
	FundID           *string    `json:"fund_id,omitempty"`
	CampaignID       *string    `json:"campaign_id,omitempty"`
	Processor        string     `json:"processor"`
	Status           string     `json:"status"`
	NextRunAt        *time.Time `json:"next_run_at,omitempty"`
	InstallmentsTotal int       `json:"installments_total"`
	InstallmentsDone  int       `json:"installments_done"`
	FailureCount      int       `json:"failure_count"`
}

// DonationInput records a single gift.
type DonationInput struct {
	ContactID          string  `json:"contact_id"`
	AmountCents        int64   `json:"amount_cents"`
	Currency           string  `json:"currency,omitempty"`
	FundID             *string `json:"fund_id,omitempty"`
	CampaignID         *string `json:"campaign_id,omitempty"`
	ChapterID          *string `json:"chapter_id,omitempty"`
	Method             string  `json:"method,omitempty"` // cash|check|card|ach|other
	Token              string  `json:"token,omitempty"`  // card processor token
	CheckNumber        string  `json:"check_number,omitempty"`
	Source             string  `json:"source,omitempty"`
	NonDeductibleCents int64   `json:"non_deductible_cents,omitempty"`
	SoftCreditContactID *string `json:"soft_credit_contact_id,omitempty"`
	DonationPageID      *string `json:"donation_page_id,omitempty"`
	P2PPageID           *string `json:"p2p_page_id,omitempty"`
	// GiftCardCreditCents is the portion of AmountCents covered by a gift card;
	// only the remainder is charged to the processor. Recorded as a separate
	// gift_card payment so payments still sum to the order total.
	GiftCardCreditCents int64 `json:"gift_card_credit_cents,omitempty"`
}

// RecurringInput creates a recurring plan.
type RecurringInput struct {
	ContactID         string     `json:"contact_id"`
	AmountCents       int64      `json:"amount_cents"`
	Currency          string     `json:"currency,omitempty"`
	Frequency         string     `json:"frequency,omitempty"`
	IntervalCount     int        `json:"interval_count,omitempty"`
	FundID            *string    `json:"fund_id,omitempty"`
	CampaignID        *string    `json:"campaign_id,omitempty"`
	Token             string     `json:"token,omitempty"`
	StartAt           *time.Time `json:"start_at,omitempty"`
	InstallmentsTotal int        `json:"installments_total,omitempty"`
}

// RecurringUpdateInput carries partial edits to a recurring plan. Only non-nil
// fields are applied. Status transitions (active/paused/cancelled) drive the
// sustainer lifecycle.
type RecurringUpdateInput struct {
	AmountCents   *int64     `json:"amount_cents,omitempty"`
	Status        *string    `json:"status,omitempty"` // active|paused|cancelled
	Frequency     *string    `json:"frequency,omitempty"`
	IntervalCount *int       `json:"interval_count,omitempty"`
	FundID        *string    `json:"fund_id,omitempty"`
	CampaignID    *string    `json:"campaign_id,omitempty"`
	NextRunAt     *time.Time `json:"next_run_at,omitempty"`
}

// Receipt is a tax receipt for a gift or an annual statement.
type Receipt struct {
	ID              string     `json:"id"`
	ContactID       string     `json:"contact_id"`
	ContactName     string     `json:"contact_name,omitempty"`
	OrderID         *string    `json:"order_id,omitempty"`
	Kind            string     `json:"kind"` // gift | annual
	DeductibleCents int64      `json:"deductible_cents"`
	Currency        string     `json:"currency"`
	PeriodYear      *int       `json:"period_year,omitempty"`
	IssuedAt        *time.Time `json:"issued_at,omitempty"`
	CreatedAt       time.Time  `json:"created_at"`
}

// RecurringPlanRow is a recurring plan enriched with its donor's name, for the
// admin sustainer roster.
type RecurringPlanRow struct {
	RecurringPlan
	ContactName string `json:"contact_name"`
}

// SummaryBucket is an aggregate row.
type SummaryBucket struct {
	Key    string `json:"key"`
	Label  string `json:"label"`
	Cents  int64  `json:"cents"`
	Count  int64  `json:"count"`
}

// Summary is a financial rollup.
type Summary struct {
	TotalCents  int64           `json:"total_cents"`
	Count       int64           `json:"count"`
	ByFund      []SummaryBucket `json:"by_fund"`
	ByCampaign  []SummaryBucket `json:"by_campaign"`
}
