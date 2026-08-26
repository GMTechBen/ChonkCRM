package httpapi

import (
	"context"
	"errors"
	"net/http"

	"github.com/danielgtaylor/huma/v2"

	"gitlab.com/gmtech1/opencrm/internal/domain/cases"
)

type caseBody struct {
	ContactID  string `json:"contact_id,omitempty" format:"uuid"`
	CaseTypeID string `json:"case_type_id,omitempty"`
	Subject    string `json:"subject,omitempty"`
	Status     string `json:"status,omitempty" doc:"open|resolved|closed"`
	Priority   string `json:"priority,omitempty" doc:"low|normal|high"`
	AssigneeID string `json:"assignee_id,omitempty"`
	Details    string `json:"details,omitempty"`
}

func (b caseBody) toInput() cases.Input {
	return cases.Input{ContactID: b.ContactID, CaseTypeID: b.CaseTypeID, Subject: b.Subject,
		Status: b.Status, Priority: b.Priority, AssigneeID: b.AssigneeID, Details: b.Details}
}

func caseErr(err error) error {
	if errors.Is(err, cases.ErrNotFound) {
		return huma.Error404NotFound("not found")
	}
	return err
}

func registerCases(api huma.API, d Deps) {
	huma.Register(api, huma.Operation{OperationID: "list-cases", Method: http.MethodGet, Path: "/cases",
		Summary: "List cases", Tags: []string{"cases"}, Security: sec()},
		func(ctx context.Context, in *struct {
			Status string `query:"status"`
		}) (*struct{ Body []cases.Case }, error) {
			if _, err := requirePermission(ctx, "cases.read"); err != nil {
				return nil, err
			}
			k, err := d.Cases.List(ctx, in.Status, "")
			if err != nil {
				return nil, err
			}
			return &struct{ Body []cases.Case }{Body: k}, nil
		})

	huma.Register(api, huma.Operation{OperationID: "case-types", Method: http.MethodGet, Path: "/case-types",
		Summary: "List case types", Tags: []string{"cases"}, Security: sec()},
		func(ctx context.Context, _ *struct{}) (*struct{ Body []cases.CaseType }, error) {
			if _, err := requirePermission(ctx, "cases.read"); err != nil {
				return nil, err
			}
			t, err := d.Cases.ListTypes(ctx)
			if err != nil {
				return nil, err
			}
			return &struct{ Body []cases.CaseType }{Body: t}, nil
		})

	huma.Register(api, huma.Operation{OperationID: "case-stats", Method: http.MethodGet, Path: "/reports/case-stats",
		Summary: "Case rollup", Tags: []string{"cases"}, Security: sec()},
		func(ctx context.Context, _ *struct{}) (*struct{ Body cases.CaseStats }, error) {
			if _, err := requirePermission(ctx, "cases.read"); err != nil {
				return nil, err
			}
			st, err := d.Cases.Stats(ctx)
			if err != nil {
				return nil, err
			}
			return &struct{ Body cases.CaseStats }{Body: *st}, nil
		})

	huma.Register(api, huma.Operation{OperationID: "contact-cases", Method: http.MethodGet, Path: "/contacts/{id}/cases",
		Summary: "Cases for a contact", Tags: []string{"cases"}, Security: sec()},
		func(ctx context.Context, in *ContactIDPath) (*struct{ Body []cases.Case }, error) {
			if _, err := requirePermission(ctx, "cases.read"); err != nil {
				return nil, err
			}
			k, err := d.Cases.List(ctx, "", in.ID)
			if err != nil {
				return nil, err
			}
			return &struct{ Body []cases.Case }{Body: k}, nil
		})

	huma.Register(api, huma.Operation{OperationID: "get-case", Method: http.MethodGet, Path: "/cases/{id}",
		Summary: "Get a case", Tags: []string{"cases"}, Security: sec()},
		func(ctx context.Context, in *struct {
			ID string `path:"id" format:"uuid"`
		}) (*struct{ Body cases.Case }, error) {
			if _, err := requirePermission(ctx, "cases.read"); err != nil {
				return nil, err
			}
			k, err := d.Cases.Get(ctx, in.ID)
			if err != nil {
				return nil, caseErr(err)
			}
			return &struct{ Body cases.Case }{Body: *k}, nil
		})

	huma.Register(api, huma.Operation{OperationID: "create-case", Method: http.MethodPost, Path: "/cases",
		Summary: "Create a case", Tags: []string{"cases"}, Security: sec()},
		func(ctx context.Context, in *struct{ Body caseBody }) (*struct{ Body cases.Case }, error) {
			if _, err := requirePermission(ctx, "cases.write"); err != nil {
				return nil, err
			}
			k, err := d.Cases.Create(ctx, in.Body.toInput())
			if err != nil {
				return nil, err
			}
			if d.Bus != nil {
				d.Bus.Publish(ctx, "case.created", map[string]any{"contact_id": k.ContactID, "case_id": k.ID})
			}
			return &struct{ Body cases.Case }{Body: *k}, nil
		})

	huma.Register(api, huma.Operation{OperationID: "update-case", Method: http.MethodPatch, Path: "/cases/{id}",
		Summary: "Update a case", Tags: []string{"cases"}, Security: sec()},
		func(ctx context.Context, in *struct {
			ID   string `path:"id" format:"uuid"`
			Body caseBody
		}) (*struct{ Body cases.Case }, error) {
			if _, err := requirePermission(ctx, "cases.write"); err != nil {
				return nil, err
			}
			k, err := d.Cases.Update(ctx, in.ID, in.Body.toInput())
			if err != nil {
				return nil, caseErr(err)
			}
			if d.Bus != nil && (k.Status == "resolved" || k.Status == "closed") {
				d.Bus.Publish(ctx, "case.resolved", map[string]any{"contact_id": k.ContactID, "case_id": k.ID})
			}
			return &struct{ Body cases.Case }{Body: *k}, nil
		})
}
