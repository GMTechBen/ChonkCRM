// Package commerce implements the merch storefront: products, variants,
// inventory, carts, and checkout — all funneling through the shared order model
// (fundraising.PlaceOrder) so merch, donations, and memberships share one ledger.
package commerce

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"gitlab.com/gmtech1/chonk/internal/domain/contact"
	"gitlab.com/gmtech1/chonk/internal/domain/fundraising"
)

// ErrNotFound is returned when an entity is missing.
var ErrNotFound = errors.New("commerce: not found")

// ValidationError signals bad input (HTTP 422).
type ValidationError struct{ Msg string }

func (e *ValidationError) Error() string { return e.Msg }

// Service coordinates commerce.
type Service struct {
	db       *pgxpool.Pool
	fr       *fundraising.Service
	contacts *contact.Service
}

// New builds the service.
func New(db *pgxpool.Pool, fr *fundraising.Service, contacts *contact.Service) *Service {
	return &Service{db: db, fr: fr, contacts: contacts}
}

// Variant is a purchasable SKU.
type Variant struct {
	ID             string  `json:"id"`
	Name           string  `json:"name"`
	SKU            *string `json:"sku,omitempty"`
	PriceCents     int64   `json:"price_cents"`
	CompareAtCents *int64  `json:"compare_at_cents,omitempty"` // "was" price for a sale/strikethrough
	Currency       string  `json:"currency"`
	OnHand         int     `json:"on_hand"`
}

// Product is a storefront item.
type Product struct {
	ID          string    `json:"id"`
	Slug        string    `json:"slug"`
	Name        string    `json:"name"`
	Description *string   `json:"description,omitempty"`
	Kind        string    `json:"kind"`
	FundID      *string   `json:"fund_id,omitempty"`
	IsActive    bool      `json:"is_active"`
	ImageUrl    *string   `json:"image_url,omitempty"`
	Images      []string  `json:"images"`
	Variants    []Variant `json:"variants,omitempty"`
}

// coverOf returns the first non-empty gallery URL (the cover) or "". Used to keep
// the scalar image_url in sync with images[0].
func coverOf(images []string) string {
	for _, u := range images {
		if u != "" {
			return u
		}
	}
	return ""
}

// ---------- Products ----------

// CreateProduct inserts a product.
func (s *Service) CreateProduct(ctx context.Context, slug, name, kind string, fundID *string, images []string) (*Product, error) {
	if slug == "" || name == "" {
		return nil, &ValidationError{Msg: "slug and name are required"}
	}
	if kind == "" {
		kind = "physical"
	}
	// image_url stays in sync with the gallery: it's always images[0] (the cover).
	cover := coverOf(images)
	if images == nil {
		images = []string{}
	}
	var id string
	err := s.db.QueryRow(ctx,
		`INSERT INTO products (slug, name, kind, fund_id, image_url, images) VALUES ($1,$2,$3,NULLIF($4,'')::uuid,NULLIF($5,''),$6) RETURNING id::text`,
		slug, name, kind, deref(fundID), cover, images).Scan(&id)
	if err != nil {
		return nil, err
	}
	return s.GetProduct(ctx, id)
}

// AddVariant adds a SKU with initial inventory (optional sale/compare-at price).
func (s *Service) AddVariant(ctx context.Context, productID, name string, sku *string, priceCents int64, compareAt *int64, onHand int) (*Variant, error) {
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)
	var id string
	if err := tx.QueryRow(ctx,
		`INSERT INTO product_variants (product_id, name, sku, price_cents, compare_at_cents) VALUES ($1,$2,NULLIF($3,''),$4,$5) RETURNING id::text`,
		productID, name, deref(sku), priceCents, compareAt).Scan(&id); err != nil {
		return nil, err
	}
	if _, err := tx.Exec(ctx, `INSERT INTO inventory (variant_id, on_hand) VALUES ($1,$2)`, id, onHand); err != nil {
		return nil, err
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}
	return &Variant{ID: id, Name: name, SKU: sku, PriceCents: priceCents, CompareAtCents: compareAt, Currency: "USD", OnHand: onHand}, nil
}

// UpdateProduct edits a product's core fields.
// DeleteProduct removes a product and its variants (cascade).
func (s *Service) DeleteProduct(ctx context.Context, id string) error {
	ct, err := s.db.Exec(ctx, `DELETE FROM products WHERE id=$1`, id)
	if err != nil {
		return err
	}
	if ct.RowsAffected() == 0 {
		return ErrNotFound
	}
	return nil
}

// DeleteVariant removes a single product variant.
func (s *Service) DeleteVariant(ctx context.Context, id string) error {
	ct, err := s.db.Exec(ctx, `DELETE FROM product_variants WHERE id=$1`, id)
	if err != nil {
		return err
	}
	if ct.RowsAffected() == 0 {
		return ErrNotFound
	}
	return nil
}

func (s *Service) UpdateProduct(ctx context.Context, id, name string, description, fundID *string, kind string, isActive bool, images []string) (*Product, error) {
	if name == "" {
		return nil, &ValidationError{Msg: "name is required"}
	}
	// image_url stays in sync with the gallery: it's always images[0] (the cover).
	cover := coverOf(images)
	if images == nil {
		images = []string{}
	}
	tag, err := s.db.Exec(ctx,
		`UPDATE products SET name=$2, description=$3, fund_id=NULLIF($4,'')::uuid,
		 kind=COALESCE(NULLIF($5,''),kind), is_active=$6, image_url=NULLIF($7,''), images=$8, updated_at=now() WHERE id=$1`,
		id, name, description, deref(fundID), kind, isActive, cover, images)
	if err != nil {
		return nil, err
	}
	if tag.RowsAffected() == 0 {
		return nil, ErrNotFound
	}
	return s.GetProduct(ctx, id)
}

// UpdateVariant edits a variant's price, sale price, SKU, and stock.
func (s *Service) UpdateVariant(ctx context.Context, id, name string, priceCents int64, compareAt *int64, sku *string, onHand int) error {
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	tag, err := tx.Exec(ctx,
		`UPDATE product_variants SET name=$2, price_cents=$3, compare_at_cents=$4, sku=NULLIF($5,'') WHERE id=$1`,
		id, name, priceCents, compareAt, deref(sku))
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return ErrNotFound
	}
	if _, err := tx.Exec(ctx,
		`INSERT INTO inventory (variant_id, on_hand) VALUES ($1,$2)
		 ON CONFLICT (variant_id) DO UPDATE SET on_hand=EXCLUDED.on_hand, updated_at=now()`, id, onHand); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

// ListProducts returns products (optionally only active/public).
func (s *Service) ListProducts(ctx context.Context, activeOnly bool) ([]Product, error) {
	q := `SELECT id::text, slug, name, description, kind, fund_id::text, is_active, image_url, images FROM products`
	if activeOnly {
		q += ` WHERE is_active`
	}
	q += ` ORDER BY created_at DESC`
	rows, err := s.db.Query(ctx, q)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []Product
	for rows.Next() {
		var p Product
		if err := rows.Scan(&p.ID, &p.Slug, &p.Name, &p.Description, &p.Kind, &p.FundID, &p.IsActive, &p.ImageUrl, &p.Images); err != nil {
			return nil, err
		}
		if p.Images == nil {
			p.Images = []string{}
		}
		out = append(out, p)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	for i := range out {
		vs, err := s.variants(ctx, out[i].ID)
		if err != nil {
			return nil, err
		}
		out[i].Variants = vs
	}
	if out == nil {
		out = []Product{}
	}
	return out, nil
}

// GetProduct returns a product with variants + inventory.
func (s *Service) GetProduct(ctx context.Context, id string) (*Product, error) {
	var p Product
	err := s.db.QueryRow(ctx,
		`SELECT id::text, slug, name, description, kind, fund_id::text, is_active, image_url, images FROM products WHERE id=$1`, id).
		Scan(&p.ID, &p.Slug, &p.Name, &p.Description, &p.Kind, &p.FundID, &p.IsActive, &p.ImageUrl, &p.Images)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	if p.Images == nil {
		p.Images = []string{}
	}
	vs, err := s.variants(ctx, id)
	if err != nil {
		return nil, err
	}
	p.Variants = vs
	return &p, nil
}

// GetProductBySlug is the public fetch.
func (s *Service) GetProductBySlug(ctx context.Context, slug string) (*Product, error) {
	var id string
	err := s.db.QueryRow(ctx, `SELECT id::text FROM products WHERE slug=$1 AND is_active`, slug).Scan(&id)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	return s.GetProduct(ctx, id)
}

func (s *Service) variants(ctx context.Context, productID string) ([]Variant, error) {
	rows, err := s.db.Query(ctx, `SELECT v.id::text, v.name, v.sku, v.price_cents, v.compare_at_cents, v.currency,
		COALESCE(i.on_hand,0) FROM product_variants v LEFT JOIN inventory i ON i.variant_id=v.id
		WHERE v.product_id=$1 AND v.is_active ORDER BY v.weight, v.price_cents`, productID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Variant{}
	for rows.Next() {
		var v Variant
		if err := rows.Scan(&v.ID, &v.Name, &v.SKU, &v.PriceCents, &v.CompareAtCents, &v.Currency, &v.OnHand); err != nil {
			return nil, err
		}
		out = append(out, v)
	}
	return out, rows.Err()
}

// ---------- Cart ----------

// CartView is a cart with resolved line items.
type CartView struct {
	Token      string      `json:"token"`
	Status     string      `json:"status"`
	Items      []CartLine  `json:"items"`
	TotalCents int64       `json:"total_cents"`
}

// CartLine is one cart entry.
type CartLine struct {
	VariantID    string `json:"variant_id"`
	Name         string `json:"name"`
	Quantity     int    `json:"quantity"`
	UnitPriceCents int64 `json:"unit_price_cents"`
}

// CreateCart opens a new cart and returns its token.
func (s *Service) CreateCart(ctx context.Context, contactID string) (string, error) {
	token := uuid.NewString()
	_, err := s.db.Exec(ctx, `INSERT INTO carts (token, contact_id) VALUES ($1, NULLIF($2,'')::uuid)`, token, contactID)
	return token, err
}

// AddItem adds/increments a variant in the cart (snapshotting the price).
func (s *Service) AddItem(ctx context.Context, token, variantID string, qty int) error {
	if qty <= 0 {
		qty = 1
	}
	var cartID, status string
	err := s.db.QueryRow(ctx, `SELECT id::text, status FROM carts WHERE token=$1`, token).Scan(&cartID, &status)
	if errors.Is(err, pgx.ErrNoRows) {
		return ErrNotFound
	}
	if err != nil {
		return err
	}
	if status != "open" {
		return &ValidationError{Msg: "cart is not open"}
	}
	var price int64
	if err := s.db.QueryRow(ctx, `SELECT price_cents FROM product_variants WHERE id=$1 AND is_active`, variantID).Scan(&price); err != nil {
		return &ValidationError{Msg: "invalid variant"}
	}
	_, err = s.db.Exec(ctx, `INSERT INTO cart_items (cart_id, variant_id, quantity, unit_price_cents)
		VALUES ($1,$2,$3,$4)
		ON CONFLICT (cart_id, variant_id) DO UPDATE SET quantity = cart_items.quantity + EXCLUDED.quantity`,
		cartID, variantID, qty, price)
	return err
}

// GetCart returns the cart with line items and total.
func (s *Service) GetCart(ctx context.Context, token string) (*CartView, error) {
	var cartID, status string
	err := s.db.QueryRow(ctx, `SELECT id::text, status FROM carts WHERE token=$1`, token).Scan(&cartID, &status)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	cv := &CartView{Token: token, Status: status, Items: []CartLine{}}
	rows, err := s.db.Query(ctx, `SELECT ci.variant_id::text, v.name, ci.quantity, ci.unit_price_cents
		FROM cart_items ci JOIN product_variants v ON v.id=ci.variant_id WHERE ci.cart_id=$1`, cartID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var l CartLine
		if err := rows.Scan(&l.VariantID, &l.Name, &l.Quantity, &l.UnitPriceCents); err != nil {
			return nil, err
		}
		cv.TotalCents += l.UnitPriceCents * int64(l.Quantity)
		cv.Items = append(cv.Items, l)
	}
	return cv, rows.Err()
}

// ---------- Checkout ----------

// Checkout converts an open cart into a paid order, decrements inventory, and
// creates a fulfillment.
func (s *Service) Checkout(ctx context.Context, token, contactID, method, payToken string, actorID string) (*fundraising.Order, error) {
	cart, err := s.GetCart(ctx, token)
	if err != nil {
		return nil, err
	}
	if cart.Status != "open" {
		return nil, &ValidationError{Msg: "cart already checked out"}
	}
	if len(cart.Items) == 0 {
		return nil, &ValidationError{Msg: "cart is empty"}
	}
	if contactID == "" {
		return nil, &ValidationError{Msg: "contact_id is required"}
	}
	items, err := s.lineItemsForCart(ctx, cart)
	if err != nil {
		return nil, err
	}
	order, err := s.fr.PlaceOrder(ctx, fundraising.PlaceOrderInput{
		ContactID: contactID, Items: items, Method: method, Token: payToken, Source: "store",
	}, actorID)
	if err != nil {
		return nil, err
	}
	if err := s.finalize(ctx, token, order.ID, cart); err != nil {
		return nil, err
	}
	return order, nil
}

// PublicBuy is a guest single-variant purchase (embed buy-button).
func (s *Service) PublicBuy(ctx context.Context, variantID string, qty int, email, first, last, method, payToken string, giftCreditCents int64, promoCode string) (*fundraising.Order, error) {
	if email == "" {
		return nil, &ValidationError{Msg: "email is required"}
	}
	if qty <= 0 {
		qty = 1
	}
	var price int64
	var name string
	var fundID *string
	err := s.db.QueryRow(ctx, `SELECT v.price_cents, p.name || CASE WHEN v.name<>'' THEN ' - '||v.name ELSE '' END,
		p.fund_id::text FROM product_variants v JOIN products p ON p.id=v.product_id
		WHERE v.id=$1 AND v.is_active`, variantID).Scan(&price, &name, &fundID)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, &ValidationError{Msg: "invalid variant"}
	}
	if err != nil {
		return nil, err
	}
	if err := s.checkStock(ctx, variantID, qty); err != nil {
		return nil, err
	}
	// Apply a promo code by reducing the effective unit price proportionally.
	var promoID string
	if promoCode != "" {
		discount, pid, derr := s.discountFor(ctx, promoCode, price*int64(qty))
		if derr != nil {
			return nil, derr
		}
		promoID = pid
		if discount > 0 {
			price -= discount / int64(qty)
			if price < 0 {
				price = 0
			}
		}
	}
	contactID, err := s.contacts.FindOrCreateByEmail(ctx, email, first, last, "")
	if err != nil {
		return nil, err
	}
	m := method
	if m == "" {
		m = "card"
	}
	vt := "product_variant"
	order, err := s.fr.PlaceOrder(ctx, fundraising.PlaceOrderInput{
		ContactID: contactID, Method: m, Token: payToken, Source: "store",
		GiftCardCreditCents: giftCreditCents,
		Items: []fundraising.LineItem{{
			Kind: "product", Label: name, AmountCents: price, Quantity: qty,
			FundID: fundID, EntityType: &vt, EntityID: &variantID,
		}},
	}, "")
	if err != nil {
		return nil, err
	}
	if _, err := s.db.Exec(ctx, `UPDATE inventory SET on_hand = on_hand - $1, updated_at=now() WHERE variant_id=$2`, qty, variantID); err != nil {
		return nil, err
	}
	if _, err := s.db.Exec(ctx, `INSERT INTO fulfillments (order_id) VALUES ($1)`, order.ID); err != nil {
		return nil, err
	}
	if promoID != "" {
		_, _ = s.db.Exec(ctx, `UPDATE promo_codes SET used_count = used_count + 1 WHERE id=$1`, promoID)
	}
	return order, nil
}

func (s *Service) lineItemsForCart(ctx context.Context, cart *CartView) ([]fundraising.LineItem, error) {
	items := make([]fundraising.LineItem, 0, len(cart.Items))
	for _, l := range cart.Items {
		if err := s.checkStock(ctx, l.VariantID, l.Quantity); err != nil {
			return nil, err
		}
		var fundID *string
		_ = s.db.QueryRow(ctx, `SELECT p.fund_id::text FROM product_variants v JOIN products p ON p.id=v.product_id WHERE v.id=$1`, l.VariantID).Scan(&fundID)
		vt := "product_variant"
		vid := l.VariantID
		items = append(items, fundraising.LineItem{
			Kind: "product", Label: l.Name, AmountCents: l.UnitPriceCents, Quantity: l.Quantity,
			FundID: fundID, EntityType: &vt, EntityID: &vid,
		})
	}
	return items, nil
}

func (s *Service) finalize(ctx context.Context, token, orderID string, cart *CartView) error {
	for _, l := range cart.Items {
		if _, err := s.db.Exec(ctx, `UPDATE inventory SET on_hand = on_hand - $1, updated_at=now() WHERE variant_id=$2`, l.Quantity, l.VariantID); err != nil {
			return err
		}
	}
	if _, err := s.db.Exec(ctx, `UPDATE carts SET status='checked_out', updated_at=now() WHERE token=$1`, token); err != nil {
		return err
	}
	_, err := s.db.Exec(ctx, `INSERT INTO fulfillments (order_id) VALUES ($1)`, orderID)
	return err
}

// VariantForCheckout resolves an active variant's price, display label, and the
// product's fund — the server-side truth used to price a cart line (clients never
// set product prices). Returns a ValidationError for an unknown/inactive variant.
func (s *Service) VariantForCheckout(ctx context.Context, variantID string) (priceCents int64, label string, fundID *string, err error) {
	err = s.db.QueryRow(ctx, `SELECT v.price_cents, p.name || CASE WHEN v.name<>'' THEN ' - '||v.name ELSE '' END,
		p.fund_id::text FROM product_variants v JOIN products p ON p.id=v.product_id
		WHERE v.id=$1 AND v.is_active`, variantID).Scan(&priceCents, &label, &fundID)
	if errors.Is(err, pgx.ErrNoRows) {
		return 0, "", nil, &ValidationError{Msg: "invalid variant"}
	}
	return priceCents, label, fundID, err
}

// ValidateStock reports whether a variant has at least qty available (untracked
// variants and backorder-enabled variants always pass). Call BEFORE charging so a
// cart never charges for stock it can't fulfill. Returns a ValidationError when
// stock is insufficient.
func (s *Service) ValidateStock(ctx context.Context, variantID string, qty int) error {
	if qty <= 0 {
		qty = 1
	}
	return s.checkStock(ctx, variantID, qty)
}

// DecrementInventory reduces on_hand for a variant by qty (no-op for untracked
// variants, which have no inventory row). Mirrors the decrement in PublicBuy.
// Call AFTER a successful charge when materializing a product line.
func (s *Service) DecrementInventory(ctx context.Context, variantID string, qty int) error {
	if qty <= 0 {
		qty = 1
	}
	_, err := s.db.Exec(ctx, `UPDATE inventory SET on_hand = on_hand - $1, updated_at=now() WHERE variant_id=$2`, qty, variantID)
	return err
}

// ShippingAddress is where a physical order should be shipped. Collected at
// checkout and stored on the fulfillment so staff know the destination. Stored as
// jsonb; all fields but line1/city/region/postal_code are optional.
type ShippingAddress struct {
	Name       string `json:"name,omitempty"`
	Line1      string `json:"line1"`
	Line2      string `json:"line2,omitempty"`
	City       string `json:"city"`
	Region     string `json:"region"`
	PostalCode string `json:"postal_code"`
	Country    string `json:"country,omitempty"`
}

// CreateFulfillment opens a fulfillment row for an order (used after a mixed-cart
// checkout that contains at least one physical product line). When addr is
// non-nil, the shipping destination is persisted on the fulfillment so staff can
// see where to ship.
func (s *Service) CreateFulfillment(ctx context.Context, orderID string, addr *ShippingAddress) error {
	if addr == nil {
		_, err := s.db.Exec(ctx, `INSERT INTO fulfillments (order_id) VALUES ($1)`, orderID)
		return err
	}
	raw, err := json.Marshal(addr)
	if err != nil {
		return err
	}
	_, err = s.db.Exec(ctx, `INSERT INTO fulfillments (order_id, shipping_address) VALUES ($1,$2)`, orderID, raw)
	return err
}

func (s *Service) checkStock(ctx context.Context, variantID string, qty int) error {
	var onHand int
	var backorder bool
	err := s.db.QueryRow(ctx, `SELECT on_hand, backorder FROM inventory WHERE variant_id=$1`, variantID).Scan(&onHand, &backorder)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil // no inventory row = untracked
	}
	if err != nil {
		return err
	}
	if !backorder && onHand < qty {
		return &ValidationError{Msg: fmt.Sprintf("insufficient stock (%d available)", onHand)}
	}
	return nil
}

func deref(s *string) string {
	if s == nil {
		return ""
	}
	return *s
}
