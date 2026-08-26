package httpapi

import (
	"context"
	"errors"
	"net/http"

	"github.com/danielgtaylor/huma/v2"

	"gitlab.com/gmtech1/opencrm/internal/domain/tiers"
)

func tierErr(err error) error {
	if errors.Is(err, tiers.ErrNotFound) {
		return huma.Error404NotFound("not found")
	}
	return err
}

func registerTiers(api huma.API, d Deps) {
	huma.Register(api, huma.Operation{OperationID: "list-tier-ladders", Method: http.MethodGet, Path: "/tier-ladders",
		Summary: "List donor tier ladders", Tags: []string{"tiers"}, Security: sec()},
		func(ctx context.Context, _ *struct{}) (*struct{ Body []tiers.Ladder }, error) {
			if _, err := requirePermission(ctx, "tiers.read"); err != nil {
				return nil, err
			}
			l, err := d.Tiers.List(ctx)
			if err != nil {
				return nil, err
			}
			return &struct{ Body []tiers.Ladder }{Body: l}, nil
		})

	huma.Register(api, huma.Operation{OperationID: "get-tier-ladder", Method: http.MethodGet, Path: "/tier-ladders/{id}",
		Summary: "Get a tier ladder with levels", Tags: []string{"tiers"}, Security: sec()},
		func(ctx context.Context, in *struct {
			ID string `path:"id" format:"uuid"`
		}) (*struct{ Body tiers.Ladder }, error) {
			if _, err := requirePermission(ctx, "tiers.read"); err != nil {
				return nil, err
			}
			l, err := d.Tiers.Get(ctx, in.ID)
			if err != nil {
				return nil, tierErr(err)
			}
			return &struct{ Body tiers.Ladder }{Body: *l}, nil
		})

	huma.Register(api, huma.Operation{OperationID: "create-tier-ladder", Method: http.MethodPost, Path: "/tier-ladders",
		Summary: "Create a tier ladder", Tags: []string{"tiers"}, Security: sec()},
		func(ctx context.Context, in *struct {
			Body struct {
				Name        string `json:"name"`
				Description string `json:"description,omitempty"`
			}
		}) (*struct{ Body tiers.Ladder }, error) {
			if _, err := requirePermission(ctx, "tiers.write"); err != nil {
				return nil, err
			}
			l, err := d.Tiers.CreateLadder(ctx, in.Body.Name, in.Body.Description)
			if err != nil {
				return nil, err
			}
			return &struct{ Body tiers.Ladder }{Body: *l}, nil
		})

	huma.Register(api, huma.Operation{OperationID: "update-tier-ladder", Method: http.MethodPatch, Path: "/tier-ladders/{id}",
		Summary: "Update a tier ladder", Tags: []string{"tiers"}, Security: sec()},
		func(ctx context.Context, in *struct {
			ID   string `path:"id" format:"uuid"`
			Body struct {
				Name        string `json:"name,omitempty"`
				Description string `json:"description,omitempty"`
				IsActive    *bool  `json:"is_active,omitempty"`
			}
		}) (*struct{ Body tiers.Ladder }, error) {
			if _, err := requirePermission(ctx, "tiers.write"); err != nil {
				return nil, err
			}
			l, err := d.Tiers.UpdateLadder(ctx, in.ID, in.Body.Name, in.Body.Description, in.Body.IsActive)
			if err != nil {
				return nil, tierErr(err)
			}
			return &struct{ Body tiers.Ladder }{Body: *l}, nil
		})

	huma.Register(api, huma.Operation{OperationID: "delete-tier-ladder", Method: http.MethodDelete, Path: "/tier-ladders/{id}",
		Summary: "Delete a tier ladder", Tags: []string{"tiers"}, DefaultStatus: http.StatusNoContent, Security: sec()},
		func(ctx context.Context, in *struct {
			ID string `path:"id" format:"uuid"`
		}) (*struct{}, error) {
			if _, err := requirePermission(ctx, "tiers.write"); err != nil {
				return nil, err
			}
			if err := d.Tiers.DeleteLadder(ctx, in.ID); err != nil {
				return nil, tierErr(err)
			}
			return nil, nil
		})

	huma.Register(api, huma.Operation{OperationID: "add-tier-level", Method: http.MethodPost, Path: "/tier-ladders/{id}/levels",
		Summary: "Add a level to a ladder", Tags: []string{"tiers"}, Security: sec()},
		func(ctx context.Context, in *struct {
			ID   string `path:"id" format:"uuid"`
			Body tierLevelBody
		}) (*struct{ Body tiers.Level }, error) {
			if _, err := requirePermission(ctx, "tiers.write"); err != nil {
				return nil, err
			}
			lv, err := d.Tiers.AddLevel(ctx, in.ID, in.Body.toInput())
			if err != nil {
				return nil, err
			}
			return &struct{ Body tiers.Level }{Body: *lv}, nil
		})

	huma.Register(api, huma.Operation{OperationID: "update-tier-level", Method: http.MethodPatch, Path: "/tier-levels/{id}",
		Summary: "Update a tier level", Tags: []string{"tiers"}, Security: sec()},
		func(ctx context.Context, in *struct {
			ID   string `path:"id" format:"uuid"`
			Body tierLevelBody
		}) (*struct{ Body tiers.Level }, error) {
			if _, err := requirePermission(ctx, "tiers.write"); err != nil {
				return nil, err
			}
			lv, err := d.Tiers.UpdateLevel(ctx, in.ID, in.Body.toInput())
			if err != nil {
				return nil, tierErr(err)
			}
			return &struct{ Body tiers.Level }{Body: *lv}, nil
		})

	huma.Register(api, huma.Operation{OperationID: "reorder-tier-levels", Method: http.MethodPost, Path: "/tier-ladders/{id}/reorder",
		Summary: "Reorder a ladder's levels", Tags: []string{"tiers"}, DefaultStatus: http.StatusNoContent, Security: sec()},
		func(ctx context.Context, in *struct {
			ID   string `path:"id" format:"uuid"`
			Body struct {
				LevelIDs []string `json:"level_ids"`
			}
		}) (*struct{}, error) {
			if _, err := requirePermission(ctx, "tiers.write"); err != nil {
				return nil, err
			}
			if err := d.Tiers.ReorderLevels(ctx, in.ID, in.Body.LevelIDs); err != nil {
				return nil, err
			}
			return nil, nil
		})

	huma.Register(api, huma.Operation{OperationID: "delete-tier-level", Method: http.MethodDelete, Path: "/tier-levels/{id}",
		Summary: "Delete a tier level", Tags: []string{"tiers"}, DefaultStatus: http.StatusNoContent, Security: sec()},
		func(ctx context.Context, in *struct {
			ID string `path:"id" format:"uuid"`
		}) (*struct{}, error) {
			if _, err := requirePermission(ctx, "tiers.write"); err != nil {
				return nil, err
			}
			if err := d.Tiers.DeleteLevel(ctx, in.ID); err != nil {
				return nil, tierErr(err)
			}
			return nil, nil
		})

	huma.Register(api, huma.Operation{OperationID: "preview-tier-ladder", Method: http.MethodGet, Path: "/tier-ladders/{id}/preview",
		Summary: "Preview how contacts sort into levels (no changes)", Tags: []string{"tiers"}, Security: sec()},
		func(ctx context.Context, in *struct {
			ID string `path:"id" format:"uuid"`
		}) (*struct{ Body tiers.Result }, error) {
			if _, err := requirePermission(ctx, "tiers.read"); err != nil {
				return nil, err
			}
			r, err := d.Tiers.Preview(ctx, in.ID)
			if err != nil {
				return nil, tierErr(err)
			}
			return &struct{ Body tiers.Result }{Body: *r}, nil
		})

	huma.Register(api, huma.Operation{OperationID: "reconcile-tier-ladder", Method: http.MethodPost, Path: "/tier-ladders/{id}/reconcile",
		Summary: "Apply tier assignments (promote/demote memberships)", Tags: []string{"tiers"}, Security: sec()},
		func(ctx context.Context, in *struct {
			ID string `path:"id" format:"uuid"`
		}) (*struct{ Body tiers.Result }, error) {
			if _, err := requirePermission(ctx, "tiers.write"); err != nil {
				return nil, err
			}
			r, err := d.Tiers.Reconcile(ctx, in.ID)
			if err != nil {
				return nil, tierErr(err)
			}
			return &struct{ Body tiers.Result }{Body: *r}, nil
		})
}

type tierLevelBody struct {
	Position         int            `json:"position,omitempty"`
	Name             string         `json:"name"`
	Filter           map[string]any `json:"filter,omitempty"`
	MembershipTypeID string         `json:"membership_type_id,omitempty"`
	IsDefault        bool           `json:"is_default,omitempty"`
}

func (b tierLevelBody) toInput() tiers.LevelInput {
	return tiers.LevelInput{Position: b.Position, Name: b.Name, Filter: b.Filter,
		MembershipTypeID: b.MembershipTypeID, IsDefault: b.IsDefault}
}
