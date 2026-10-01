package httpapi

import (
	"context"
	"errors"
	"net/http"

	"github.com/danielgtaylor/huma/v2"

	"gitlab.com/gmtech1/opencrm/internal/domain/commerce"
	"gitlab.com/gmtech1/opencrm/internal/domain/fundraising"
	"gitlab.com/gmtech1/opencrm/internal/domain/giftcards"
	"gitlab.com/gmtech1/opencrm/internal/platform/captcha"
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
			Slug   string  `json:"slug"`
			Name   string  `json:"name"`
			Kind   string  `json:"kind,omitempty" enum:"physical,digital,ticket"`
			FundID *string `json:"fund_id,omitempty"`
		}
	}) (*struct{ Body commerce.Product }, error) {
		if _, err := requirePermission(ctx, "commerce.write"); err != nil {
			return nil, err
		}
		p, err := d.Commerce.CreateProduct(ctx, in.Body.Slug, in.Body.Name, in.Body.Kind, in.Body.FundID)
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
			Name        string  `json:"name"`
			Description *string `json:"description,omitempty"`
			Kind        string  `json:"kind,omitempty" enum:"physical,digital,ticket"`
			FundID      *string `json:"fund_id,omitempty"`
			IsActive    bool    `json:"is_active,omitempty"`
		}
	}) (*struct{ Body commerce.Product }, error) {
		if _, err := requirePermission(ctx, "commerce.write"); err != nil {
			return nil, err
		}
		p, err := d.Commerce.UpdateProduct(ctx, in.ID, in.Body.Name, in.Body.Description, in.Body.FundID, in.Body.Kind, in.Body.IsActive)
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
