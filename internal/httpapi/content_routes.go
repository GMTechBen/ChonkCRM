package httpapi

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"

	"github.com/danielgtaylor/huma/v2"

	"gitlab.com/gmtech1/opencrm/internal/domain/content"
)

// contentBody is the admin create/update payload for a content item.
type contentBody struct {
	Slug        string          `json:"slug"`
	Section     string          `json:"section"`
	Title       string          `json:"title"`
	Summary     string          `json:"summary,omitempty"`
	Body        json.RawMessage `json:"body,omitempty"`
	HeroImageID string          `json:"hero_image_id,omitempty"`
	Status      string          `json:"status,omitempty" doc:"draft|published"`
	Audience    []string        `json:"audience,omitempty" doc:"ANY-of entitlements; empty = all community"`
	Sort        int             `json:"sort,omitempty"`
}

func (b contentBody) toInput() content.Input {
	return content.Input{Slug: b.Slug, Section: b.Section, Title: b.Title, Summary: b.Summary,
		Body: b.Body, HeroImageID: b.HeroImageID, Status: b.Status, Audience: b.Audience, Sort: b.Sort}
}

func contentErr(err error) error {
	if errors.Is(err, content.ErrNotFound) {
		return huma.Error404NotFound("not found")
	}
	return err
}

// registerContent exposes admin content management (content.read|write) and the
// constituent-facing gated read endpoints under /portal/content.
func registerContent(api huma.API, d Deps) {
	// ---------- Sections ----------
	huma.Register(api, huma.Operation{OperationID: "list-content-sections", Method: http.MethodGet, Path: "/content-sections",
		Summary: "List content sections", Tags: []string{"content"}, Security: sec()},
		func(ctx context.Context, in *struct {
			ActiveOnly bool `query:"active_only"`
		}) (*struct{ Body []content.Section }, error) {
			if _, err := requirePermission(ctx, "content.read"); err != nil {
				return nil, err
			}
			s, err := d.Content.ListSections(ctx, in.ActiveOnly)
			if err != nil {
				return nil, err
			}
			return &struct{ Body []content.Section }{Body: s}, nil
		})

	huma.Register(api, huma.Operation{OperationID: "upsert-content-section", Method: http.MethodPut, Path: "/content-sections",
		Summary: "Create or update a content section", Tags: []string{"content"}, Security: sec()},
		func(ctx context.Context, in *struct{ Body content.Section }) (*struct{ Body content.Section }, error) {
			if _, err := requirePermission(ctx, "content.write"); err != nil {
				return nil, err
			}
			if in.Body.Key == "" || in.Body.Label == "" {
				return nil, huma.Error422UnprocessableEntity("key and label are required")
			}
			s, err := d.Content.UpsertSection(ctx, in.Body)
			if err != nil {
				return nil, err
			}
			return &struct{ Body content.Section }{Body: s}, nil
		})

	huma.Register(api, huma.Operation{OperationID: "delete-content-section", Method: http.MethodDelete, Path: "/content-sections/{key}", DefaultStatus: http.StatusNoContent,
		Summary: "Delete a content section", Tags: []string{"content"}, Security: sec()},
		func(ctx context.Context, in *struct {
			Key string `path:"key"`
		}) (*struct{}, error) {
			if _, err := requirePermission(ctx, "content.write"); err != nil {
				return nil, err
			}
			if err := d.Content.DeleteSection(ctx, in.Key); err != nil {
				return nil, contentErr(err)
			}
			_ = Audit(ctx, d.DB, "delete", "content_sections", in.Key, nil)
			return nil, nil
		})

	// ---------- Items (admin) ----------
	huma.Register(api, huma.Operation{OperationID: "list-content", Method: http.MethodGet, Path: "/content",
		Summary: "List content items", Tags: []string{"content"}, Security: sec()},
		func(ctx context.Context, in *struct {
			Section string `query:"section"`
			Status  string `query:"status"`
		}) (*struct{ Body []content.ContentItem }, error) {
			if _, err := requirePermission(ctx, "content.read"); err != nil {
				return nil, err
			}
			items, err := d.Content.List(ctx, in.Section, in.Status)
			if err != nil {
				return nil, err
			}
			return &struct{ Body []content.ContentItem }{Body: items}, nil
		})

	huma.Register(api, huma.Operation{OperationID: "get-content", Method: http.MethodGet, Path: "/content/{id}",
		Summary: "Get a content item", Tags: []string{"content"}, Security: sec()},
		func(ctx context.Context, in *struct {
			ID string `path:"id" format:"uuid"`
		}) (*struct{ Body content.ContentItem }, error) {
			if _, err := requirePermission(ctx, "content.read"); err != nil {
				return nil, err
			}
			it, err := d.Content.Get(ctx, in.ID)
			if err != nil {
				return nil, contentErr(err)
			}
			return &struct{ Body content.ContentItem }{Body: it}, nil
		})

	huma.Register(api, huma.Operation{OperationID: "create-content", Method: http.MethodPost, Path: "/content",
		Summary: "Create a content item", Tags: []string{"content"}, Security: sec()},
		func(ctx context.Context, in *struct{ Body contentBody }) (*struct{ Body content.ContentItem }, error) {
			p, err := requirePermission(ctx, "content.write")
			if err != nil {
				return nil, err
			}
			if in.Body.Slug == "" || in.Body.Title == "" || in.Body.Section == "" {
				return nil, huma.Error422UnprocessableEntity("slug, title, and section are required")
			}
			it, err := d.Content.Create(ctx, in.Body.toInput(), p.SubjectID)
			if err != nil {
				return nil, err
			}
			return &struct{ Body content.ContentItem }{Body: it}, nil
		})

	huma.Register(api, huma.Operation{OperationID: "update-content", Method: http.MethodPut, Path: "/content/{id}",
		Summary: "Update a content item", Tags: []string{"content"}, Security: sec()},
		func(ctx context.Context, in *struct {
			ID   string `path:"id" format:"uuid"`
			Body contentBody
		}) (*struct{ Body content.ContentItem }, error) {
			if _, err := requirePermission(ctx, "content.write"); err != nil {
				return nil, err
			}
			it, err := d.Content.Update(ctx, in.ID, in.Body.toInput())
			if err != nil {
				return nil, contentErr(err)
			}
			return &struct{ Body content.ContentItem }{Body: it}, nil
		})

	huma.Register(api, huma.Operation{OperationID: "delete-content", Method: http.MethodDelete, Path: "/content/{id}",
		Summary: "Delete a content item", Tags: []string{"content"}, Security: sec()},
		func(ctx context.Context, in *struct {
			ID string `path:"id" format:"uuid"`
		}) (*struct{}, error) {
			if _, err := requirePermission(ctx, "content.write"); err != nil {
				return nil, err
			}
			if err := d.Content.Delete(ctx, in.ID); err != nil {
				return nil, contentErr(err)
			}
			return &struct{}{}, nil
		})

	// ---------- Items (constituent, gated) ----------
	huma.Register(api, huma.Operation{OperationID: "portal-content", Method: http.MethodGet, Path: "/portal/content",
		Summary: "Gated content the current constituent may view", Tags: []string{"portal"}, Security: sec()},
		func(ctx context.Context, in *struct {
			Section string `query:"section"`
		}) (*struct{ Body []content.ContentItem }, error) {
			ents, err := d.portalEntitlements(ctx)
			if err != nil {
				return nil, err
			}
			items, err := d.Content.ForConstituent(ctx, ents, in.Section)
			if err != nil {
				return nil, err
			}
			return &struct{ Body []content.ContentItem }{Body: items}, nil
		})

	huma.Register(api, huma.Operation{OperationID: "portal-content-sections", Method: http.MethodGet, Path: "/portal/content-sections",
		Summary: "Active content sections for the portal nav", Tags: []string{"portal"}, Security: sec()},
		func(ctx context.Context, _ *struct{}) (*struct{ Body []content.Section }, error) {
			if _, err := requireConstituent(ctx); err != nil {
				return nil, err
			}
			s, err := d.Content.ListSections(ctx, true)
			if err != nil {
				return nil, err
			}
			return &struct{ Body []content.Section }{Body: s}, nil
		})

	huma.Register(api, huma.Operation{OperationID: "portal-content-item", Method: http.MethodGet, Path: "/portal/content/{slug}",
		Summary: "A single gated content item by slug", Tags: []string{"portal"}, Security: sec()},
		func(ctx context.Context, in *struct {
			Slug string `path:"slug"`
		}) (*struct{ Body content.ContentItem }, error) {
			ents, err := d.portalEntitlements(ctx)
			if err != nil {
				return nil, err
			}
			it, err := d.Content.GetForConstituent(ctx, ents, in.Slug)
			if err != nil {
				return nil, contentErr(err)
			}
			return &struct{ Body content.ContentItem }{Body: it}, nil
		})
}

// portalEntitlements resolves the calling constituent's entitlement set.
func (d Deps) portalEntitlements(ctx context.Context) ([]string, error) {
	contactID, err := d.portalContact(ctx)
	if err != nil {
		return nil, err
	}
	return d.Constituent.Entitlements(ctx, contactID)
}
