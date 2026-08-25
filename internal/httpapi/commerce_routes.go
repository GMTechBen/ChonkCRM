package httpapi

import (
	"context"
	"errors"
	"net/http"

	"github.com/danielgtaylor/huma/v2"

	"gitlab.com/gmtech1/opencrm/internal/domain/commerce"
	"gitlab.com/gmtech1/opencrm/internal/domain/fundraising"
)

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
			Name       string  `json:"name,omitempty"`
			SKU        *string `json:"sku,omitempty"`
			PriceCents int64   `json:"price_cents"`
			OnHand     int     `json:"on_hand,omitempty"`
		}
	}) (*struct{ Body commerce.Variant }, error) {
		if _, err := requirePermission(ctx, "commerce.write"); err != nil {
			return nil, err
		}
		v, err := d.Commerce.AddVariant(ctx, in.ID, in.Body.Name, in.Body.SKU, in.Body.PriceCents, in.Body.OnHand)
		if err != nil {
			return nil, err
		}
		return &struct{ Body commerce.Variant }{Body: *v}, nil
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
			VariantID string `json:"variant_id" format:"uuid"`
			Quantity  int    `json:"quantity,omitempty"`
			Email     string `json:"email" format:"email"`
			FirstName string `json:"first_name,omitempty"`
			LastName  string `json:"last_name,omitempty"`
			Method    string `json:"method,omitempty"`
			Token     string `json:"token,omitempty"`
		}
	}) (*struct {
		Body struct {
			OrderID    string `json:"order_id"`
			Status     string `json:"status"`
			TotalCents int64  `json:"total_cents"`
		}
	}, error) {
		o, err := d.Commerce.PublicBuy(ctx, in.Body.VariantID, in.Body.Quantity, in.Body.Email,
			in.Body.FirstName, in.Body.LastName, in.Body.Method, in.Body.Token)
		if err != nil {
			return nil, commerceErr(err)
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
