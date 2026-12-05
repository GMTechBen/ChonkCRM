package commerce

import (
	"context"
	"encoding/json"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"
)

// ---------- Fulfillment & shipments ----------

// Shipment is one dispatch against a fulfillment.
type Shipment struct {
	ID        string     `json:"id"`
	Carrier   *string    `json:"carrier,omitempty"`
	Tracking  *string    `json:"tracking,omitempty"`
	ShippedAt *time.Time `json:"shipped_at,omitempty"`
	CreatedAt time.Time  `json:"created_at"`
}

// Fulfillment is an order's shipping record with its shipments.
type Fulfillment struct {
	ID              string           `json:"id"`
	OrderID         string           `json:"order_id"`
	Status          string           `json:"status"`
	ShippingAddress *ShippingAddress `json:"shipping_address,omitempty"` // where to ship, captured at checkout
	Shipments       []Shipment       `json:"shipments"`
	CreatedAt       time.Time        `json:"created_at"`
}

// FulfillmentForOrder returns the order's fulfillment (with shipments), or nil if
// none has been started.
func (s *Service) FulfillmentForOrder(ctx context.Context, orderID string) (*Fulfillment, error) {
	var f Fulfillment
	var addrRaw []byte
	err := s.db.QueryRow(ctx,
		`SELECT id::text, order_id::text, status, shipping_address, created_at FROM fulfillments WHERE order_id=$1`, orderID).
		Scan(&f.ID, &f.OrderID, &f.Status, &addrRaw, &f.CreatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	if len(addrRaw) > 0 {
		var addr ShippingAddress
		if err := json.Unmarshal(addrRaw, &addr); err == nil {
			f.ShippingAddress = &addr
		}
	}
	rows, err := s.db.Query(ctx,
		`SELECT id::text, carrier, tracking, shipped_at, created_at FROM shipments WHERE fulfillment_id=$1 ORDER BY created_at`, f.ID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	f.Shipments = []Shipment{}
	for rows.Next() {
		var sh Shipment
		if err := rows.Scan(&sh.ID, &sh.Carrier, &sh.Tracking, &sh.ShippedAt, &sh.CreatedAt); err != nil {
			return nil, err
		}
		f.Shipments = append(f.Shipments, sh)
	}
	return &f, rows.Err()
}

// ensureFulfillment returns the order's fulfillment id, creating a pending one if
// absent.
func (s *Service) ensureFulfillment(ctx context.Context, orderID string) (string, error) {
	var id string
	err := s.db.QueryRow(ctx, `SELECT id::text FROM fulfillments WHERE order_id=$1`, orderID).Scan(&id)
	if err == nil {
		return id, nil
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return "", err
	}
	err = s.db.QueryRow(ctx, `INSERT INTO fulfillments (order_id) VALUES ($1) RETURNING id::text`, orderID).Scan(&id)
	return id, err
}

// SetFulfillmentStatus creates/updates an order's fulfillment status.
func (s *Service) SetFulfillmentStatus(ctx context.Context, orderID, status string) (*Fulfillment, error) {
	switch status {
	case "pending", "shipped", "delivered", "cancelled":
	default:
		return nil, &ValidationError{Msg: "invalid fulfillment status"}
	}
	fid, err := s.ensureFulfillment(ctx, orderID)
	if err != nil {
		return nil, err
	}
	if _, err := s.db.Exec(ctx, `UPDATE fulfillments SET status=$1, updated_at=now() WHERE id=$2`, status, fid); err != nil {
		return nil, err
	}
	return s.FulfillmentForOrder(ctx, orderID)
}

// AddShipment records a dispatch (carrier + tracking) and marks the fulfillment
// shipped.
func (s *Service) AddShipment(ctx context.Context, orderID, carrier, tracking string) (*Fulfillment, error) {
	fid, err := s.ensureFulfillment(ctx, orderID)
	if err != nil {
		return nil, err
	}
	if _, err := s.db.Exec(ctx,
		`INSERT INTO shipments (fulfillment_id, carrier, tracking, shipped_at) VALUES ($1,NULLIF($2,''),NULLIF($3,''),now())`,
		fid, carrier, tracking); err != nil {
		return nil, err
	}
	if _, err := s.db.Exec(ctx, `UPDATE fulfillments SET status='shipped', updated_at=now() WHERE id=$1`, fid); err != nil {
		return nil, err
	}
	return s.FulfillmentForOrder(ctx, orderID)
}

// FulfillmentRow is a queue entry: an order with product items and its shipping state.
type FulfillmentRow struct {
	OrderID     string    `json:"order_id"`
	ContactName string    `json:"contact_name"`
	ItemCount   int       `json:"item_count"`
	TotalCents  int64     `json:"total_cents"`
	Status      string    `json:"status"` // "" when no fulfillment started
	CreatedAt   time.Time `json:"created_at"`
}

// FulfillmentQueue lists orders containing physical product items that still need
// attention (no fulfillment, or pending/shipped), newest first.
func (s *Service) FulfillmentQueue(ctx context.Context, includeDone bool) ([]FulfillmentRow, error) {
	having := "COALESCE(f.status,'') NOT IN ('delivered','cancelled')"
	if includeDone {
		having = "TRUE"
	}
	rows, err := s.db.Query(ctx, `
		SELECT o.id::text, COALESCE(c.display_name,'Guest'),
		       COUNT(oi.id)::int, o.total_cents, COALESCE(f.status,''), o.created_at
		FROM orders o
		JOIN order_items oi ON oi.order_id=o.id AND oi.kind='product'
		LEFT JOIN contacts c ON c.id=o.contact_id
		LEFT JOIN fulfillments f ON f.order_id=o.id
		WHERE `+having+`
		GROUP BY o.id, c.display_name, o.total_cents, f.status, o.created_at
		ORDER BY o.created_at DESC LIMIT 300`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []FulfillmentRow{}
	for rows.Next() {
		var r FulfillmentRow
		if err := rows.Scan(&r.OrderID, &r.ContactName, &r.ItemCount, &r.TotalCents, &r.Status, &r.CreatedAt); err != nil {
			return nil, err
		}
		out = append(out, r)
	}
	return out, rows.Err()
}

// ---------- Promo codes ----------

// PromoCode is a discount code applicable at checkout.
type PromoCode struct {
	ID            string  `json:"id"`
	Code          string  `json:"code"`
	Description   *string `json:"description,omitempty"`
	DiscountType  string  `json:"discount_type"` // percent | amount
	DiscountValue int64   `json:"discount_value"`
	MaxUses       int     `json:"max_uses"`
	UsedCount     int     `json:"used_count"`
	ActiveFrom    *string `json:"active_from,omitempty"`
	ActiveTo      *string `json:"active_to,omitempty"`
	IsActive      bool    `json:"is_active"`
}

func scanPromo(row pgx.Row) (*PromoCode, error) {
	var p PromoCode
	var from, to *time.Time
	err := row.Scan(&p.ID, &p.Code, &p.Description, &p.DiscountType, &p.DiscountValue,
		&p.MaxUses, &p.UsedCount, &from, &to, &p.IsActive)
	if err != nil {
		return nil, err
	}
	if from != nil {
		s := from.Format("2006-01-02")
		p.ActiveFrom = &s
	}
	if to != nil {
		s := to.Format("2006-01-02")
		p.ActiveTo = &s
	}
	return &p, nil
}

const promoCols = `id::text, code, description, discount_type, discount_value, max_uses, used_count, active_from, active_to, is_active`

// ListPromoCodes returns all promo codes.
func (s *Service) ListPromoCodes(ctx context.Context) ([]PromoCode, error) {
	rows, err := s.db.Query(ctx, `SELECT `+promoCols+` FROM promo_codes ORDER BY created_at DESC`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []PromoCode{}
	for rows.Next() {
		p, err := scanPromo(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, *p)
	}
	return out, rows.Err()
}

// CreatePromoCode inserts a promo code.
func (s *Service) CreatePromoCode(ctx context.Context, p PromoCode) (*PromoCode, error) {
	if p.Code == "" {
		return nil, &ValidationError{Msg: "code is required"}
	}
	if p.DiscountType != "percent" && p.DiscountType != "amount" {
		p.DiscountType = "percent"
	}
	var id string
	err := s.db.QueryRow(ctx,
		`INSERT INTO promo_codes (code, description, discount_type, discount_value, max_uses, active_from, active_to, is_active)
		 VALUES ($1,NULLIF($2,''),$3,$4,$5,$6::date,$7::date,$8) RETURNING id::text`,
		p.Code, deref(p.Description), p.DiscountType, p.DiscountValue, p.MaxUses,
		nullDate(p.ActiveFrom), nullDate(p.ActiveTo), p.IsActive).Scan(&id)
	if err != nil {
		return nil, err
	}
	return s.getPromo(ctx, id)
}

// UpdatePromoCode edits a promo code.
func (s *Service) UpdatePromoCode(ctx context.Context, id string, p PromoCode) (*PromoCode, error) {
	if p.Code == "" {
		return nil, &ValidationError{Msg: "code is required"}
	}
	ct, err := s.db.Exec(ctx,
		`UPDATE promo_codes SET code=$1, description=NULLIF($2,''), discount_type=$3, discount_value=$4,
		 max_uses=$5, active_from=$6::date, active_to=$7::date, is_active=$8 WHERE id=$9`,
		p.Code, deref(p.Description), p.DiscountType, p.DiscountValue, p.MaxUses,
		nullDate(p.ActiveFrom), nullDate(p.ActiveTo), p.IsActive, id)
	if err != nil {
		return nil, err
	}
	if ct.RowsAffected() == 0 {
		return nil, ErrNotFound
	}
	return s.getPromo(ctx, id)
}

// DeletePromoCode removes a promo code.
func (s *Service) DeletePromoCode(ctx context.Context, id string) error {
	ct, err := s.db.Exec(ctx, `DELETE FROM promo_codes WHERE id=$1`, id)
	if err != nil {
		return err
	}
	if ct.RowsAffected() == 0 {
		return ErrNotFound
	}
	return nil
}

func (s *Service) getPromo(ctx context.Context, id string) (*PromoCode, error) {
	p, err := scanPromo(s.db.QueryRow(ctx, `SELECT `+promoCols+` FROM promo_codes WHERE id=$1`, id))
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrNotFound
	}
	return p, err
}

// discountFor computes the discount (in cents) a valid code yields on a subtotal,
// or an error if the code is invalid/expired/exhausted. Returns the promo id so
// callers can bump used_count.
func (s *Service) discountFor(ctx context.Context, code string, subtotalCents int64) (int64, string, error) {
	if code == "" {
		return 0, "", nil
	}
	var p PromoCode
	var from, to *time.Time
	err := s.db.QueryRow(ctx, `SELECT `+promoCols+` FROM promo_codes WHERE lower(code)=lower($1)`, code).
		Scan(&p.ID, &p.Code, &p.Description, &p.DiscountType, &p.DiscountValue, &p.MaxUses, &p.UsedCount, &from, &to, &p.IsActive)
	if errors.Is(err, pgx.ErrNoRows) {
		return 0, "", &ValidationError{Msg: "invalid promo code"}
	}
	if err != nil {
		return 0, "", err
	}
	if !p.IsActive {
		return 0, "", &ValidationError{Msg: "promo code is inactive"}
	}
	now := time.Now()
	if from != nil && now.Before(*from) {
		return 0, "", &ValidationError{Msg: "promo code not yet active"}
	}
	if to != nil && now.After(to.AddDate(0, 0, 1)) {
		return 0, "", &ValidationError{Msg: "promo code has expired"}
	}
	if p.MaxUses > 0 && p.UsedCount >= p.MaxUses {
		return 0, "", &ValidationError{Msg: "promo code fully redeemed"}
	}
	return computeDiscountCents(p.DiscountType, p.DiscountValue, subtotalCents), p.ID, nil
}

// computeDiscountCents returns the discount a promo yields on a subtotal, capped
// at the subtotal and floored at zero. discountType is "percent" (value 0-100) or
// "amount" (value in cents). Pure — unit-tested.
func computeDiscountCents(discountType string, discountValue, subtotalCents int64) int64 {
	if subtotalCents <= 0 || discountValue <= 0 {
		return 0
	}
	var d int64
	if discountType == "percent" {
		d = subtotalCents * discountValue / 100
	} else {
		d = discountValue
	}
	if d > subtotalCents {
		d = subtotalCents
	}
	if d < 0 {
		d = 0
	}
	return d
}

// CapGiftCredit bounds a gift-card credit so it can never exceed the post-discount
// order total (nor the card balance). This is what stops a gift card + promo code
// from redeeming more than the order is actually worth. Pure — unit-tested.
func CapGiftCredit(subtotalCents, discountCents, cardBalanceCents int64) int64 {
	net := subtotalCents - discountCents
	if net < 0 {
		net = 0
	}
	credit := net
	if credit > cardBalanceCents {
		credit = cardBalanceCents
	}
	if credit < 0 {
		credit = 0
	}
	return credit
}

// PreviewPromo validates a code against a subtotal and returns the discount (for
// the storefront to show before purchase). Does not consume a use.
func (s *Service) PreviewPromo(ctx context.Context, code string, subtotalCents int64) (int64, error) {
	d, _, err := s.discountFor(ctx, code, subtotalCents)
	return d, err
}

// DiscountForCheckout validates a promo code against a subtotal and returns the
// discount (cents) plus the promo id (so the caller can bump used_count after a
// successful charge). Errors on an invalid/expired/exhausted code. Exported wrapper
// over discountFor for the unified public checkout.
func (s *Service) DiscountForCheckout(ctx context.Context, code string, subtotalCents int64) (int64, string, error) {
	return s.discountFor(ctx, code, subtotalCents)
}

func nullDate(s *string) any {
	if s == nil || *s == "" {
		return nil
	}
	return *s
}
