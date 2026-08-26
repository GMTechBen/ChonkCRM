package httpapi

import (
	"context"
	"net/http"

	"github.com/danielgtaylor/huma/v2"

	"gitlab.com/gmtech1/opencrm/internal/domain/dashboards"
)

func registerDashboard(api huma.API, d Deps) {
	huma.Register(api, huma.Operation{OperationID: "get-my-dashboard", Method: http.MethodGet, Path: "/me/dashboard",
		Summary: "Get my dashboard layout", Tags: []string{"dashboard"}, Security: sec()},
		func(ctx context.Context, _ *struct{}) (*struct {
			Body struct {
				Customized bool                `json:"customized"`
				Widgets    []dashboards.Widget `json:"widgets"`
			}
		}, error) {
			p, err := requirePrincipal(ctx)
			if err != nil {
				return nil, err
			}
			w, customized, err := d.Dashboards.Get(ctx, p.SubjectID)
			if err != nil {
				return nil, err
			}
			out := &struct {
				Body struct {
					Customized bool                `json:"customized"`
					Widgets    []dashboards.Widget `json:"widgets"`
				}
			}{}
			out.Body.Customized = customized
			out.Body.Widgets = w
			return out, nil
		})

	huma.Register(api, huma.Operation{OperationID: "save-my-dashboard", Method: http.MethodPut, Path: "/me/dashboard",
		Summary: "Save my dashboard layout", Tags: []string{"dashboard"}, DefaultStatus: http.StatusNoContent, Security: sec()},
		func(ctx context.Context, in *struct {
			Body struct {
				Widgets []dashboards.Widget `json:"widgets"`
			}
		}) (*struct{}, error) {
			p, err := requirePrincipal(ctx)
			if err != nil {
				return nil, err
			}
			return nil, d.Dashboards.Save(ctx, p.SubjectID, in.Body.Widgets)
		})

	huma.Register(api, huma.Operation{OperationID: "reset-my-dashboard", Method: http.MethodDelete, Path: "/me/dashboard",
		Summary: "Reset my dashboard to the default", Tags: []string{"dashboard"}, DefaultStatus: http.StatusNoContent, Security: sec()},
		func(ctx context.Context, _ *struct{}) (*struct{}, error) {
			p, err := requirePrincipal(ctx)
			if err != nil {
				return nil, err
			}
			return nil, d.Dashboards.Reset(ctx, p.SubjectID)
		})
}
