// Package giftcards is stored-value gift cards with a scoped applicability model
// (a card can be spendable on anything, a whole domain, or specific entities) and
// an append-only balance ledger. Purchases charge through the same payment
// processor as donations (so cards work with Stripe); redemptions offset the
// amount charged at checkout.
package giftcards

import (
	"context"
	crand "crypto/rand"
	"errors"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"gitlab.com/gmtech1/opencrm/internal/platform/ports"
)

// ErrNotFound is returned when a card/code is missing.
var ErrNotFound = errors.New("giftcards: not found")

// Service is the gift-card domain.
type Service struct {
	db  *pgxpool.Pool
	pay ports.PaymentProcessor
}

// New builds the service.
func New(db *pgxpool.Pool, pay ports.PaymentProcessor) *Service { return &Service{db: db, pay: pay} }

// GiftCard is a stored-value card.
type GiftCard struct {
	ID                 string     `json:"id"`
	Code               string     `json:"code"`
	InitialCents       int64      `json:"initial_cents"`
	BalanceCents       int64      `json:"balance_cents"`
	Currency           string     `json:"currency"`
	Status             string     `json:"status"`
	Scope              string     `json:"scope"`
	ScopeIDs           []string   `json:"scope_ids"`
	PurchaserContactID *string    `json:"purchaser_contact_id,omitempty"`
	RecipientContactID *string    `json:"recipient_contact_id,omitempty"`
	RecipientEmail     *string    `json:"recipient_email,omitempty"`
	RecipientName      *string    `json:"recipient_name,omitempty"`
	Message            *string    `json:"message,omitempty"`
	IssuedAt           time.Time  `json:"issued_at"`
	ExpiresAt          *time.Time `json:"expires_at,omitempty"`
	CreatedAt          time.Time  `json:"created_at"`
}

// Txn is one ledger entry.
type Txn struct {
	ID                string    `json:"id"`
	Kind              string    `json:"kind"`
	AmountCents       int64     `json:"amount_cents"`
	BalanceAfterCents int64     `json:"balance_after_cents"`
	OrderID           *string   `json:"order_id,omitempty"`
	Note              *string   `json:"note,omitempty"`
	CreatedAt         time.Time `json:"created_at"`
}

// IssueInput comps a card without charging.
type IssueInput struct {
	InitialCents       int64
	Currency           string
	Scope              string
	ScopeIDs           []string
	PurchaserContactID *string
	RecipientContactID *string
	RecipientEmail     *string
	RecipientName      *string
	Message            *string
	ExpiresAt          *time.Time
	ActorID            *string
}

// PurchaseInput buys a card, charging the processor for its value.
type PurchaseInput struct {
	IssueInput
	Method string
	Token  string
}

const gcCharset = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789" // no ambiguous chars

func generateCode() string {
	raw := make([]byte, 12)
	_, _ = crand.Read(raw)
	out := make([]byte, 12)
	for i, x := range raw {
		out[i] = gcCharset[int(x)%len(gcCharset)]
	}
	return fmt.Sprintf("CHONK-%s-%s-%s", out[0:4], out[4:8], out[8:12])
}

func deref(p *string) string {
	if p == nil {
		return ""
	}
	return *p
}

const cardCols = `id::text, code, initial_cents, balance_cents, currency, status, scope,
	scope_ids::text[], purchaser_contact_id::text, recipient_contact_id::text,
	recipient_email, recipient_name, message, issued_at, expires_at, created_at`

func scanCard(row pgx.Row) (*GiftCard, error) {
	var g GiftCard
	if err := row.Scan(&g.ID, &g.Code, &g.InitialCents, &g.BalanceCents, &g.Currency, &g.Status,
		&g.Scope, &g.ScopeIDs, &g.PurchaserContactID, &g.RecipientContactID, &g.RecipientEmail,
		&g.RecipientName, &g.Message, &g.IssuedAt, &g.ExpiresAt, &g.CreatedAt); err != nil {
		return nil, err
	}
	return &g, nil
}

// Issue creates a card at full balance + an 'issue' ledger entry (no charge).
func (s *Service) Issue(ctx context.Context, in IssueInput) (*GiftCard, error) {
	if in.InitialCents <= 0 {
		return nil, fmt.Errorf("giftcards: amount must be positive")
	}
	if in.Currency == "" {
		in.Currency = "USD"
	}
	if in.Scope == "" {
		in.Scope = "any"
	}
	if in.ScopeIDs == nil {
		in.ScopeIDs = []string{}
	}
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)
	var id string
	if err := tx.QueryRow(ctx, `INSERT INTO gift_cards
		(code, initial_cents, balance_cents, currency, scope, scope_ids,
		 purchaser_contact_id, recipient_contact_id, recipient_email, recipient_name, message, expires_at, created_by)
		VALUES ($1,$2,$2,$3,$4,$5::uuid[], NULLIF($6,'')::uuid, NULLIF($7,'')::uuid, $8,$9,$10,$11, NULLIF($12,'')::uuid)
		RETURNING id::text`,
		generateCode(), in.InitialCents, in.Currency, in.Scope, in.ScopeIDs,
		deref(in.PurchaserContactID), deref(in.RecipientContactID), in.RecipientEmail, in.RecipientName,
		in.Message, in.ExpiresAt, deref(in.ActorID)).Scan(&id); err != nil {
		return nil, err
	}
	if _, err := tx.Exec(ctx,
		`INSERT INTO gift_card_transactions (gift_card_id, kind, amount_cents, balance_after_cents, note, created_by)
		 VALUES ($1,'issue',$2,$2,'Issued', NULLIF($3,'')::uuid)`, id, in.InitialCents, deref(in.ActorID)); err != nil {
		return nil, err
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}
	return s.Get(ctx, id)
}

// Purchase charges the processor for the card value, then issues the card.
func (s *Service) Purchase(ctx context.Context, in PurchaseInput) (*GiftCard, error) {
	if in.InitialCents <= 0 {
		return nil, fmt.Errorf("giftcards: amount must be positive")
	}
	method := in.Method
	if method == "" {
		method = "card"
	}
	if method == "card" && s.pay != nil {
		res, err := s.pay.Charge(ctx, ports.ChargeRequest{
			AmountCents: in.InitialCents, Currency: in.Currency, Method: "card",
			Token: in.Token, Description: "Gift card purchase",
		})
		if err != nil {
			return nil, err
		}
		if res.Status == "failed" {
			return nil, fmt.Errorf("giftcards: payment failed")
		}
	}
	return s.Issue(ctx, in.IssueInput)
}

// Get returns a card by id.
func (s *Service) Get(ctx context.Context, id string) (*GiftCard, error) {
	c, err := scanCard(s.db.QueryRow(ctx, `SELECT `+cardCols+` FROM gift_cards WHERE id=$1`, id))
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrNotFound
	}
	return c, err
}

// GetByCode returns a card by its code (case-insensitive).
func (s *Service) GetByCode(ctx context.Context, code string) (*GiftCard, error) {
	c, err := scanCard(s.db.QueryRow(ctx, `SELECT `+cardCols+` FROM gift_cards WHERE upper(code)=upper($1)`, code))
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrNotFound
	}
	return c, err
}

// List returns all cards, newest first.
func (s *Service) List(ctx context.Context) ([]GiftCard, error) {
	rows, err := s.db.Query(ctx, `SELECT `+cardCols+` FROM gift_cards ORDER BY created_at DESC`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []GiftCard{}
	for rows.Next() {
		c, err := scanCard(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, *c)
	}
	return out, rows.Err()
}

// ForRecipient returns the gift cards a contact has received (for the portal).
func (s *Service) ForRecipient(ctx context.Context, contactID string) ([]GiftCard, error) {
	rows, err := s.db.Query(ctx, `SELECT `+cardCols+` FROM gift_cards WHERE recipient_contact_id=$1 ORDER BY created_at DESC`, contactID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []GiftCard{}
	for rows.Next() {
		c, err := scanCard(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, *c)
	}
	return out, rows.Err()
}

// History returns a card's ledger.
func (s *Service) History(ctx context.Context, id string) ([]Txn, error) {
	rows, err := s.db.Query(ctx,
		`SELECT id::text, kind, amount_cents, balance_after_cents, order_id::text, note, created_at
		 FROM gift_card_transactions WHERE gift_card_id=$1 ORDER BY created_at DESC`, id)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Txn{}
	for rows.Next() {
		var t Txn
		if err := rows.Scan(&t.ID, &t.Kind, &t.AmountCents, &t.BalanceAfterCents, &t.OrderID, &t.Note, &t.CreatedAt); err != nil {
			return nil, err
		}
		out = append(out, t)
	}
	return out, rows.Err()
}

// Applicable reports whether a card may be spent on the given scope/entity.
func Applicable(c *GiftCard, scope, entityID string) bool {
	if c.Scope == "any" {
		return true
	}
	if c.Scope != scope {
		return false
	}
	if len(c.ScopeIDs) == 0 {
		return true
	}
	for _, id := range c.ScopeIDs {
		if id == entityID {
			return true
		}
	}
	return false
}

// Redeem applies up to `requested` cents from a card toward a purchase in the
// given scope, decrements the balance, and logs the redemption. Returns the
// amount actually applied (min of balance and requested).
func (s *Service) Redeem(ctx context.Context, code string, requested int64, scope, entityID string, orderID, actorID *string) (int64, *GiftCard, error) {
	if requested <= 0 {
		return 0, nil, fmt.Errorf("giftcards: amount must be positive")
	}
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return 0, nil, err
	}
	defer tx.Rollback(ctx)
	card, err := scanCard(tx.QueryRow(ctx, `SELECT `+cardCols+` FROM gift_cards WHERE upper(code)=upper($1) FOR UPDATE`, code))
	if errors.Is(err, pgx.ErrNoRows) {
		return 0, nil, ErrNotFound
	}
	if err != nil {
		return 0, nil, err
	}
	if card.Status != "active" {
		return 0, nil, fmt.Errorf("gift card is %s", card.Status)
	}
	if card.ExpiresAt != nil && card.ExpiresAt.Before(time.Now()) {
		return 0, nil, fmt.Errorf("gift card has expired")
	}
	if !Applicable(card, scope, entityID) {
		return 0, nil, fmt.Errorf("gift card is not valid for this purchase")
	}
	if card.BalanceCents <= 0 {
		return 0, nil, fmt.Errorf("gift card has no remaining balance")
	}
	applied := requested
	if applied > card.BalanceCents {
		applied = card.BalanceCents
	}
	newBal := card.BalanceCents - applied
	if _, err := tx.Exec(ctx, `UPDATE gift_cards SET balance_cents=$2, updated_at=now() WHERE id=$1`, card.ID, newBal); err != nil {
		return 0, nil, err
	}
	if _, err := tx.Exec(ctx,
		`INSERT INTO gift_card_transactions (gift_card_id, kind, amount_cents, balance_after_cents, order_id, note, created_by)
		 VALUES ($1,'redeem',$2,$3, NULLIF($4,'')::uuid, 'Redeemed at checkout', NULLIF($5,'')::uuid)`,
		card.ID, -applied, newBal, deref(orderID), deref(actorID)); err != nil {
		return 0, nil, err
	}
	if err := tx.Commit(ctx); err != nil {
		return 0, nil, err
	}
	card.BalanceCents = newBal
	return applied, card, nil
}

// Adjust changes a card's balance by delta (positive or negative) with a note.
func (s *Service) Adjust(ctx context.Context, id string, deltaCents int64, note string, actorID *string) (*GiftCard, error) {
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)
	var bal int64
	if err := tx.QueryRow(ctx, `SELECT balance_cents FROM gift_cards WHERE id=$1 FOR UPDATE`, id).Scan(&bal); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, ErrNotFound
		}
		return nil, err
	}
	newBal := bal + deltaCents
	if newBal < 0 {
		newBal = 0
	}
	if _, err := tx.Exec(ctx, `UPDATE gift_cards SET balance_cents=$2, updated_at=now() WHERE id=$1`, id, newBal); err != nil {
		return nil, err
	}
	if _, err := tx.Exec(ctx,
		`INSERT INTO gift_card_transactions (gift_card_id, kind, amount_cents, balance_after_cents, note, created_by)
		 VALUES ($1,'adjust',$2,$3,NULLIF($4,''), NULLIF($5,'')::uuid)`, id, deltaCents, newBal, note, deref(actorID)); err != nil {
		return nil, err
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}
	return s.Get(ctx, id)
}

// Void disables a card, zeroing its balance.
func (s *Service) Void(ctx context.Context, id string, actorID *string) (*GiftCard, error) {
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)
	var bal int64
	if err := tx.QueryRow(ctx, `SELECT balance_cents FROM gift_cards WHERE id=$1 FOR UPDATE`, id).Scan(&bal); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, ErrNotFound
		}
		return nil, err
	}
	if _, err := tx.Exec(ctx, `UPDATE gift_cards SET status='void', balance_cents=0, updated_at=now() WHERE id=$1`, id); err != nil {
		return nil, err
	}
	if _, err := tx.Exec(ctx,
		`INSERT INTO gift_card_transactions (gift_card_id, kind, amount_cents, balance_after_cents, note, created_by)
		 VALUES ($1,'void',$2,0,'Voided', NULLIF($3,'')::uuid)`, id, -bal, deref(actorID)); err != nil {
		return nil, err
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}
	return s.Get(ctx, id)
}
