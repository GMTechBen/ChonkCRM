package httpapi

import (
	"context"
	"encoding/json"
	"errors"
	"math"
	"net/http"
	"strconv"
	"strings"

	"github.com/danielgtaylor/huma/v2"

	"gitlab.com/gmtech1/opencrm/internal/domain/livegiving"
	"gitlab.com/gmtech1/opencrm/internal/platform/captcha"
)

func liveErr(err error) error {
	if errors.Is(err, livegiving.ErrNotFound) {
		return huma.Error404NotFound("not found")
	}
	return err
}

// registerLiveGiving wires the live fundraising ("gala / raise-the-paddle") API.
// Admin endpoints manage moments, levels, and record floor gifts; a public
// endpoint serves the display snapshot (the SSE stream is mounted separately in
// server.go, since Huma can't stream). Recording a gift NOTIFYs the realtime hub
// so every open display updates instantly.
func registerLiveGiving(api huma.API, d Deps) {
	// ---- Admin: moments ----
	huma.Register(api, huma.Operation{OperationID: "list-moments", Method: http.MethodGet, Path: "/fundraising-moments",
		Summary: "List live fundraising moments", Tags: []string{"live-giving"}, Security: sec()},
		func(ctx context.Context, _ *struct{}) (*struct{ Body []livegiving.Moment }, error) {
			if _, err := requirePermission(ctx, "donations.read"); err != nil {
				return nil, err
			}
			m, err := d.LiveGiving.ListMoments(ctx)
			if err != nil {
				return nil, err
			}
			return &struct{ Body []livegiving.Moment }{Body: m}, nil
		})

	huma.Register(api, huma.Operation{OperationID: "create-moment", Method: http.MethodPost, Path: "/fundraising-moments",
		Summary: "Create a live fundraising moment", Tags: []string{"live-giving"}, Security: sec()},
		func(ctx context.Context, in *struct {
			Body struct {
				Slug            string  `json:"slug"`
				Name            string  `json:"name"`
				CampaignID      string  `json:"campaign_id" format:"uuid"`
				EventID         string  `json:"event_id,omitempty"`
				FundID          string  `json:"fund_id,omitempty"`
				MatchPoolCents  int64   `json:"match_pool_cents,omitempty"`
				MatchMultiplier float64 `json:"match_multiplier,omitempty"`
				TextKeyword     string  `json:"text_keyword,omitempty"`
			}
		}) (*struct{ Body livegiving.Moment }, error) {
			if _, err := requirePermission(ctx, "donations.write"); err != nil {
				return nil, err
			}
			m, err := d.LiveGiving.CreateMoment(ctx, livegiving.MomentInput{
				Slug: in.Body.Slug, Name: in.Body.Name, CampaignID: in.Body.CampaignID,
				EventID: in.Body.EventID, FundID: in.Body.FundID,
				MatchPoolCents: in.Body.MatchPoolCents, MatchMultiplier: in.Body.MatchMultiplier,
				TextKeyword: in.Body.TextKeyword,
			})
			if err != nil {
				return nil, err
			}
			return &struct{ Body livegiving.Moment }{Body: *m}, nil
		})

	huma.Register(api, huma.Operation{OperationID: "get-moment", Method: http.MethodGet, Path: "/fundraising-moments/{id}",
		Summary: "Get a live fundraising moment", Tags: []string{"live-giving"}, Security: sec()},
		func(ctx context.Context, in *struct {
			ID string `path:"id" format:"uuid"`
		}) (*struct{ Body livegiving.Moment }, error) {
			if _, err := requirePermission(ctx, "donations.read"); err != nil {
				return nil, err
			}
			m, err := d.LiveGiving.GetMoment(ctx, in.ID)
			if err != nil {
				return nil, liveErr(err)
			}
			return &struct{ Body livegiving.Moment }{Body: *m}, nil
		})

	huma.Register(api, huma.Operation{OperationID: "update-moment", Method: http.MethodPatch, Path: "/fundraising-moments/{id}",
		Summary: "Update a moment (status, match, name)", Tags: []string{"live-giving"}, Security: sec()},
		func(ctx context.Context, in *struct {
			ID   string `path:"id" format:"uuid"`
			Body struct {
				Name            *string  `json:"name,omitempty"`
				Status          *string  `json:"status,omitempty"`
				MatchPoolCents  *int64   `json:"match_pool_cents,omitempty"`
				MatchMultiplier *float64 `json:"match_multiplier,omitempty"`
				FundID          *string        `json:"fund_id,omitempty"`
				TextKeyword     *string        `json:"text_keyword,omitempty"`
				DisplayConfig   map[string]any `json:"display_config,omitempty"`
			}
		}) (*struct{ Body livegiving.Moment }, error) {
			if _, err := requirePermission(ctx, "donations.write"); err != nil {
				return nil, err
			}
			up := livegiving.MomentUpdate{
				Name: in.Body.Name, Status: in.Body.Status, MatchPoolCents: in.Body.MatchPoolCents,
				MatchMultiplier: in.Body.MatchMultiplier, FundID: in.Body.FundID, TextKeyword: in.Body.TextKeyword,
			}
			if in.Body.DisplayConfig != nil {
				if b, err := json.Marshal(in.Body.DisplayConfig); err == nil {
					cfg := string(b)
					up.DisplayConfig = &cfg
				}
			}
			m, err := d.LiveGiving.UpdateMoment(ctx, in.ID, up)
			if err != nil {
				return nil, liveErr(err)
			}
			return &struct{ Body livegiving.Moment }{Body: *m}, nil
		})

	huma.Register(api, huma.Operation{OperationID: "delete-moment", Method: http.MethodDelete, Path: "/fundraising-moments/{id}",
		Summary: "Delete a moment", Tags: []string{"live-giving"}, Security: sec(), DefaultStatus: http.StatusNoContent},
		func(ctx context.Context, in *struct {
			ID string `path:"id" format:"uuid"`
		}) (*struct{}, error) {
			if _, err := requirePermission(ctx, "donations.write"); err != nil {
				return nil, err
			}
			if err := d.LiveGiving.DeleteMoment(ctx, in.ID); err != nil {
				return nil, liveErr(err)
			}
			return nil, nil
		})

	// ---- Admin: giving levels ----
	huma.Register(api, huma.Operation{OperationID: "add-level", Method: http.MethodPost, Path: "/fundraising-moments/{id}/levels",
		Summary: "Add a fund-a-need level", Tags: []string{"live-giving"}, Security: sec()},
		func(ctx context.Context, in *struct {
			ID   string `path:"id" format:"uuid"`
			Body struct {
				Label       string `json:"label"`
				AmountCents int64  `json:"amount_cents"`
				GoalQty     int    `json:"goal_qty,omitempty"`
				Sort        int    `json:"sort,omitempty"`
			}
		}) (*struct{ Body livegiving.GivingLevel }, error) {
			if _, err := requirePermission(ctx, "donations.write"); err != nil {
				return nil, err
			}
			l, err := d.LiveGiving.AddLevel(ctx, in.ID, livegiving.GivingLevel{
				Label: in.Body.Label, AmountCents: in.Body.AmountCents, GoalQty: in.Body.GoalQty, Sort: in.Body.Sort,
			})
			if err != nil {
				return nil, err
			}
			return &struct{ Body livegiving.GivingLevel }{Body: *l}, nil
		})

	huma.Register(api, huma.Operation{OperationID: "delete-level", Method: http.MethodDelete, Path: "/giving-levels/{id}",
		Summary: "Delete a giving level", Tags: []string{"live-giving"}, Security: sec(), DefaultStatus: http.StatusNoContent},
		func(ctx context.Context, in *struct {
			ID string `path:"id" format:"uuid"`
		}) (*struct{}, error) {
			if _, err := requirePermission(ctx, "donations.write"); err != nil {
				return nil, err
			}
			if err := d.LiveGiving.DeleteLevel(ctx, in.ID); err != nil {
				return nil, err
			}
			return nil, nil
		})

	// ---- Admin: record a floor gift (pledge by default, or paid) ----
	huma.Register(api, huma.Operation{OperationID: "record-floor-gift", Method: http.MethodPost, Path: "/fundraising-moments/{id}/gifts",
		Summary: "Record a live gift (pledge or paid) against a moment", Tags: []string{"live-giving"}, Security: sec()},
		func(ctx context.Context, in *struct {
			ID   string `path:"id" format:"uuid"`
			Body struct {
				ContactID   string `json:"contact_id,omitempty"`
				Email       string `json:"email,omitempty"`
				FirstName   string `json:"first_name,omitempty"`
				LastName    string `json:"last_name,omitempty"`
				AmountCents int64  `json:"amount_cents"`
				LevelID     string `json:"level_id,omitempty"`
				Kind         string `json:"kind,omitempty"` // pledge (default) | paid
				Method       string `json:"method,omitempty"`
				Anonymous    bool   `json:"anonymous,omitempty"`
				PaddleNumber int    `json:"paddle_number,omitempty"`
			}
		}) (*struct{ Body livegiving.FloorGiftResult }, error) {
			p, err := requirePermission(ctx, "donations.write")
			if err != nil {
				return nil, err
			}
			actor := ""
			if p != nil {
				actor = p.SubjectID
			}
			res, err := d.LiveGiving.RecordFloorGift(ctx, livegiving.FloorGiftInput{
				MomentID: in.ID, ContactID: in.Body.ContactID, Email: in.Body.Email,
				FirstName: in.Body.FirstName, LastName: in.Body.LastName, AmountCents: in.Body.AmountCents,
				LevelID: in.Body.LevelID, Kind: in.Body.Kind, Method: in.Body.Method, Anonymous: in.Body.Anonymous,
				PaddleNumber: in.Body.PaddleNumber,
			}, actor)
			if err != nil {
				return nil, liveErr(err)
			}
			// Fan out to every open display, and emit a domain event for automations.
			if d.Live != nil {
				d.Live.notify(ctx, in.ID)
			}
			evt := "pledge.created"
			if res.Kind == "paid" {
				evt = "donation.completed"
			}
			d.Bus.Publish(ctx, evt, map[string]any{
				"contact_id": res.ContactID, "amount_cents": res.Amount,
				"moment_id": res.MomentID, "campaign_id": res.CampaignID, "source": "gala",
			})
			return &struct{ Body livegiving.FloorGiftResult }{Body: *res}, nil
		})

	// ---- Public: display snapshot (by slug). Initial load + polling fallback. ----
	huma.Register(api, huma.Operation{OperationID: "public-moment-snapshot", Method: http.MethodGet, Path: "/public/live/moments/{slug}",
		Summary: "Live snapshot for a fundraising display", Tags: []string{"public"}},
		func(ctx context.Context, in *struct {
			Slug string `path:"slug"`
		}) (*struct{ Body livegiving.Snapshot }, error) {
			m, err := d.LiveGiving.GetMomentBySlug(ctx, in.Slug)
			if err != nil {
				return nil, liveErr(err)
			}
			snap, err := d.LiveGiving.Snapshot(ctx, m.ID)
			if err != nil {
				return nil, liveErr(err)
			}
			return &struct{ Body livegiving.Snapshot }{Body: *snap}, nil
		})

	// ---- Admin: post-event reconciliation / settlement report ----
	huma.Register(api, huma.Operation{OperationID: "moment-report", Method: http.MethodGet, Path: "/fundraising-moments/{id}/report",
		Summary: "Reconciliation report (totals, outstanding pledges, auction results)", Tags: []string{"live-giving"}, Security: sec()},
		func(ctx context.Context, in *struct {
			ID string `path:"id" format:"uuid"`
		}) (*struct{ Body livegiving.Report }, error) {
			if _, err := requirePermission(ctx, "donations.read"); err != nil {
				return nil, err
			}
			r, err := d.LiveGiving.MomentReport(ctx, in.ID)
			if err != nil {
				return nil, liveErr(err)
			}
			return &struct{ Body livegiving.Report }{Body: *r}, nil
		})

	// ---- Admin: batch-collect outstanding pledges (settlement cashier step) ----
	huma.Register(api, huma.Operation{OperationID: "collect-moment", Method: http.MethodPost, Path: "/fundraising-moments/{id}/collect",
		Summary: "Record payment for outstanding pledges (batch)", Tags: []string{"live-giving"}, Security: sec()},
		func(ctx context.Context, in *struct {
			ID   string `path:"id" format:"uuid"`
			Body struct {
				ContactIDs []string `json:"contact_ids,omitempty"`
				Method     string   `json:"method,omitempty"` // card|cash|check|...
			}
		}) (*struct {
			Body struct {
				Collected  int   `json:"collected"`
				TotalCents int64 `json:"total_cents"`
			}
		}, error) {
			p, err := requirePermission(ctx, "donations.write")
			if err != nil {
				return nil, err
			}
			actor := ""
			if p != nil {
				actor = p.SubjectID
			}
			n, cents, err := d.LiveGiving.Collect(ctx, in.ID, in.Body.ContactIDs, in.Body.Method, actor)
			if err != nil {
				return nil, err
			}
			out := &struct {
				Body struct {
					Collected  int   `json:"collected"`
					TotalCents int64 `json:"total_cents"`
				}
			}{}
			out.Body.Collected = n
			out.Body.TotalCents = cents
			if d.Live != nil {
				d.Live.notify(ctx, in.ID)
			}
			return out, nil
		})

	// ---- Admin: moderation feed (includes hidden + real names) ----
	huma.Register(api, huma.Operation{OperationID: "moment-feed", Method: http.MethodGet, Path: "/fundraising-moments/{id}/feed",
		Summary: "Recent gifts for moderation (includes hidden)", Tags: []string{"live-giving"}, Security: sec()},
		func(ctx context.Context, in *struct {
			ID string `path:"id" format:"uuid"`
		}) (*struct{ Body []livegiving.FeedItem }, error) {
			if _, err := requirePermission(ctx, "donations.read"); err != nil {
				return nil, err
			}
			f, err := d.LiveGiving.Feed(ctx, in.ID)
			if err != nil {
				return nil, err
			}
			return &struct{ Body []livegiving.FeedItem }{Body: f}, nil
		})

	// ---- Admin: hide/reveal a gift on the public ticker ----
	huma.Register(api, huma.Operation{OperationID: "moderate-gift", Method: http.MethodPost, Path: "/fundraising-moments/{id}/moderate",
		Summary: "Hide or reveal a gift on the display", Tags: []string{"live-giving"}, Security: sec()},
		func(ctx context.Context, in *struct {
			ID   string `path:"id" format:"uuid"`
			Body struct {
				Kind   string `json:"kind"` // paid | pledge
				GiftID string `json:"gift_id" format:"uuid"`
				Hidden bool   `json:"hidden"`
			}
		}) (*struct{ Body struct{ OK bool `json:"ok"` } }, error) {
			if _, err := requirePermission(ctx, "donations.write"); err != nil {
				return nil, err
			}
			if err := d.LiveGiving.Moderate(ctx, in.Body.Kind, in.Body.GiftID, in.Body.Hidden); err != nil {
				return nil, err
			}
			if d.Live != nil {
				d.Live.notify(ctx, in.ID) // push the moderated ticker to displays
			}
			return &struct{ Body struct{ OK bool `json:"ok"` } }{Body: struct{ OK bool `json:"ok"` }{OK: true}}, nil
		})

	// ---- Public: self-service mobile give (from the QR code on the display) ----
	huma.Register(api, huma.Operation{OperationID: "public-moment-give", Method: http.MethodPost, Path: "/public/live/moments/{slug}/give",
		Summary: "Give to a live fundraising moment (mobile)", Tags: []string{"public"}},
		func(ctx context.Context, in *struct {
			Slug string `path:"slug"`
			Body struct {
				Email       string `json:"email"`
				FirstName   string `json:"first_name,omitempty"`
				LastName    string `json:"last_name,omitempty"`
				AmountCents  int64  `json:"amount_cents"`
				LevelID      string `json:"level_id,omitempty"`
				Anonymous    bool   `json:"anonymous,omitempty"`
				CaptchaToken string `json:"captcha_token,omitempty"`
			}
		}) (*struct {
			Body struct {
				Status      string `json:"status"`
				AmountCents int64  `json:"amount_cents"`
			}
		}, error) {
			if !captcha.VerifyTurnstile(ctx, d.TurnstileSecret, in.Body.CaptchaToken, "") {
				return nil, huma.Error400BadRequest("captcha verification failed")
			}
			if in.Body.AmountCents <= 0 || in.Body.AmountCents > maxPublicGiftCents {
				return nil, huma.Error422UnprocessableEntity("amount out of range")
			}
			m, err := d.LiveGiving.GetMomentBySlug(ctx, in.Slug)
			if err != nil {
				return nil, liveErr(err)
			}
			// Self-service gifts are charged immediately via the configured processor
			// (mock/manual locally) so they land as completed gifts on the screen.
			res, err := d.LiveGiving.RecordFloorGift(ctx, livegiving.FloorGiftInput{
				MomentID: m.ID, Email: in.Body.Email, FirstName: in.Body.FirstName, LastName: in.Body.LastName,
				AmountCents: in.Body.AmountCents, LevelID: in.Body.LevelID, Kind: "paid", Method: "card", Anonymous: in.Body.Anonymous,
			}, "")
			if err != nil {
				return nil, liveErr(err)
			}
			if d.Live != nil {
				d.Live.notify(ctx, m.ID)
			}
			d.Bus.Publish(ctx, "donation.completed", map[string]any{
				"contact_id": res.ContactID, "amount_cents": res.Amount,
				"moment_id": res.MomentID, "campaign_id": res.CampaignID, "source": "gala",
			})
			out := &struct {
				Body struct {
					Status      string `json:"status"`
					AmountCents int64  `json:"amount_cents"`
				}
			}{}
			out.Body.Status = "completed"
			out.Body.AmountCents = res.Amount
			return out, nil
		})

	// ---- Admin: paddles (auctioneer lookup) ----
	huma.Register(api, huma.Operation{OperationID: "list-paddles", Method: http.MethodGet, Path: "/fundraising-moments/{id}/paddles",
		Summary: "List paddle assignments", Tags: []string{"live-giving"}, Security: sec()},
		func(ctx context.Context, in *struct {
			ID string `path:"id" format:"uuid"`
		}) (*struct{ Body []livegiving.Paddle }, error) {
			if _, err := requirePermission(ctx, "donations.read"); err != nil {
				return nil, err
			}
			p, err := d.LiveGiving.ListPaddles(ctx, in.ID)
			if err != nil {
				return nil, err
			}
			return &struct{ Body []livegiving.Paddle }{Body: p}, nil
		})

	huma.Register(api, huma.Operation{OperationID: "assign-paddle", Method: http.MethodPost, Path: "/fundraising-moments/{id}/paddles",
		Summary: "Assign a paddle number to a contact", Tags: []string{"live-giving"}, Security: sec()},
		func(ctx context.Context, in *struct {
			ID   string `path:"id" format:"uuid"`
			Body struct {
				PaddleNumber int    `json:"paddle_number"`
				ContactID    string `json:"contact_id,omitempty"`
				Email        string `json:"email,omitempty"`
				FirstName    string `json:"first_name,omitempty"`
				LastName     string `json:"last_name,omitempty"`
			}
		}) (*struct{ Body livegiving.Paddle }, error) {
			if _, err := requirePermission(ctx, "donations.write"); err != nil {
				return nil, err
			}
			p, err := d.LiveGiving.AssignPaddle(ctx, in.ID, in.Body.PaddleNumber, in.Body.ContactID, in.Body.Email, in.Body.FirstName, in.Body.LastName)
			if err != nil {
				return nil, err
			}
			return &struct{ Body livegiving.Paddle }{Body: *p}, nil
		})

	huma.Register(api, huma.Operation{OperationID: "lookup-paddle", Method: http.MethodGet, Path: "/fundraising-moments/{id}/paddles/{number}",
		Summary: "Look up the holder of a paddle number", Tags: []string{"live-giving"}, Security: sec()},
		func(ctx context.Context, in *struct {
			ID     string `path:"id" format:"uuid"`
			Number int    `path:"number"`
		}) (*struct{ Body livegiving.Paddle }, error) {
			if _, err := requirePermission(ctx, "donations.read"); err != nil {
				return nil, err
			}
			p, err := d.LiveGiving.LookupPaddle(ctx, in.ID, in.Number)
			if err != nil {
				return nil, liveErr(err)
			}
			return &struct{ Body livegiving.Paddle }{Body: *p}, nil
		})

	huma.Register(api, huma.Operation{OperationID: "delete-paddle", Method: http.MethodDelete, Path: "/paddles/{id}",
		Summary: "Remove a paddle assignment", Tags: []string{"live-giving"}, Security: sec(), DefaultStatus: http.StatusNoContent},
		func(ctx context.Context, in *struct {
			ID string `path:"id" format:"uuid"`
		}) (*struct{}, error) {
			if _, err := requirePermission(ctx, "donations.write"); err != nil {
				return nil, err
			}
			if err := d.LiveGiving.DeletePaddle(ctx, in.ID); err != nil {
				return nil, err
			}
			return nil, nil
		})
}

// smsInboundHandler processes inbound text-to-give SMS. Providers (Twilio et al.)
// POST form-encoded {From, Body}; we parse "KEYWORD [amount]", record a pledge, and
// reply via the SMS adapter. Returned as a raw handler (mounted under /public/) so
// it can read form values. Responds with empty TwiML so Twilio doesn't double-send.
func smsInboundHandler(d Deps) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		_ = r.ParseForm()
		from := r.FormValue("From")
		body := r.FormValue("Body")
		if from == "" || body == "" {
			http.Error(w, "missing From/Body", http.StatusBadRequest)
			return
		}
		keyword, amountCents := parseTextGift(body)
		res, err := d.LiveGiving.TextToGive(r.Context(), keyword, from, amountCents)
		if err != nil {
			d.Log.Warn("text-to-give", "err", err)
			http.Error(w, "error", http.StatusInternalServerError)
			return
		}
		if res.Reply != "" && d.SMS != nil {
			if err := d.SMS.Send(r.Context(), from, res.Reply); err != nil {
				d.Log.Warn("text-to-give reply", "err", err)
			}
		}
		if res.Recorded && d.Live != nil {
			d.Live.notify(r.Context(), res.MomentID)
			d.Bus.Publish(r.Context(), "pledge.created", map[string]any{
				"contact_id": res.ContactID, "amount_cents": res.AmountCents, "moment_id": res.MomentID, "source": "sms",
			})
		}
		w.Header().Set("Content-Type", "application/xml")
		_, _ = w.Write([]byte("<Response></Response>"))
	}
}

// parseTextGift splits an SMS body into a keyword and optional amount in cents,
// e.g. "GALA 100" -> ("GALA", 10000); "GALA $50.50" -> ("GALA", 5050); "GALA" -> ("GALA", 0).
func parseTextGift(body string) (string, int64) {
	fields := strings.Fields(strings.TrimSpace(body))
	if len(fields) == 0 {
		return "", 0
	}
	keyword := fields[0]
	if len(fields) < 2 {
		return keyword, 0
	}
	amt := strings.TrimPrefix(strings.ReplaceAll(fields[1], ",", ""), "$")
	f, err := strconv.ParseFloat(amt, 64)
	// Reject non-finite / non-positive / absurd amounts (e.g. "inf", "1e400").
	if err != nil || f <= 0 || math.IsInf(f, 0) || math.IsNaN(f) || f > maxTextGiftDollars {
		return keyword, 0
	}
	return keyword, int64(math.Round(f * 100))
}

// Bounds for unauthenticated (public) money entry, guarding against griefing since
// the moment slug / text keyword is public (printed on the big screen).
const (
	maxTextGiftDollars    = 100000    // $100k via SMS pledge
	maxPublicGiftCents    = 5000000   // $50k self-service mobile gift
	maxPublicBidCents     = 25000000  // $250k online auction bid
)
