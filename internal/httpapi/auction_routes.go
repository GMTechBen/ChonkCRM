package httpapi

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"strings"

	"github.com/danielgtaylor/huma/v2"

	"gitlab.com/gmtech1/opencrm/internal/domain/auction"
	"gitlab.com/gmtech1/opencrm/internal/platform/captcha"
	"gitlab.com/gmtech1/opencrm/internal/platform/ports"
)

// statementHTML renders a winner's auction statement email.
func statementHTML(w auction.WinnerStatement) string {
	var b strings.Builder
	fmt.Fprintf(&b, "<p>Hi %s,</p><p>Thank you for supporting Chonk’s trails! Here are the items you won:</p><ul>", w.Name)
	for _, it := range w.Items {
		fmt.Fprintf(&b, "<li>%s — %s</li>", it.Name, dollars(it.AmountCents))
	}
	fmt.Fprintf(&b, "</ul><p><strong>Total: %s</strong></p><p>We’ll be in touch about pickup and payment. Thank you!</p>", dollars(w.TotalCents))
	return b.String()
}

func dollars(cents int64) string {
	if cents%100 == 0 {
		return fmt.Sprintf("$%d", cents/100)
	}
	return fmt.Sprintf("$%d.%02d", cents/100, cents%100)
}

func auctionErr(err error) error {
	if errors.Is(err, auction.ErrNotFound) {
		return huma.Error404NotFound("not found")
	}
	if errors.Is(err, auction.ErrBidTooLow) {
		return huma.Error422UnprocessableEntity(err.Error())
	}
	if errors.Is(err, auction.ErrNotOpen) {
		return huma.Error409Conflict(err.Error())
	}
	return err
}

// registerAuction wires the silent/live auction API: admin item CRUD + close/sell,
// and public item listing + bidding (under /public/live/*). Selling records the
// winning bid as a gift on the moment and pushes the display update.
func registerAuction(api huma.API, d Deps) {
	// ---- Admin: item management ----
	huma.Register(api, huma.Operation{OperationID: "list-auction-items", Method: http.MethodGet, Path: "/fundraising-moments/{id}/auction-items",
		Summary: "List auction items (admin)", Tags: []string{"auction"}, Security: sec()},
		func(ctx context.Context, in *struct {
			ID string `path:"id" format:"uuid"`
		}) (*struct{ Body []auction.Lot }, error) {
			if _, err := requirePermission(ctx, "donations.read"); err != nil {
				return nil, err
			}
			items, err := d.Auction.ListItems(ctx, in.ID)
			if err != nil {
				return nil, err
			}
			return &struct{ Body []auction.Lot }{Body: items}, nil
		})

	huma.Register(api, huma.Operation{OperationID: "create-auction-item", Method: http.MethodPost, Path: "/fundraising-moments/{id}/auction-items",
		Summary: "Create an auction item", Tags: []string{"auction"}, Security: sec()},
		func(ctx context.Context, in *struct {
			ID   string `path:"id" format:"uuid"`
			Body struct {
				Name                 string `json:"name"`
				Description          string `json:"description,omitempty"`
				Category             string `json:"category,omitempty"` // silent | live
				FairMarketValueCents int64  `json:"fair_market_value_cents,omitempty"`
				StartingBidCents     int64  `json:"starting_bid_cents,omitempty"`
				MinIncrementCents    int64  `json:"min_increment_cents,omitempty"`
				ImageURL             string `json:"image_url,omitempty"`
				Sort                 int    `json:"sort,omitempty"`
			}
		}) (*struct{ Body auction.Lot }, error) {
			if _, err := requirePermission(ctx, "donations.write"); err != nil {
				return nil, err
			}
			it, err := d.Auction.CreateItem(ctx, in.ID, auction.LotInput{
				Name: in.Body.Name, Description: in.Body.Description, Category: in.Body.Category,
				FairMarketValueCents: in.Body.FairMarketValueCents, StartingBidCents: in.Body.StartingBidCents,
				MinIncrementCents: in.Body.MinIncrementCents, ImageURL: in.Body.ImageURL, Sort: in.Body.Sort,
			})
			if err != nil {
				return nil, err
			}
			return &struct{ Body auction.Lot }{Body: *it}, nil
		})

	huma.Register(api, huma.Operation{OperationID: "get-auction-item", Method: http.MethodGet, Path: "/auction-items/{id}",
		Summary: "Get an auction item with bids (admin)", Tags: []string{"auction"}, Security: sec()},
		func(ctx context.Context, in *struct {
			ID string `path:"id" format:"uuid"`
		}) (*struct{ Body auction.Lot }, error) {
			if _, err := requirePermission(ctx, "donations.read"); err != nil {
				return nil, err
			}
			it, err := d.Auction.GetItem(ctx, in.ID)
			if err != nil {
				return nil, auctionErr(err)
			}
			return &struct{ Body auction.Lot }{Body: *it}, nil
		})

	huma.Register(api, huma.Operation{OperationID: "delete-auction-item", Method: http.MethodDelete, Path: "/auction-items/{id}",
		Summary: "Delete an auction item", Tags: []string{"auction"}, Security: sec(), DefaultStatus: http.StatusNoContent},
		func(ctx context.Context, in *struct {
			ID string `path:"id" format:"uuid"`
		}) (*struct{}, error) {
			if _, err := requirePermission(ctx, "donations.write"); err != nil {
				return nil, err
			}
			if err := d.Auction.DeleteItem(ctx, in.ID); err != nil {
				return nil, auctionErr(err)
			}
			return nil, nil
		})

	// ---- Admin: close (silent → high bidder) / sell (live hammer) ----
	huma.Register(api, huma.Operation{OperationID: "close-auction-item", Method: http.MethodPost, Path: "/auction-items/{id}/close",
		Summary: "Close a silent item, awarding it to the high bidder", Tags: []string{"auction"}, Security: sec()},
		func(ctx context.Context, in *struct {
			ID string `path:"id" format:"uuid"`
		}) (*struct{ Body auction.Lot }, error) {
			if _, err := requirePermission(ctx, "donations.write"); err != nil {
				return nil, err
			}
			it, err := d.Auction.CloseItem(ctx, in.ID)
			if err != nil {
				return nil, auctionErr(err)
			}
			pushMoment(ctx, d, it.MomentID)
			return &struct{ Body auction.Lot }{Body: *it}, nil
		})

	huma.Register(api, huma.Operation{OperationID: "sell-auction-item", Method: http.MethodPost, Path: "/auction-items/{id}/sell",
		Summary: "Hammer a live item to a winner (by contact or paddle)", Tags: []string{"auction"}, Security: sec()},
		func(ctx context.Context, in *struct {
			ID   string `path:"id" format:"uuid"`
			Body struct {
				WinnerContactID string `json:"winner_contact_id,omitempty"`
				PaddleNumber    int    `json:"paddle_number,omitempty"`
				Email           string `json:"email,omitempty"`
				SoldCents       int64  `json:"sold_cents"`
			}
		}) (*struct{ Body auction.Lot }, error) {
			if _, err := requirePermission(ctx, "donations.write"); err != nil {
				return nil, err
			}
			momentID, err := d.Auction.MomentIDForItem(ctx, in.ID)
			if err != nil {
				return nil, auctionErr(err)
			}
			winner := in.Body.WinnerContactID
			if winner == "" && in.Body.PaddleNumber > 0 {
				p, err := d.LiveGiving.LookupPaddle(ctx, momentID, in.Body.PaddleNumber)
				if err != nil {
					return nil, huma.Error404NotFound("paddle not found")
				}
				winner = p.ContactID
			}
			if winner == "" && in.Body.Email != "" {
				winner, err = d.Contacts.FindOrCreateByEmail(ctx, in.Body.Email, "", "", "")
				if err != nil {
					return nil, err
				}
			}
			it, err := d.Auction.SellItem(ctx, in.ID, winner, in.Body.SoldCents)
			if err != nil {
				return nil, auctionErr(err)
			}
			pushMoment(ctx, d, it.MomentID)
			return &struct{ Body auction.Lot }{Body: *it}, nil
		})

	// ---- Admin: void a bid (mistaken / griefing) ----
	huma.Register(api, huma.Operation{OperationID: "void-bid", Method: http.MethodDelete, Path: "/auction-bids/{id}",
		Summary: "Void a bid on an open item", Tags: []string{"auction"}, Security: sec(), DefaultStatus: http.StatusNoContent},
		func(ctx context.Context, in *struct {
			ID string `path:"id" format:"uuid"`
		}) (*struct{}, error) {
			if _, err := requirePermission(ctx, "donations.write"); err != nil {
				return nil, err
			}
			momentID, err := d.Auction.VoidBid(ctx, in.ID)
			if err != nil {
				return nil, auctionErr(err)
			}
			pushMoment(ctx, d, momentID)
			return nil, nil
		})

	// ---- Admin: email settlement statements to winners ----
	huma.Register(api, huma.Operation{OperationID: "email-statements", Method: http.MethodPost, Path: "/fundraising-moments/{id}/email-statements",
		Summary: "Email each auction winner their statement", Tags: []string{"auction"}, Security: sec()},
		func(ctx context.Context, in *struct {
			ID string `path:"id" format:"uuid"`
		}) (*struct {
			Body struct {
				Sent int `json:"sent"`
			}
		}, error) {
			if _, err := requirePermission(ctx, "donations.write"); err != nil {
				return nil, err
			}
			winners, err := d.Auction.Settlement(ctx, in.ID)
			if err != nil {
				return nil, err
			}
			sent := 0
			for _, w := range winners {
				if w.Email == "" || d.Mail == nil {
					continue
				}
				if err := d.Mail.Send(ctx, ports.Email{
					From: d.MailFrom, To: []string{w.Email},
					Subject: "Your auction items — Chonk Cat Collective",
					HTML:    statementHTML(w),
				}); err != nil {
					d.Log.Warn("statement email", "err", err)
					continue
				}
				sent++
			}
			out := &struct {
				Body struct {
					Sent int `json:"sent"`
				}
			}{}
			out.Body.Sent = sent
			return out, nil
		})

	// ---- Admin: settlement (per-winner statements) ----
	huma.Register(api, huma.Operation{OperationID: "auction-settlement", Method: http.MethodGet, Path: "/fundraising-moments/{id}/settlement",
		Summary: "Auction settlement grouped by winner", Tags: []string{"auction"}, Security: sec()},
		func(ctx context.Context, in *struct {
			ID string `path:"id" format:"uuid"`
		}) (*struct{ Body []auction.WinnerStatement }, error) {
			if _, err := requirePermission(ctx, "donations.read"); err != nil {
				return nil, err
			}
			st, err := d.Auction.Settlement(ctx, in.ID)
			if err != nil {
				return nil, err
			}
			return &struct{ Body []auction.WinnerStatement }{Body: st}, nil
		})

	// ---- Public: browse items + place a bid (silent auction, mobile) ----
	huma.Register(api, huma.Operation{OperationID: "public-auction-items", Method: http.MethodGet, Path: "/public/live/moments/{slug}/auction",
		Summary: "List auction items for a moment (public)", Tags: []string{"public"}},
		func(ctx context.Context, in *struct {
			Slug string `path:"slug"`
		}) (*struct{ Body []auction.Lot }, error) {
			m, err := d.LiveGiving.GetMomentBySlug(ctx, in.Slug)
			if err != nil {
				return nil, liveErr(err)
			}
			items, err := d.Auction.ListItems(ctx, m.ID)
			if err != nil {
				return nil, err
			}
			return &struct{ Body []auction.Lot }{Body: items}, nil
		})

	huma.Register(api, huma.Operation{OperationID: "public-auction-item", Method: http.MethodGet, Path: "/public/live/auction-items/{id}",
		Summary: "Get an auction item (public)", Tags: []string{"public"}},
		func(ctx context.Context, in *struct {
			ID string `path:"id" format:"uuid"`
		}) (*struct{ Body auction.Lot }, error) {
			it, err := d.Auction.GetItem(ctx, in.ID)
			if err != nil {
				return nil, auctionErr(err)
			}
			return &struct{ Body auction.Lot }{Body: *it}, nil
		})

	huma.Register(api, huma.Operation{OperationID: "public-place-bid", Method: http.MethodPost, Path: "/public/live/auction-items/{id}/bids",
		Summary: "Place a bid on an auction item (public)", Tags: []string{"public"}},
		func(ctx context.Context, in *struct {
			ID   string `path:"id" format:"uuid"`
			Body struct {
				Email       string `json:"email,omitempty"`
				Phone       string `json:"phone,omitempty"`
				FirstName    string `json:"first_name,omitempty"`
				LastName     string `json:"last_name,omitempty"`
				AmountCents  int64  `json:"amount_cents"`
				CaptchaToken string `json:"captcha_token,omitempty"`
			}
		}) (*struct{ Body auction.BidResult }, error) {
			if !captcha.VerifyTurnstile(ctx, d.TurnstileSecret, in.Body.CaptchaToken, "") {
				return nil, huma.Error400BadRequest("captcha verification failed")
			}
			if in.Body.AmountCents <= 0 || in.Body.AmountCents > maxPublicBidCents {
				return nil, huma.Error422UnprocessableEntity("bid amount out of range")
			}
			res, err := d.Auction.PlaceBid(ctx, in.ID, auction.BidInput{
				Email: in.Body.Email, Phone: in.Body.Phone, FirstName: in.Body.FirstName, LastName: in.Body.LastName,
				AmountCents: in.Body.AmountCents, Source: "online",
			})
			if err != nil {
				return nil, auctionErr(err)
			}
			if res.Lot != nil {
				pushMoment(ctx, d, res.Lot.MomentID) // wake displays + bidding pages
			}
			return &struct{ Body auction.BidResult }{Body: *res}, nil
		})
}

// pushMoment fans a moment's refreshed snapshot out to any open displays.
func pushMoment(ctx context.Context, d Deps, momentID string) {
	if d.Live != nil && momentID != "" {
		d.Live.notify(ctx, momentID)
	}
}
