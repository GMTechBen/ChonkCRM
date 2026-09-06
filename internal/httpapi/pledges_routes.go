package httpapi

import (
	"context"
	"errors"
	"net/http"

	"github.com/danielgtaylor/huma/v2"

	"gitlab.com/gmtech1/opencrm/internal/domain/pledges"
)

func pledgeErr(err error) error {
	if errors.Is(err, pledges.ErrNotFound) {
		return huma.Error404NotFound("not found")
	}
	return err
}

func registerPledges(api huma.API, d Deps) {
	huma.Register(api, huma.Operation{OperationID: "list-pledges", Method: http.MethodGet, Path: "/pledges",
		Summary: "List pledges", Tags: []string{"pledges"}, Security: sec()},
		func(ctx context.Context, _ *struct{}) (*struct{ Body []pledges.Pledge }, error) {
			if _, err := requirePermission(ctx, "pledges.read"); err != nil {
				return nil, err
			}
			p, err := d.Pledges.List(ctx)
			if err != nil {
				return nil, err
			}
			return &struct{ Body []pledges.Pledge }{Body: p}, nil
		})

	huma.Register(api, huma.Operation{OperationID: "pledge-stats", Method: http.MethodGet, Path: "/reports/pledge-stats",
		Summary: "Pledge rollup", Tags: []string{"pledges"}, Security: sec()},
		func(ctx context.Context, _ *struct{}) (*struct{ Body pledges.PledgeStats }, error) {
			if _, err := requirePermission(ctx, "pledges.read"); err != nil {
				return nil, err
			}
			st, err := d.Pledges.Stats(ctx)
			if err != nil {
				return nil, err
			}
			return &struct{ Body pledges.PledgeStats }{Body: *st}, nil
		})

	huma.Register(api, huma.Operation{OperationID: "get-pledge", Method: http.MethodGet, Path: "/pledges/{id}",
		Summary: "Get a pledge with schedule", Tags: []string{"pledges"}, Security: sec()},
		func(ctx context.Context, in *struct {
			ID string `path:"id" format:"uuid"`
		}) (*struct{ Body pledges.Pledge }, error) {
			if _, err := requirePermission(ctx, "pledges.read"); err != nil {
				return nil, err
			}
			p, err := d.Pledges.Get(ctx, in.ID)
			if err != nil {
				return nil, pledgeErr(err)
			}
			return &struct{ Body pledges.Pledge }{Body: *p}, nil
		})

	huma.Register(api, huma.Operation{OperationID: "create-pledge", Method: http.MethodPost, Path: "/pledges",
		Summary: "Create a pledge (generates schedule)", Tags: []string{"pledges"}, Security: sec()},
		func(ctx context.Context, in *struct {
			Body struct {
				ContactID    string `json:"contact_id" format:"uuid"`
				AmountCents  int64  `json:"amount_cents"`
				Installments int    `json:"installments"`
				Frequency    string `json:"frequency,omitempty" doc:"week|month|quarter|year"`
				StartDate    string `json:"start_date,omitempty"`
				FundID       string `json:"fund_id,omitempty"`
				CampaignID   string `json:"campaign_id,omitempty"`
				Notes        string `json:"notes,omitempty"`
			}
		}) (*struct{ Body pledges.Pledge }, error) {
			if _, err := requirePermission(ctx, "pledges.write"); err != nil {
				return nil, err
			}
			p, err := d.Pledges.Create(ctx, pledges.Input{
				ContactID: in.Body.ContactID, AmountCents: in.Body.AmountCents, Installments: in.Body.Installments,
				Frequency: in.Body.Frequency, StartDate: in.Body.StartDate, FundID: in.Body.FundID,
				CampaignID: in.Body.CampaignID, Notes: in.Body.Notes,
			})
			if err != nil {
				return nil, err
			}
			return &struct{ Body pledges.Pledge }{Body: *p}, nil
		})

	huma.Register(api, huma.Operation{OperationID: "update-pledge", Method: http.MethodPatch, Path: "/pledges/{id}",
		Summary: "Update a pledge (status, notes, designation)", Tags: []string{"pledges"}, Security: sec()},
		func(ctx context.Context, in *struct {
			ID   string `path:"id" format:"uuid"`
			Body pledges.UpdateInput
		}) (*struct{ Body pledges.Pledge }, error) {
			if _, err := requirePermission(ctx, "pledges.write"); err != nil {
				return nil, err
			}
			p, err := d.Pledges.Update(ctx, in.ID, in.Body)
			if err != nil {
				if errors.Is(err, pledges.ErrNotFound) {
					return nil, huma.Error404NotFound("not found")
				}
				return nil, huma.Error422UnprocessableEntity(err.Error())
			}
			_ = Audit(ctx, d.DB, "update", "pledges", p.ID, nil)
			return &struct{ Body pledges.Pledge }{Body: *p}, nil
		})

	huma.Register(api, huma.Operation{OperationID: "pay-pledge-installment", Method: http.MethodPost,
		Path: "/pledges/{id}/installments/{installmentId}/pay", DefaultStatus: http.StatusNoContent,
		Summary: "Record payment of a pledge installment", Tags: []string{"pledges"}, Security: sec()},
		func(ctx context.Context, in *struct {
			ID            string `path:"id" format:"uuid"`
			InstallmentID string `path:"installmentId" format:"uuid"`
			Body          struct {
				Method string `json:"method,omitempty"`
			}
		}) (*struct{}, error) {
			p, err := requirePermission(ctx, "pledges.write")
			if err != nil {
				return nil, err
			}
			if err := d.Pledges.Pay(ctx, in.ID, in.InstallmentID, in.Body.Method, p.SubjectID); err != nil {
				return nil, pledgeErr(err)
			}
			if d.Bus != nil {
				if pl, e := d.Pledges.Get(ctx, in.ID); e == nil {
					d.Bus.Publish(ctx, "pledge.payment", map[string]any{"contact_id": pl.ContactID, "pledge_id": pl.ID})
				}
			}
			return nil, nil
		})
}
