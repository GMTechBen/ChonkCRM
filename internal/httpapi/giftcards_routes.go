package httpapi

import (
	"context"
	"errors"
	"net/http"
	"time"

	"github.com/danielgtaylor/huma/v2"

	"gitlab.com/gmtech1/chonk/internal/domain/giftcards"
	"gitlab.com/gmtech1/chonk/internal/platform/captcha"
)

func gcErr(err error) error {
	if errors.Is(err, giftcards.ErrNotFound) {
		return huma.Error404NotFound("gift card not found")
	}
	return huma.Error422UnprocessableEntity(err.Error())
}

// gcIssueBody is shared by comp-issue, purchase, and public-buy. Method/Token are
// ignored by comp-issue and used by the purchase flows.
type gcIssueBody struct {
	AmountCents        int64      `json:"amount_cents"`
	Currency           string     `json:"currency,omitempty"`
	Scope              string     `json:"scope,omitempty" enum:"any,store,donations,events,memberships"`
	ScopeIDs           []string   `json:"scope_ids,omitempty"`
	RecipientContactID *string    `json:"recipient_contact_id,omitempty"`
	RecipientEmail     *string    `json:"recipient_email,omitempty"`
	RecipientName      *string    `json:"recipient_name,omitempty"`
	Message            *string    `json:"message,omitempty"`
	ExpiresAt          *time.Time `json:"expires_at,omitempty"`
	Method             string     `json:"method,omitempty"`
	Token              string     `json:"token,omitempty"`
	CaptchaToken       string     `json:"captcha_token,omitempty"` // only read by the public purchase route
}

func (b gcIssueBody) toInput(actor string) giftcards.IssueInput {
	return giftcards.IssueInput{
		InitialCents: b.AmountCents, Currency: b.Currency, Scope: b.Scope, ScopeIDs: b.ScopeIDs,
		RecipientContactID: b.RecipientContactID, RecipientEmail: b.RecipientEmail,
		RecipientName: b.RecipientName, Message: b.Message, ExpiresAt: b.ExpiresAt, ActorID: &actor,
	}
}

func registerGiftCards(api huma.API, d Deps) {
	// ---- staff ----
	huma.Register(api, huma.Operation{
		OperationID: "issue-gift-card", Method: http.MethodPost, Path: "/gift-cards",
		Summary: "Issue (comp) a gift card without charging", Tags: []string{"gift-cards"}, Security: sec(),
	}, func(ctx context.Context, in *struct{ Body gcIssueBody }) (*struct{ Body giftcards.GiftCard }, error) {
		p, err := requirePermission(ctx, "commerce.write")
		if err != nil {
			return nil, err
		}
		c, err := d.GiftCards.Issue(ctx, in.Body.toInput(p.SubjectID))
		if err != nil {
			return nil, gcErr(err)
		}
		_ = Audit(ctx, d.DB, "issue", "gift_cards", c.ID, nil)
		return &struct{ Body giftcards.GiftCard }{Body: *c}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "purchase-gift-card", Method: http.MethodPost, Path: "/gift-cards/purchase",
		Summary: "Purchase a gift card (charges the payment processor)", Tags: []string{"gift-cards"}, Security: sec(),
	}, func(ctx context.Context, in *struct{ Body gcIssueBody }) (*struct{ Body giftcards.GiftCard }, error) {
		p, err := requirePermission(ctx, "commerce.write")
		if err != nil {
			return nil, err
		}
		c, err := d.GiftCards.Purchase(ctx, giftcards.PurchaseInput{
			IssueInput: in.Body.toInput(p.SubjectID), Method: in.Body.Method, Token: in.Body.Token,
		})
		if err != nil {
			return nil, gcErr(err)
		}
		_ = Audit(ctx, d.DB, "purchase", "gift_cards", c.ID, nil)
		return &struct{ Body giftcards.GiftCard }{Body: *c}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "list-gift-cards", Method: http.MethodGet, Path: "/gift-cards",
		Summary: "List gift cards", Tags: []string{"gift-cards"}, Security: sec(),
	}, func(ctx context.Context, _ *struct{}) (*struct{ Body []giftcards.GiftCard }, error) {
		if _, err := requirePermission(ctx, "commerce.read"); err != nil {
			return nil, err
		}
		cs, err := d.GiftCards.List(ctx)
		if err != nil {
			return nil, err
		}
		return &struct{ Body []giftcards.GiftCard }{Body: cs}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "get-gift-card", Method: http.MethodGet, Path: "/gift-cards/{id}",
		Summary: "Get a gift card with its ledger", Tags: []string{"gift-cards"}, Security: sec(),
	}, func(ctx context.Context, in *struct {
		ID string `path:"id" format:"uuid"`
	}) (*struct {
		Body struct {
			Card    giftcards.GiftCard `json:"card"`
			History []giftcards.Txn    `json:"history"`
		}
	}, error) {
		if _, err := requirePermission(ctx, "commerce.read"); err != nil {
			return nil, err
		}
		c, err := d.GiftCards.Get(ctx, in.ID)
		if err != nil {
			return nil, gcErr(err)
		}
		h, err := d.GiftCards.History(ctx, in.ID)
		if err != nil {
			return nil, err
		}
		out := &struct {
			Body struct {
				Card    giftcards.GiftCard `json:"card"`
				History []giftcards.Txn    `json:"history"`
			}
		}{}
		out.Body.Card = *c
		out.Body.History = h
		return out, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "adjust-gift-card", Method: http.MethodPost, Path: "/gift-cards/{id}/adjust",
		Summary: "Adjust a gift card's balance", Tags: []string{"gift-cards"}, Security: sec(),
	}, func(ctx context.Context, in *struct {
		ID   string `path:"id" format:"uuid"`
		Body struct {
			DeltaCents int64  `json:"delta_cents"`
			Note       string `json:"note,omitempty"`
		}
	}) (*struct{ Body giftcards.GiftCard }, error) {
		p, err := requirePermission(ctx, "commerce.write")
		if err != nil {
			return nil, err
		}
		c, err := d.GiftCards.Adjust(ctx, in.ID, in.Body.DeltaCents, in.Body.Note, &p.SubjectID)
		if err != nil {
			return nil, gcErr(err)
		}
		return &struct{ Body giftcards.GiftCard }{Body: *c}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "void-gift-card", Method: http.MethodPost, Path: "/gift-cards/{id}/void",
		Summary: "Void a gift card", Tags: []string{"gift-cards"}, Security: sec(),
	}, func(ctx context.Context, in *struct {
		ID string `path:"id" format:"uuid"`
	}) (*struct{ Body giftcards.GiftCard }, error) {
		p, err := requirePermission(ctx, "commerce.write")
		if err != nil {
			return nil, err
		}
		c, err := d.GiftCards.Void(ctx, in.ID, &p.SubjectID)
		if err != nil {
			return nil, gcErr(err)
		}
		return &struct{ Body giftcards.GiftCard }{Body: *c}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "redeem-gift-card", Method: http.MethodPost, Path: "/gift-cards/redeem",
		Summary: "Apply a gift card to an amount (returns amount applied)", Tags: []string{"gift-cards"}, Security: sec(),
	}, func(ctx context.Context, in *struct {
		Body struct {
			Code        string  `json:"code"`
			AmountCents int64   `json:"amount_cents"`
			Scope       string  `json:"scope,omitempty"`
			EntityID    string  `json:"entity_id,omitempty"`
			OrderID     *string `json:"order_id,omitempty"`
		}
	}) (*struct {
		Body struct {
			AppliedCents   int64 `json:"applied_cents"`
			RemainingCents int64 `json:"remaining_cents"`
		}
	}, error) {
		p, err := requirePermission(ctx, "commerce.write")
		if err != nil {
			return nil, err
		}
		applied, card, err := d.GiftCards.Redeem(ctx, in.Body.Code, in.Body.AmountCents, in.Body.Scope, in.Body.EntityID, in.Body.OrderID, &p.SubjectID)
		if err != nil {
			return nil, gcErr(err)
		}
		out := &struct {
			Body struct {
				AppliedCents   int64 `json:"applied_cents"`
				RemainingCents int64 `json:"remaining_cents"`
			}
		}{}
		out.Body.AppliedCents = applied
		out.Body.RemainingCents = card.BalanceCents
		return out, nil
	})

	// ---- public ----
	huma.Register(api, huma.Operation{
		OperationID: "public-gift-card-balance", Method: http.MethodGet, Path: "/public/gift-cards/{code}",
		Summary: "Check a gift card balance by code", Tags: []string{"public"},
	}, func(ctx context.Context, in *struct {
		Code string `path:"code"`
	}) (*struct {
		Body struct {
			Code         string `json:"code"`
			BalanceCents int64  `json:"balance_cents"`
			Currency     string `json:"currency"`
			Status       string `json:"status"`
			Scope        string `json:"scope"`
		}
	}, error) {
		c, err := d.GiftCards.GetByCode(ctx, in.Code)
		if err != nil {
			return nil, gcErr(err)
		}
		out := &struct {
			Body struct {
				Code         string `json:"code"`
				BalanceCents int64  `json:"balance_cents"`
				Currency     string `json:"currency"`
				Status       string `json:"status"`
				Scope        string `json:"scope"`
			}
		}{}
		out.Body.Code = c.Code
		out.Body.BalanceCents = c.BalanceCents
		out.Body.Currency = c.Currency
		out.Body.Status = c.Status
		out.Body.Scope = c.Scope
		return out, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "public-buy-gift-card", Method: http.MethodPost, Path: "/public/gift-cards/purchase",
		Summary: "Buy a gift card (guest, charges the processor)", Tags: []string{"public"},
	}, func(ctx context.Context, in *struct{ Body gcIssueBody }) (*struct {
		Body struct {
			Code         string `json:"code"`
			BalanceCents int64  `json:"balance_cents"`
		}
	}, error) {
		if !captcha.VerifyTurnstile(ctx, d.TurnstileSecret, in.Body.CaptchaToken, "") {
			return nil, huma.Error400BadRequest("captcha verification failed")
		}
		c, err := d.GiftCards.Purchase(ctx, giftcards.PurchaseInput{
			IssueInput: in.Body.toInput(""), Method: "card", Token: in.Body.Token,
		})
		if err != nil {
			return nil, gcErr(err)
		}
		out := &struct {
			Body struct {
				Code         string `json:"code"`
				BalanceCents int64  `json:"balance_cents"`
			}
		}{}
		out.Body.Code = c.Code
		out.Body.BalanceCents = c.BalanceCents
		return out, nil
	})
}
