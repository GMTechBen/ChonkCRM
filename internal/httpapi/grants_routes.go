package httpapi

import (
	"context"
	"errors"
	"net/http"

	"github.com/danielgtaylor/huma/v2"

	"gitlab.com/gmtech1/opencrm/internal/domain/grants"
)

type grantBody struct {
	Name                 string `json:"name"`
	Grantor              string `json:"grantor,omitempty"`
	Program              string `json:"program,omitempty"`
	Status               string `json:"status,omitempty" enum:"prospect,applied,awarded,declined,reporting,closed"`
	AmountRequestedCents int64  `json:"amount_requested_cents,omitempty"`
	AmountAwardedCents   int64  `json:"amount_awarded_cents,omitempty"`
	FundID               string `json:"fund_id,omitempty"`
	SubmittedDate        string `json:"submitted_date,omitempty"`
	DecisionDate         string `json:"decision_date,omitempty"`
	ReportDueDate        string `json:"report_due_date,omitempty"`
	Notes                string `json:"notes,omitempty"`
}

func (b grantBody) toInput() grants.Input {
	return grants.Input{
		Name: b.Name, Grantor: b.Grantor, Program: b.Program, Status: b.Status,
		AmountRequestedCents: b.AmountRequestedCents, AmountAwardedCents: b.AmountAwardedCents,
		FundID: b.FundID, SubmittedDate: b.SubmittedDate, DecisionDate: b.DecisionDate,
		ReportDueDate: b.ReportDueDate, Notes: b.Notes,
	}
}

func grantErr(err error) error {
	if errors.Is(err, grants.ErrNotFound) {
		return huma.Error404NotFound("not found")
	}
	return err
}

func registerGrants(api huma.API, d Deps) {
	huma.Register(api, huma.Operation{OperationID: "list-grants", Method: http.MethodGet, Path: "/grants",
		Summary: "List grants", Tags: []string{"grants"}, Security: sec()},
		func(ctx context.Context, _ *struct{}) (*struct{ Body []grants.Grant }, error) {
			if _, err := requirePermission(ctx, "grants.read"); err != nil {
				return nil, err
			}
			g, err := d.Grants.List(ctx)
			if err != nil {
				return nil, err
			}
			return &struct{ Body []grants.Grant }{Body: g}, nil
		})

	huma.Register(api, huma.Operation{OperationID: "grant-stats", Method: http.MethodGet, Path: "/reports/grant-stats",
		Summary: "Grants pipeline rollup", Tags: []string{"grants"}, Security: sec()},
		func(ctx context.Context, _ *struct{}) (*struct{ Body grants.PipelineStats }, error) {
			if _, err := requirePermission(ctx, "grants.read"); err != nil {
				return nil, err
			}
			st, err := d.Grants.Stats(ctx)
			if err != nil {
				return nil, err
			}
			return &struct{ Body grants.PipelineStats }{Body: *st}, nil
		})

	huma.Register(api, huma.Operation{OperationID: "get-grant", Method: http.MethodGet, Path: "/grants/{id}",
		Summary: "Get a grant", Tags: []string{"grants"}, Security: sec()},
		func(ctx context.Context, in *struct {
			ID string `path:"id" format:"uuid"`
		}) (*struct{ Body grants.Grant }, error) {
			if _, err := requirePermission(ctx, "grants.read"); err != nil {
				return nil, err
			}
			g, err := d.Grants.Get(ctx, in.ID)
			if err != nil {
				return nil, grantErr(err)
			}
			return &struct{ Body grants.Grant }{Body: *g}, nil
		})

	huma.Register(api, huma.Operation{OperationID: "create-grant", Method: http.MethodPost, Path: "/grants",
		Summary: "Create a grant", Tags: []string{"grants"}, Security: sec()},
		func(ctx context.Context, in *struct{ Body grantBody }) (*struct{ Body grants.Grant }, error) {
			if _, err := requirePermission(ctx, "grants.write"); err != nil {
				return nil, err
			}
			g, err := d.Grants.Create(ctx, in.Body.toInput())
			if err != nil {
				return nil, err
			}
			return &struct{ Body grants.Grant }{Body: *g}, nil
		})

	huma.Register(api, huma.Operation{OperationID: "update-grant", Method: http.MethodPatch, Path: "/grants/{id}",
		Summary: "Update a grant", Tags: []string{"grants"}, Security: sec()},
		func(ctx context.Context, in *struct {
			ID   string `path:"id" format:"uuid"`
			Body grantBody
		}) (*struct{ Body grants.Grant }, error) {
			if _, err := requirePermission(ctx, "grants.write"); err != nil {
				return nil, err
			}
			g, err := d.Grants.Update(ctx, in.ID, in.Body.toInput())
			if err != nil {
				return nil, grantErr(err)
			}
			return &struct{ Body grants.Grant }{Body: *g}, nil
		})

	huma.Register(api, huma.Operation{OperationID: "delete-grant", Method: http.MethodDelete, Path: "/grants/{id}", DefaultStatus: http.StatusNoContent,
		Summary: "Delete a grant", Tags: []string{"grants"}, Security: sec()},
		func(ctx context.Context, in *struct {
			ID string `path:"id" format:"uuid"`
		}) (*struct{}, error) {
			if _, err := requirePermission(ctx, "grants.write"); err != nil {
				return nil, err
			}
			if err := d.Grants.Delete(ctx, in.ID); err != nil {
				return nil, grantErr(err)
			}
			_ = Audit(ctx, d.DB, "delete", "grants", in.ID, nil)
			return nil, nil
		})
}
