package httpapi

import (
	"context"
	"errors"
	"net/http"

	"github.com/danielgtaylor/huma/v2"

	"gitlab.com/gmtech1/opencrm/internal/domain/contact"
	"gitlab.com/gmtech1/opencrm/internal/domain/lists"
)

func registerLists(api huma.API, d Deps) {
	huma.Register(api, huma.Operation{
		OperationID: "create-list", Method: http.MethodPost, Path: "/lists",
		Summary: "Create a list or smart segment", Tags: []string{"lists"}, Security: sec(),
	}, func(ctx context.Context, in *struct {
		Body struct {
			Name        string         `json:"name"`
			Description *string        `json:"description,omitempty"`
			Kind        string         `json:"kind,omitempty" enum:"static,smart"`
			Filter      map[string]any `json:"filter,omitempty"`
			ChapterID   *string        `json:"chapter_id,omitempty"`
		}
	}) (*struct{ Body lists.List }, error) {
		if _, err := requirePermission(ctx, "contacts.write"); err != nil {
			return nil, err
		}
		l, err := d.Lists.Create(ctx, in.Body.Name, in.Body.Description, in.Body.Kind, in.Body.Filter, in.Body.ChapterID)
		if err != nil {
			return nil, err
		}
		return &struct{ Body lists.List }{Body: *l}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "update-list", Method: http.MethodPatch, Path: "/lists/{id}",
		Summary: "Update a list or smart segment", Tags: []string{"lists"}, Security: sec(),
	}, func(ctx context.Context, in *struct {
		ID   string `path:"id" format:"uuid"`
		Body struct {
			Name        string         `json:"name"`
			Description *string        `json:"description,omitempty"`
			Filter      map[string]any `json:"filter,omitempty"`
			ChapterID   *string        `json:"chapter_id,omitempty"`
		}
	}) (*struct{ Body lists.List }, error) {
		if _, err := requirePermission(ctx, "contacts.write"); err != nil {
			return nil, err
		}
		l, err := d.Lists.Update(ctx, in.ID, in.Body.Name, in.Body.Description, in.Body.Filter, in.Body.ChapterID)
		if err != nil {
			if errors.Is(err, lists.ErrNotFound) {
				return nil, huma.Error404NotFound("not found")
			}
			return nil, huma.Error422UnprocessableEntity(err.Error())
		}
		_ = Audit(ctx, d.DB, "update", "lists", l.ID, nil)
		return &struct{ Body lists.List }{Body: *l}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "list-lists", Method: http.MethodGet, Path: "/lists",
		Summary: "List all lists/segments (with counts)", Tags: []string{"lists"}, Security: sec(),
	}, func(ctx context.Context, _ *struct{}) (*struct{ Body []lists.List }, error) {
		if _, err := requirePermission(ctx, "contacts.read"); err != nil {
			return nil, err
		}
		all, err := d.Lists.All(ctx)
		if err != nil {
			return nil, err
		}
		return &struct{ Body []lists.List }{Body: all}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "list-members", Method: http.MethodGet, Path: "/lists/{id}/members",
		Summary: "List members (evaluated for smart segments)", Tags: []string{"lists"}, Security: sec(),
	}, func(ctx context.Context, in *struct {
		ID     string `path:"id" format:"uuid"`
		Limit  int    `query:"limit" default:"100"`
		Offset int    `query:"offset" default:"0"`
	}) (*struct{ Body []lists.Member }, error) {
		if _, err := requirePermission(ctx, "contacts.read"); err != nil {
			return nil, err
		}
		m, err := d.Lists.Members(ctx, in.ID, in.Limit, in.Offset)
		if err != nil {
			return nil, listsErr(err)
		}
		return &struct{ Body []lists.Member }{Body: m}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "add-list-member", Method: http.MethodPost, Path: "/lists/{id}/members",
		Summary: "Add a contact to a static list", Tags: []string{"lists"},
		DefaultStatus: http.StatusNoContent, Security: sec(),
	}, func(ctx context.Context, in *struct {
		ID   string `path:"id" format:"uuid"`
		Body struct {
			ContactID string `json:"contact_id" format:"uuid"`
		}
	}) (*struct{}, error) {
		if _, err := requirePermission(ctx, "contacts.write"); err != nil {
			return nil, err
		}
		return nil, d.Lists.AddMember(ctx, in.ID, in.Body.ContactID)
	})

	huma.Register(api, huma.Operation{
		OperationID: "remove-list-member", Method: http.MethodDelete, Path: "/lists/{id}/members/{contactId}",
		Summary: "Remove a contact from a static list", Tags: []string{"lists"},
		DefaultStatus: http.StatusNoContent, Security: sec(),
	}, func(ctx context.Context, in *struct {
		ID        string `path:"id" format:"uuid"`
		ContactID string `path:"contactId" format:"uuid"`
	}) (*struct{}, error) {
		if _, err := requirePermission(ctx, "contacts.write"); err != nil {
			return nil, err
		}
		return nil, d.Lists.RemoveMember(ctx, in.ID, in.ContactID)
	})

	huma.Register(api, huma.Operation{
		OperationID: "segment-preview", Method: http.MethodPost, Path: "/segments/preview-count",
		Summary: "Count contacts matching a smart filter", Tags: []string{"lists"}, Security: sec(),
	}, func(ctx context.Context, in *struct {
		Body struct {
			Filter map[string]any `json:"filter"`
		}
	}) (*struct {
		Body struct {
			Count int64 `json:"count"`
		}
	}, error) {
		if _, err := requirePermission(ctx, "contacts.read"); err != nil {
			return nil, err
		}
		n, err := d.Lists.PreviewCount(ctx, in.Body.Filter)
		if err != nil {
			return nil, err
		}
		out := &struct {
			Body struct {
				Count int64 `json:"count"`
			}
		}{}
		out.Body.Count = n
		return out, nil
	})
}

func registerDedupe(api huma.API, d Deps) {
	huma.Register(api, huma.Operation{
		OperationID: "find-duplicates", Method: http.MethodGet, Path: "/contacts/duplicates",
		Summary: "Find duplicate contacts (by email/name)", Tags: []string{"contacts"}, Security: sec(),
	}, func(ctx context.Context, in *struct {
		Limit int `query:"limit" default:"100"`
	}) (*struct{ Body []contact.DupGroup }, error) {
		if _, err := requirePermission(ctx, "contacts.read"); err != nil {
			return nil, err
		}
		g, err := d.Contacts.FindDuplicates(ctx, in.Limit)
		if err != nil {
			return nil, err
		}
		return &struct{ Body []contact.DupGroup }{Body: g}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "merge-contact", Method: http.MethodPost, Path: "/contacts/{id}/merge",
		Summary: "Merge a duplicate into this contact", Tags: []string{"contacts"}, Security: sec(),
	}, func(ctx context.Context, in *struct {
		ContactIDPath
		Body struct {
			DuplicateID string `json:"duplicate_id" format:"uuid"`
		}
	}) (*ContactOutput, error) {
		if _, err := requirePermission(ctx, "contacts.write"); err != nil {
			return nil, err
		}
		if err := d.Contacts.Merge(ctx, in.ID, in.Body.DuplicateID); err != nil {
			return nil, contactErr(err)
		}
		_ = Audit(ctx, d.DB, "merge", "contacts", in.ID, map[string]string{"merged": in.Body.DuplicateID})
		c, err := d.Contacts.Get(ctx, in.ID)
		if err != nil {
			return nil, contactErr(err)
		}
		return &ContactOutput{Body: *c}, nil
	})
}

func listsErr(err error) error {
	if errors.Is(err, lists.ErrNotFound) {
		return huma.Error404NotFound("list not found")
	}
	return err
}
