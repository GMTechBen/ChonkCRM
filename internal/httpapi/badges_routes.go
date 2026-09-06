package httpapi

import (
	"context"
	"net/http"

	"github.com/danielgtaylor/huma/v2"

	"gitlab.com/gmtech1/opencrm/internal/domain/community"
)

// registerBadges exposes the badge catalog (content.read|write), per-contact
// awarding (contacts.read|write), and a recompute sweep.
func registerBadges(api huma.API, d Deps) {
	huma.Register(api, huma.Operation{OperationID: "list-badges", Method: http.MethodGet, Path: "/badges",
		Summary: "List badge definitions", Tags: []string{"badges"}, Security: sec()},
		func(ctx context.Context, _ *struct{}) (*struct{ Body []community.BadgeDef }, error) {
			if _, err := requirePermission(ctx, "content.read"); err != nil {
				return nil, err
			}
			b, err := d.Community.ListBadgeDefs(ctx)
			if err != nil {
				return nil, err
			}
			return &struct{ Body []community.BadgeDef }{Body: b}, nil
		})

	huma.Register(api, huma.Operation{OperationID: "upsert-badge", Method: http.MethodPut, Path: "/badges",
		Summary: "Create or update a badge definition", Tags: []string{"badges"}, Security: sec()},
		func(ctx context.Context, in *struct{ Body community.BadgeDef }) (*struct{ Body community.BadgeDef }, error) {
			if _, err := requirePermission(ctx, "content.write"); err != nil {
				return nil, err
			}
			if in.Body.Slug == "" || in.Body.Name == "" {
				return nil, huma.Error422UnprocessableEntity("slug and name are required")
			}
			b, err := d.Community.UpsertBadgeDef(ctx, in.Body)
			if err != nil {
				return nil, err
			}
			return &struct{ Body community.BadgeDef }{Body: b}, nil
		})

	huma.Register(api, huma.Operation{OperationID: "delete-badge", Method: http.MethodDelete, Path: "/badges/{id}",
		Summary: "Delete a badge definition", Tags: []string{"badges"}, Security: sec()},
		func(ctx context.Context, in *struct {
			ID string `path:"id" format:"uuid"`
		}) (*struct{}, error) {
			if _, err := requirePermission(ctx, "content.write"); err != nil {
				return nil, err
			}
			if err := d.Community.DeleteBadgeDef(ctx, in.ID); err != nil {
				return nil, err
			}
			return &struct{}{}, nil
		})

	huma.Register(api, huma.Operation{OperationID: "recompute-badges", Method: http.MethodPost, Path: "/badges/recompute",
		Summary: "Re-evaluate criteria badges for all active contacts", Tags: []string{"badges"}, Security: sec()},
		func(ctx context.Context, _ *struct{}) (*struct{ Body struct{ Awarded int `json:"awarded"` } }, error) {
			if _, err := requirePermission(ctx, "content.write"); err != nil {
				return nil, err
			}
			n, err := d.Community.RecomputeAll(ctx)
			if err != nil {
				return nil, err
			}
			out := &struct{ Body struct{ Awarded int `json:"awarded"` } }{}
			out.Body.Awarded = n
			return out, nil
		})

	huma.Register(api, huma.Operation{OperationID: "contact-badges", Method: http.MethodGet, Path: "/contacts/{id}/badges",
		Summary: "A contact's earned badges", Tags: []string{"badges"}, Security: sec()},
		func(ctx context.Context, in *ContactIDPath) (*struct{ Body []community.EarnedBadge }, error) {
			if _, err := requirePermission(ctx, "contacts.read"); err != nil {
				return nil, err
			}
			b, err := d.Community.EarnedBadges(ctx, in.ID)
			if err != nil {
				return nil, err
			}
			return &struct{ Body []community.EarnedBadge }{Body: b}, nil
		})

	huma.Register(api, huma.Operation{OperationID: "award-badge", Method: http.MethodPost, Path: "/contacts/{id}/badges",
		Summary: "Award a badge to a contact", Tags: []string{"badges"}, Security: sec()},
		func(ctx context.Context, in *struct {
			ContactIDPath
			Body struct {
				BadgeID string `json:"badge_id" format:"uuid"`
			}
		}) (*struct{ Body []community.EarnedBadge }, error) {
			p, err := requirePermission(ctx, "contacts.write")
			if err != nil {
				return nil, err
			}
			if in.Body.BadgeID == "" {
				return nil, huma.Error422UnprocessableEntity("badge_id is required")
			}
			if err := d.Community.AwardManual(ctx, in.ID, in.Body.BadgeID, p.SubjectID); err != nil {
				return nil, err
			}
			b, err := d.Community.EarnedBadges(ctx, in.ID)
			if err != nil {
				return nil, err
			}
			return &struct{ Body []community.EarnedBadge }{Body: b}, nil
		})

	huma.Register(api, huma.Operation{OperationID: "revoke-badge", Method: http.MethodDelete, Path: "/contacts/{id}/badges/{badge_id}",
		Summary: "Remove a badge from a contact", Tags: []string{"badges"}, Security: sec()},
		func(ctx context.Context, in *struct {
			ID      string `path:"id" format:"uuid"`
			BadgeID string `path:"badge_id" format:"uuid"`
		}) (*struct{}, error) {
			if _, err := requirePermission(ctx, "contacts.write"); err != nil {
				return nil, err
			}
			if err := d.Community.RevokeBadge(ctx, in.ID, in.BadgeID); err != nil {
				return nil, err
			}
			return &struct{}{}, nil
		})
}
