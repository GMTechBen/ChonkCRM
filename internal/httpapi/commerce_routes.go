package httpapi

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"

	"github.com/danielgtaylor/huma/v2"

	"gitlab.com/gmtech1/chonk/internal/domain/commerce"
	"gitlab.com/gmtech1/chonk/internal/domain/events"
	"gitlab.com/gmtech1/chonk/internal/domain/fundraising"
	"gitlab.com/gmtech1/chonk/internal/domain/giftcards"
	"gitlab.com/gmtech1/chonk/internal/platform/captcha"
)

// promoBody is the create/update payload for promo codes (avoids Huma treating
// server-owned fields like id/used_count as required).
type promoBody struct {
	Code          string  `json:"code"`
	Description   *string `json:"description,omitempty"`
	DiscountType  string  `json:"discount_type,omitempty" enum:"percent,amount"`
	DiscountValue int64   `json:"discount_value,omitempty"`
	MaxUses       int     `json:"max_uses,omitempty"`
	ActiveFrom    *string `json:"active_from,omitempty"`
	ActiveTo      *string `json:"active_to,omitempty"`
	IsActive      bool    `json:"is_active,omitempty"`
}

func (b promoBody) toModel() commerce.PromoCode {
	return commerce.PromoCode{
		Code: b.Code, Description: b.Description, DiscountType: b.DiscountType,
		DiscountValue: b.DiscountValue, MaxUses: b.MaxUses,
		ActiveFrom: b.ActiveFrom, ActiveTo: b.ActiveTo, IsActive: b.IsActive,
	}
}

func registerCommerce(api huma.API, d Deps) {
	huma.Register(api, huma.Operation{
		OperationID: "create-product", Method: http.MethodPost, Path: "/products",
		Summary: "Create a product", Tags: []string{"commerce"}, Security: sec(),
	}, func(ctx context.Context, in *struct {
		Body struct {
			Slug     string   `json:"slug"`
			Name     string   `json:"name"`
			Kind     string   `json:"kind,omitempty" enum:"physical,digital,ticket"`
			FundID   *string  `json:"fund_id,omitempty"`
			ImageURL *string  `json:"image_url,omitempty"`
			Images   []string `json:"images,omitempty"`
		}
	}) (*struct{ Body commerce.Product }, error) {
		if _, err := requirePermission(ctx, "commerce.write"); err != nil {
			return nil, err
		}
		images := in.Body.Images
		if images == nil && in.Body.ImageURL != nil && *in.Body.ImageURL != "" {
			images = []string{*in.Body.ImageURL}
		}
		p, err := d.Commerce.CreateProduct(ctx, in.Body.Slug, in.Body.Name, in.Body.Kind, in.Body.FundID, images)
		if err != nil {
			return nil, commerceErr(err)
		}
		return &struct{ Body commerce.Product }{Body: *p}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "add-variant", Method: http.MethodPost, Path: "/products/{id}/variants",
		Summary: "Add a variant with inventory", Tags: []string{"commerce"}, Security: sec(),
	}, func(ctx context.Context, in *struct {
		ID   string `path:"id" format:"uuid"`
		Body struct {
			Name           string  `json:"name,omitempty"`
			SKU            *string `json:"sku,omitempty"`
			PriceCents     int64   `json:"price_cents"`
			CompareAtCents *int64  `json:"compare_at_cents,omitempty"`
			OnHand         int     `json:"on_hand,omitempty"`
		}
	}) (*struct{ Body commerce.Variant }, error) {
		if _, err := requirePermission(ctx, "commerce.write"); err != nil {
			return nil, err
		}
		v, err := d.Commerce.AddVariant(ctx, in.ID, in.Body.Name, in.Body.SKU, in.Body.PriceCents, in.Body.CompareAtCents, in.Body.OnHand)
		if err != nil {
			return nil, err
		}
		return &struct{ Body commerce.Variant }{Body: *v}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "update-product", Method: http.MethodPatch, Path: "/products/{id}",
		Summary: "Update a product", Tags: []string{"commerce"}, Security: sec(),
	}, func(ctx context.Context, in *struct {
		ID   string `path:"id" format:"uuid"`
		Body struct {
			Name        string   `json:"name"`
			Description *string  `json:"description,omitempty"`
			Kind        string   `json:"kind,omitempty" enum:"physical,digital,ticket"`
			FundID      *string  `json:"fund_id,omitempty"`
			IsActive    bool     `json:"is_active,omitempty"`
			ImageURL    *string  `json:"image_url,omitempty"`
			Images      []string `json:"images,omitempty"`
		}
	}) (*struct{ Body commerce.Product }, error) {
		if _, err := requirePermission(ctx, "commerce.write"); err != nil {
			return nil, err
		}
		images := in.Body.Images
		if images == nil && in.Body.ImageURL != nil && *in.Body.ImageURL != "" {
			images = []string{*in.Body.ImageURL}
		}
		p, err := d.Commerce.UpdateProduct(ctx, in.ID, in.Body.Name, in.Body.Description, in.Body.FundID, in.Body.Kind, in.Body.IsActive, images)
		if err != nil {
			return nil, commerceErr(err)
		}
		return &struct{ Body commerce.Product }{Body: *p}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "update-variant", Method: http.MethodPatch, Path: "/variants/{id}",
		Summary: "Update a variant's price/sale/stock", Tags: []string{"commerce"}, Security: sec(),
	}, func(ctx context.Context, in *struct {
		ID   string `path:"id" format:"uuid"`
		Body struct {
			Name           string  `json:"name"`
			PriceCents     int64   `json:"price_cents"`
			CompareAtCents *int64  `json:"compare_at_cents,omitempty"`
			SKU            *string `json:"sku,omitempty"`
			OnHand         int     `json:"on_hand,omitempty"`
		}
	}) (*struct {
		Body struct {
			OK bool `json:"ok"`
		}
	}, error) {
		if _, err := requirePermission(ctx, "commerce.write"); err != nil {
			return nil, err
		}
		if err := d.Commerce.UpdateVariant(ctx, in.ID, in.Body.Name, in.Body.PriceCents, in.Body.CompareAtCents, in.Body.SKU, in.Body.OnHand); err != nil {
			return nil, commerceErr(err)
		}
		return &struct {
			Body struct {
				OK bool `json:"ok"`
			}
		}{Body: struct {
			OK bool `json:"ok"`
		}{OK: true}}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "delete-product", Method: http.MethodDelete, Path: "/products/{id}", DefaultStatus: http.StatusNoContent,
		Summary: "Delete a product", Tags: []string{"commerce"}, Security: sec(),
	}, func(ctx context.Context, in *struct {
		ID string `path:"id" format:"uuid"`
	}) (*struct{}, error) {
		if _, err := requirePermission(ctx, "commerce.write"); err != nil {
			return nil, err
		}
		if err := d.Commerce.DeleteProduct(ctx, in.ID); err != nil {
			return nil, commerceErr(err)
		}
		_ = Audit(ctx, d.DB, "delete", "products", in.ID, nil)
		return nil, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "delete-variant", Method: http.MethodDelete, Path: "/variants/{id}", DefaultStatus: http.StatusNoContent,
		Summary: "Delete a variant", Tags: []string{"commerce"}, Security: sec(),
	}, func(ctx context.Context, in *struct {
		ID string `path:"id" format:"uuid"`
	}) (*struct{}, error) {
		if _, err := requirePermission(ctx, "commerce.write"); err != nil {
			return nil, err
		}
		if err := d.Commerce.DeleteVariant(ctx, in.ID); err != nil {
			return nil, commerceErr(err)
		}
		_ = Audit(ctx, d.DB, "delete", "product_variants", in.ID, nil)
		return nil, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "list-products", Method: http.MethodGet, Path: "/products",
		Summary: "List products", Tags: []string{"commerce"}, Security: sec(),
	}, func(ctx context.Context, _ *struct{}) (*struct{ Body []commerce.Product }, error) {
		if _, err := requirePermission(ctx, "commerce.read"); err != nil {
			return nil, err
		}
		p, err := d.Commerce.ListProducts(ctx, false)
		if err != nil {
			return nil, err
		}
		return &struct{ Body []commerce.Product }{Body: p}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "get-product", Method: http.MethodGet, Path: "/products/{id}",
		Summary: "Get a product", Tags: []string{"commerce"}, Security: sec(),
	}, func(ctx context.Context, in *struct {
		ID string `path:"id" format:"uuid"`
	}) (*struct{ Body commerce.Product }, error) {
		if _, err := requirePermission(ctx, "commerce.read"); err != nil {
			return nil, err
		}
		p, err := d.Commerce.GetProduct(ctx, in.ID)
		if err != nil {
			return nil, commerceErr(err)
		}
		return &struct{ Body commerce.Product }{Body: *p}, nil
	})

	// ---- Fulfillment & shipments ----
	huma.Register(api, huma.Operation{
		OperationID: "fulfillment-queue", Method: http.MethodGet, Path: "/fulfillments",
		Summary: "Orders needing fulfillment", Tags: []string{"commerce"}, Security: sec(),
	}, func(ctx context.Context, in *struct {
		IncludeDone bool `query:"include_done"`
	}) (*struct{ Body []commerce.FulfillmentRow }, error) {
		if _, err := requirePermission(ctx, "commerce.read"); err != nil {
			return nil, err
		}
		rows, err := d.Commerce.FulfillmentQueue(ctx, in.IncludeDone)
		if err != nil {
			return nil, err
		}
		return &struct{ Body []commerce.FulfillmentRow }{Body: rows}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "get-fulfillment", Method: http.MethodGet, Path: "/orders/{id}/fulfillment",
		Summary: "Get an order's fulfillment + shipments", Tags: []string{"commerce"}, Security: sec(),
	}, func(ctx context.Context, in *struct {
		ID string `path:"id" format:"uuid"`
	}) (*struct{ Body *commerce.Fulfillment }, error) {
		if _, err := requirePermission(ctx, "commerce.read"); err != nil {
			return nil, err
		}
		f, err := d.Commerce.FulfillmentForOrder(ctx, in.ID)
		if err != nil {
			return nil, err
		}
		return &struct{ Body *commerce.Fulfillment }{Body: f}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "set-fulfillment-status", Method: http.MethodPatch, Path: "/orders/{id}/fulfillment",
		Summary: "Set an order's fulfillment status", Tags: []string{"commerce"}, Security: sec(),
	}, func(ctx context.Context, in *struct {
		ID   string `path:"id" format:"uuid"`
		Body struct {
			Status string `json:"status" enum:"pending,shipped,delivered,cancelled"`
		}
	}) (*struct{ Body *commerce.Fulfillment }, error) {
		if _, err := requirePermission(ctx, "commerce.write"); err != nil {
			return nil, err
		}
		f, err := d.Commerce.SetFulfillmentStatus(ctx, in.ID, in.Body.Status)
		if err != nil {
			return nil, commerceErr(err)
		}
		_ = Audit(ctx, d.DB, "update", "fulfillments", in.ID, nil)
		return &struct{ Body *commerce.Fulfillment }{Body: f}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "add-shipment", Method: http.MethodPost, Path: "/orders/{id}/shipments",
		Summary: "Record a shipment (carrier + tracking)", Tags: []string{"commerce"}, Security: sec(),
	}, func(ctx context.Context, in *struct {
		ID   string `path:"id" format:"uuid"`
		Body struct {
			Carrier  string `json:"carrier,omitempty"`
			Tracking string `json:"tracking,omitempty"`
		}
	}) (*struct{ Body *commerce.Fulfillment }, error) {
		if _, err := requirePermission(ctx, "commerce.write"); err != nil {
			return nil, err
		}
		f, err := d.Commerce.AddShipment(ctx, in.ID, in.Body.Carrier, in.Body.Tracking)
		if err != nil {
			return nil, commerceErr(err)
		}
		_ = Audit(ctx, d.DB, "create", "shipments", in.ID, nil)
		if d.Bus != nil {
			d.Bus.Publish(ctx, "fulfillment.shipped", map[string]any{
				"order_id": in.ID, "carrier": in.Body.Carrier, "tracking": in.Body.Tracking,
			})
		}
		return &struct{ Body *commerce.Fulfillment }{Body: f}, nil
	})

	// ---- Promo codes ----
	huma.Register(api, huma.Operation{
		OperationID: "list-promo-codes", Method: http.MethodGet, Path: "/promo-codes",
		Summary: "List promo codes", Tags: []string{"commerce"}, Security: sec(),
	}, func(ctx context.Context, _ *struct{}) (*struct{ Body []commerce.PromoCode }, error) {
		if _, err := requirePermission(ctx, "commerce.read"); err != nil {
			return nil, err
		}
		p, err := d.Commerce.ListPromoCodes(ctx)
		if err != nil {
			return nil, err
		}
		return &struct{ Body []commerce.PromoCode }{Body: p}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "create-promo-code", Method: http.MethodPost, Path: "/promo-codes",
		Summary: "Create a promo code", Tags: []string{"commerce"}, Security: sec(),
	}, func(ctx context.Context, in *struct{ Body promoBody }) (*struct{ Body commerce.PromoCode }, error) {
		if _, err := requirePermission(ctx, "commerce.write"); err != nil {
			return nil, err
		}
		p, err := d.Commerce.CreatePromoCode(ctx, in.Body.toModel())
		if err != nil {
			return nil, commerceErr(err)
		}
		_ = Audit(ctx, d.DB, "create", "promo_codes", p.ID, nil)
		return &struct{ Body commerce.PromoCode }{Body: *p}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "update-promo-code", Method: http.MethodPatch, Path: "/promo-codes/{id}",
		Summary: "Update a promo code", Tags: []string{"commerce"}, Security: sec(),
	}, func(ctx context.Context, in *struct {
		ID   string `path:"id" format:"uuid"`
		Body promoBody
	}) (*struct{ Body commerce.PromoCode }, error) {
		if _, err := requirePermission(ctx, "commerce.write"); err != nil {
			return nil, err
		}
		p, err := d.Commerce.UpdatePromoCode(ctx, in.ID, in.Body.toModel())
		if err != nil {
			return nil, commerceErr(err)
		}
		_ = Audit(ctx, d.DB, "update", "promo_codes", p.ID, nil)
		return &struct{ Body commerce.PromoCode }{Body: *p}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "delete-promo-code", Method: http.MethodDelete, Path: "/promo-codes/{id}", DefaultStatus: http.StatusNoContent,
		Summary: "Delete a promo code", Tags: []string{"commerce"}, Security: sec(),
	}, func(ctx context.Context, in *struct {
		ID string `path:"id" format:"uuid"`
	}) (*struct{}, error) {
		if _, err := requirePermission(ctx, "commerce.write"); err != nil {
			return nil, err
		}
		if err := d.Commerce.DeletePromoCode(ctx, in.ID); err != nil {
			return nil, commerceErr(err)
		}
		return nil, nil
	})

	// Public promo preview (storefront shows the discount before purchase).
	huma.Register(api, huma.Operation{
		OperationID: "public-promo-preview", Method: http.MethodPost, Path: "/public/promo-preview",
		Summary: "Validate a promo code and return the discount", Tags: []string{"public"},
	}, func(ctx context.Context, in *struct {
		Body struct {
			Code          string `json:"code"`
			SubtotalCents int64  `json:"subtotal_cents"`
		}
	}) (*struct {
		Body struct {
			DiscountCents int64 `json:"discount_cents"`
		}
	}, error) {
		d2, err := d.Commerce.PreviewPromo(ctx, in.Body.Code, in.Body.SubtotalCents)
		if err != nil {
			return nil, commerceErr(err)
		}
		out := &struct {
			Body struct {
				DiscountCents int64 `json:"discount_cents"`
			}
		}{}
		out.Body.DiscountCents = d2
		return out, nil
	})

	// ---- Cart + checkout (staff/authenticated) ----
	huma.Register(api, huma.Operation{
		OperationID: "create-cart", Method: http.MethodPost, Path: "/carts",
		Summary: "Create a cart", Tags: []string{"commerce"}, Security: sec(),
	}, func(ctx context.Context, in *struct {
		Body struct {
			ContactID string `json:"contact_id,omitempty"`
		}
	}) (*struct {
		Body struct {
			Token string `json:"token"`
		}
	}, error) {
		if _, err := requirePermission(ctx, "commerce.write"); err != nil {
			return nil, err
		}
		tok, err := d.Commerce.CreateCart(ctx, in.Body.ContactID)
		if err != nil {
			return nil, err
		}
		out := &struct {
			Body struct {
				Token string `json:"token"`
			}
		}{}
		out.Body.Token = tok
		return out, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "cart-add", Method: http.MethodPost, Path: "/carts/{token}/items",
		Summary: "Add an item to a cart", Tags: []string{"commerce"},
		DefaultStatus: http.StatusNoContent, Security: sec(),
	}, func(ctx context.Context, in *struct {
		Token string `path:"token"`
		Body  struct {
			VariantID string `json:"variant_id" format:"uuid"`
			Quantity  int    `json:"quantity,omitempty"`
		}
	}) (*struct{}, error) {
		if _, err := requirePermission(ctx, "commerce.write"); err != nil {
			return nil, err
		}
		if err := d.Commerce.AddItem(ctx, in.Token, in.Body.VariantID, in.Body.Quantity); err != nil {
			return nil, commerceErr(err)
		}
		return nil, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "cart-checkout", Method: http.MethodPost, Path: "/carts/{token}/checkout",
		Summary: "Check out a cart", Tags: []string{"commerce"}, Security: sec(),
	}, func(ctx context.Context, in *struct {
		Token string `path:"token"`
		Body  struct {
			ContactID string `json:"contact_id" format:"uuid"`
			Method    string `json:"method,omitempty"`
			Token     string `json:"token,omitempty"`
		}
	}) (*struct{ Body fundraising.Order }, error) {
		p, err := requirePermission(ctx, "commerce.write")
		if err != nil {
			return nil, err
		}
		o, err := d.Commerce.Checkout(ctx, in.Token, in.Body.ContactID, in.Body.Method, in.Body.Token, p.SubjectID)
		if err != nil {
			return nil, commerceErr(err)
		}
		_ = Audit(ctx, d.DB, "create", "orders", o.ID, map[string]string{"source": "store"})
		if d.Bus != nil && o.Status == "completed" {
			d.Bus.Publish(ctx, "order.completed", map[string]any{
				"contact_id": o.ContactID, "order_id": o.ID, "amount_cents": o.TotalCents,
			})
		}
		return &struct{ Body fundraising.Order }{Body: *o}, nil
	})

	// ---- Public store ----
	huma.Register(api, huma.Operation{
		OperationID: "public-products", Method: http.MethodGet, Path: "/public/products",
		Summary: "List active products", Tags: []string{"public"},
	}, func(ctx context.Context, _ *struct{}) (*struct{ Body []commerce.Product }, error) {
		p, err := d.Commerce.ListProducts(ctx, true)
		if err != nil {
			return nil, err
		}
		return &struct{ Body []commerce.Product }{Body: p}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "public-product", Method: http.MethodGet, Path: "/public/products/{slug}",
		Summary: "Get an active product", Tags: []string{"public"},
	}, func(ctx context.Context, in *struct {
		Slug string `path:"slug"`
	}) (*struct{ Body commerce.Product }, error) {
		p, err := d.Commerce.GetProductBySlug(ctx, in.Slug)
		if err != nil {
			return nil, commerceErr(err)
		}
		return &struct{ Body commerce.Product }{Body: *p}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "public-buy", Method: http.MethodPost, Path: "/public/buy",
		Summary: "Guest single-item purchase", Tags: []string{"public"},
	}, func(ctx context.Context, in *struct {
		Body struct {
			VariantID    string `json:"variant_id" format:"uuid"`
			Quantity     int    `json:"quantity,omitempty"`
			Email        string `json:"email" format:"email"`
			FirstName    string `json:"first_name,omitempty"`
			LastName     string `json:"last_name,omitempty"`
			Method       string `json:"method,omitempty"`
			Token        string `json:"token,omitempty"`
			GiftCardCode string `json:"gift_card_code,omitempty"`
			PromoCode    string `json:"promo_code,omitempty"`
			CaptchaToken string `json:"captcha_token,omitempty"`
		}
	}) (*struct {
		Body struct {
			OrderID    string `json:"order_id"`
			Status     string `json:"status"`
			TotalCents int64  `json:"total_cents"`
		}
	}, error) {
		if !captcha.VerifyTurnstile(ctx, d.TurnstileSecret, in.Body.CaptchaToken, "") {
			return nil, huma.Error400BadRequest("captcha verification failed")
		}
		// Resolve an optional gift card to a credit that offsets the store charge.
		// The credit is capped at the post-promo total so a gift card + promo can
		// never redeem more than the order is actually worth.
		var credit int64
		if in.Body.GiftCardCode != "" && d.GiftCards != nil {
			card, err := d.GiftCards.GetByCode(ctx, in.Body.GiftCardCode)
			if err != nil {
				return nil, huma.Error422UnprocessableEntity("gift card not found")
			}
			if card.Status != "active" || !giftcards.Applicable(card, "store", "") {
				return nil, huma.Error422UnprocessableEntity("gift card is not valid for the store")
			}
			qty := in.Body.Quantity
			if qty <= 0 {
				qty = 1
			}
			var price int64
			_ = d.DB.QueryRow(ctx, `SELECT price_cents FROM product_variants WHERE id=$1`, in.Body.VariantID).Scan(&price)
			subtotal := price * int64(qty)
			var discount int64
			if in.Body.PromoCode != "" {
				// Ignore preview errors here; PublicBuy re-validates the promo and
				// rejects an invalid code before any redemption happens.
				if disc, derr := d.Commerce.PreviewPromo(ctx, in.Body.PromoCode, subtotal); derr == nil {
					discount = disc
				}
			}
			credit = commerce.CapGiftCredit(subtotal, discount, card.BalanceCents)
		}
		o, err := d.Commerce.PublicBuy(ctx, in.Body.VariantID, in.Body.Quantity, in.Body.Email,
			in.Body.FirstName, in.Body.LastName, in.Body.Method, in.Body.Token, credit, in.Body.PromoCode)
		if err != nil {
			return nil, commerceErr(err)
		}
		if credit > 0 {
			_, _, _ = d.GiftCards.Redeem(ctx, in.Body.GiftCardCode, credit, "store", "", &o.ID, nil)
		}
		out := &struct {
			Body struct {
				OrderID    string `json:"order_id"`
				Status     string `json:"status"`
				TotalCents int64  `json:"total_cents"`
			}
		}{}
		out.Body.OrderID = o.ID
		out.Body.Status = o.Status
		out.Body.TotalCents = o.TotalCents
		return out, nil
	})

	registerPublicCheckout(api, d)
}

// checkoutItem is one line of a unified public cart. Exactly one entity is
// addressed per kind:
//   - product: variant_id (+ quantity) — priced server-side from the variant.
//   - event_registration: event_id (+ optional occurrence_id / price_id / answers)
//     — priced server-side from the event price.
//   - donation: amount_cents (+ optional fund_id) — the ONLY kind where the client
//     sets the amount.
// shippingAddressBody is the optional destination collected on the public
// checkout. Required (line1/city/region/postal_code) whenever the cart contains a
// product line — physical goods must have somewhere to ship.
type shippingAddressBody struct {
	Name       string `json:"name,omitempty"`
	Line1      string `json:"line1,omitempty"`
	Line2      string `json:"line2,omitempty"`
	City       string `json:"city,omitempty"`
	Region     string `json:"region,omitempty"`
	PostalCode string `json:"postal_code,omitempty"`
	Country    string `json:"country,omitempty"`
}

type checkoutItem struct {
	Kind         string          `json:"kind" enum:"product,event_registration,donation"`
	VariantID    string          `json:"variant_id,omitempty" format:"uuid"`
	Quantity     int             `json:"quantity,omitempty"`
	EventID      string          `json:"event_id,omitempty" format:"uuid"`
	OccurrenceID string          `json:"occurrence_id,omitempty"`
	PriceID      string          `json:"price_id,omitempty"`
	Answers      json.RawMessage `json:"answers,omitempty"`
	AmountCents  int64           `json:"amount_cents,omitempty"`
	FundID       string          `json:"fund_id,omitempty"`
}

// registerPublicCheckout mounts POST /public/checkout — one order + one payment
// for a mixed cart of merch, event registrations, and donations placed as a guest.
//
// Ordering (money- and inventory-critical):
//  1. captcha + resolve guest contact.
//  2. PRE-VALIDATE everything with no writes: server-price each line, confirm
//     product stock, and confirm event capacity (a full no-waitlist event aborts
//     HERE, before any charge). Build the PlaceOrder line items.
//  3. PlaceOrder ONCE — creates the order + the single charge (+ optional gift
//     card / promo). If the charge fails, the order comes back non-completed and we
//     create nothing else.
//  4. Only on a completed/pending order do we materialize registrations and
//     decrement inventory — so we never grant a seat or move stock for an unpaid
//     order, and never double-charge (events are materialized with method="").
func registerPublicCheckout(api huma.API, d Deps) {
	huma.Register(api, huma.Operation{
		OperationID: "public-checkout", Method: http.MethodPost, Path: "/public/checkout",
		Summary: "Guest unified cart checkout (merch + events + donations)", Tags: []string{"public"},
	}, func(ctx context.Context, in *struct {
		Body struct {
			Email           string               `json:"email" format:"email"`
			FirstName       string               `json:"first_name,omitempty"`
			LastName        string               `json:"last_name,omitempty"`
			Items           []checkoutItem       `json:"items"`
			ShippingAddress *shippingAddressBody `json:"shipping_address,omitempty"`
			Method          string               `json:"method,omitempty"`
			Token           string               `json:"token,omitempty"`
			GiftCardCode    string               `json:"gift_card_code,omitempty"`
			PromoCode       string               `json:"promo_code,omitempty"`
			CaptchaToken    string               `json:"captcha_token,omitempty"`
		}
	}) (*struct {
		Body checkoutResult
	}, error) {
		b := in.Body
		if !captcha.VerifyTurnstile(ctx, d.TurnstileSecret, b.CaptchaToken, "") {
			return nil, huma.Error400BadRequest("captcha verification failed")
		}
		if b.Email == "" {
			return nil, huma.Error422UnprocessableEntity("email is required")
		}
		if len(b.Items) == 0 {
			return nil, huma.Error422UnprocessableEntity("cart is empty")
		}

		// (1) Resolve the guest contact.
		contactID, err := d.Contacts.FindOrCreateByEmail(ctx, b.Email, b.FirstName, b.LastName, "")
		if err != nil {
			return nil, err
		}

		// (2) PRE-VALIDATE + price every line with NO writes. We accumulate the
		// PlaceOrder line items, the pre-checked event seats to materialize, and the
		// product decrements to apply — but commit none of it until the charge lands.
		type productDec struct {
			variantID string
			qty       int
		}
		var (
			lineItems     []fundraising.LineItem
			seats         []*events.SeatCheck
			decs          []productDec
			productSub    int64 // product subtotal, for promo discounting
			productIdx    []int // index into lineItems of each product line (parallel to its subtotal)
		)
		for _, it := range b.Items {
			switch it.Kind {
			case "product":
				qty := it.Quantity
				if qty <= 0 {
					qty = 1
				}
				price, label, fundID, verr := d.Commerce.VariantForCheckout(ctx, it.VariantID)
				if verr != nil {
					return nil, commerceErr(verr)
				}
				if serr := d.Commerce.ValidateStock(ctx, it.VariantID, qty); serr != nil {
					return nil, commerceErr(serr) // 422 insufficient stock — nothing charged
				}
				vt := "product_variant"
				vid := it.VariantID
				productIdx = append(productIdx, len(lineItems))
				productSub += price * int64(qty)
				lineItems = append(lineItems, fundraising.LineItem{
					Kind: "product", Label: label, AmountCents: price, Quantity: qty,
					FundID: fundID, EntityType: &vt, EntityID: &vid,
				})
				decs = append(decs, productDec{variantID: it.VariantID, qty: qty})

			case "event_registration":
				sc, serr := d.Events.PriceSeat(ctx, it.EventID, it.OccurrenceID, it.PriceID, it.Answers)
				if serr != nil {
					return nil, eventsErr(serr) // full no-waitlist event aborts here — nothing charged
				}
				seats = append(seats, sc)
				// Waitlisted seats are free (and fee-less); registered seats carry the
				// server-priced fee into the single order.
				fee := sc.AmountCents
				if sc.Status == "waitlisted" {
					fee = 0
				}
				et := "event"
				eid := sc.EventID
				lineItems = append(lineItems, fundraising.LineItem{
					Kind: "event_registration", Label: "Event registration", AmountCents: fee, Quantity: 1,
					EntityType: &et, EntityID: &eid,
				})

			case "donation":
				if it.AmountCents <= 0 {
					return nil, huma.Error422UnprocessableEntity("donation amount_cents must be positive")
				}
				var fundID *string
				if it.FundID != "" {
					f := it.FundID
					fundID = &f
				}
				lineItems = append(lineItems, fundraising.LineItem{
					Kind: "donation", Label: "Donation", AmountCents: it.AmountCents, Quantity: 1, FundID: fundID,
				})

			default:
				return nil, huma.Error422UnprocessableEntity("unknown item kind: " + it.Kind)
			}
		}

		// Shipping: a cart with any product line must carry a destination. Require &
		// validate the address up front so an incomplete one aborts before any charge.
		// (Digital/ticket products aren't distinguished at the line level today, so we
		// require shipping for any product line; it's persisted on the fulfillment.)
		var shipAddr *commerce.ShippingAddress
		if len(decs) > 0 {
			sa := b.ShippingAddress
			if sa == nil || sa.Line1 == "" || sa.City == "" || sa.Region == "" || sa.PostalCode == "" {
				return nil, huma.Error422UnprocessableEntity("a shipping address (line1, city, region, postal code) is required for orders with products")
			}
			country := sa.Country
			if country == "" {
				country = "US"
			}
			shipAddr = &commerce.ShippingAddress{
				Name: sa.Name, Line1: sa.Line1, Line2: sa.Line2, City: sa.City,
				Region: sa.Region, PostalCode: sa.PostalCode, Country: country,
			}
		}

		// Promo code: discount applies to the product subtotal only (consistent with
		// the storefront). Validate up front so an invalid code aborts before any
		// charge; spread the discount proportionally across product lines.
		var promoID string
		if b.PromoCode != "" && productSub > 0 {
			disc, pid, derr := d.Commerce.DiscountForCheckout(ctx, b.PromoCode, productSub)
			if derr != nil {
				return nil, commerceErr(derr)
			}
			promoID = pid
			remaining := disc
			for i, li := range productIdx {
				lineSub := lineItems[li].AmountCents * int64(lineItems[li].Quantity)
				var share int64
				if i == len(productIdx)-1 {
					share = remaining // last line absorbs the rounding remainder
				} else {
					share = disc * lineSub / productSub
				}
				remaining -= share
				newUnit := lineItems[li].AmountCents - share/int64(lineItems[li].Quantity)
				if newUnit < 0 {
					newUnit = 0
				}
				lineItems[li].AmountCents = newUnit
			}
		}

		// Gift card: resolve to a credit capped at the post-promo total (never redeem
		// more than the order is worth). The credit offsets the single charge.
		var giftCredit int64
		if b.GiftCardCode != "" && d.GiftCards != nil {
			card, cerr := d.GiftCards.GetByCode(ctx, b.GiftCardCode)
			if cerr != nil {
				return nil, huma.Error422UnprocessableEntity("gift card not found")
			}
			if card.Status != "active" || !giftcards.Applicable(card, "store", "") {
				return nil, huma.Error422UnprocessableEntity("gift card is not valid for checkout")
			}
			var total int64
			for _, li := range lineItems {
				q := li.Quantity
				if q <= 0 {
					q = 1
				}
				total += li.AmountCents * int64(q)
			}
			giftCredit = commerce.CapGiftCredit(total, 0, card.BalanceCents)
		}

		// (3) Place the order + take the single charge.
		method := b.Method
		if method == "" {
			method = "card"
		}
		order, err := d.Fundraising.PlaceOrder(ctx, fundraising.PlaceOrderInput{
			ContactID: contactID, Items: lineItems, Method: method, Token: b.Token,
			Source: "public-checkout", GiftCardCreditCents: giftCredit,
		}, "")
		if err != nil {
			return nil, commerceErr(err)
		}
		// (4) If the charge did not go through, create NOTHING else.
		if order.Status == "failed" {
			return nil, huma.Error402PaymentRequired("payment failed")
		}

		// Charge succeeded (completed or pending) — materialize side effects.
		result := checkoutResult{OrderID: order.ID, Status: order.Status, TotalCents: order.TotalCents}
		result.Registrations = []checkoutReg{}
		for _, sc := range seats {
			reg, rerr := d.Events.MaterializeSeat(ctx, sc, contactID, order.ID, "public-checkout")
			if rerr != nil {
				// The payment already succeeded; surface the error but do not unwind the
				// charge. Log/audit so staff can reconcile. (Kept rare by pre-validation.)
				d.Log.Error("public-checkout: materialize seat failed", "order_id", order.ID, "event_id", sc.EventID, "err", rerr)
				return nil, rerr
			}
			result.Registrations = append(result.Registrations, checkoutReg{EventID: sc.EventID, Status: reg.Status})
		}
		for _, dp := range decs {
			if ierr := d.Commerce.DecrementInventory(ctx, dp.variantID, dp.qty); ierr != nil {
				d.Log.Error("public-checkout: inventory decrement failed", "order_id", order.ID, "variant_id", dp.variantID, "err", ierr)
				return nil, ierr
			}
		}
		if len(decs) > 0 {
			_ = d.Commerce.CreateFulfillment(ctx, order.ID, shipAddr)
		}
		if promoID != "" {
			_, _ = d.DB.Exec(ctx, `UPDATE promo_codes SET used_count = used_count + 1 WHERE id=$1`, promoID)
		}
		if giftCredit > 0 {
			_, _, _ = d.GiftCards.Redeem(ctx, b.GiftCardCode, giftCredit, "store", "", &order.ID, nil)
		}

		_ = Audit(ctx, d.DB, "create", "orders", order.ID, map[string]string{"source": "public-checkout"})
		if d.Bus != nil && order.Status == "completed" {
			d.Bus.Publish(ctx, "order.completed", map[string]any{
				"contact_id": order.ContactID, "order_id": order.ID, "amount_cents": order.TotalCents,
			})
		}
		return &struct{ Body checkoutResult }{Body: result}, nil
	})
}

// checkoutResult is the POST /public/checkout response.
type checkoutResult struct {
	OrderID       string        `json:"order_id"`
	Status        string        `json:"status"`
	TotalCents    int64         `json:"total_cents"`
	Registrations []checkoutReg `json:"registrations"`
}

// checkoutReg reports one event seat's outcome (registered vs waitlisted).
type checkoutReg struct {
	EventID string `json:"event_id"`
	Status  string `json:"status"`
}

func commerceErr(err error) error {
	var ve *commerce.ValidationError
	switch {
	case errors.Is(err, commerce.ErrNotFound):
		return huma.Error404NotFound("not found")
	case errors.As(err, &ve):
		return huma.Error422UnprocessableEntity(ve.Msg)
	default:
		return err
	}
}
