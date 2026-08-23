package httpapi

import (
	"context"
	"errors"
	"net/http"

	"github.com/danielgtaylor/huma/v2"

	"gitlab.com/gmtech1/opencrm/internal/domain/contact"
)

// ContactInput is the create/update request body.
type ContactInput struct {
	Body contact.Input
}

// ContactOutput wraps a single contact.
type ContactOutput struct {
	Body contact.Contact
}

// ContactIDPath carries the contact id path param.
type ContactIDPath struct {
	ID string `path:"id" format:"uuid"`
}

func registerContacts(api huma.API, d Deps) {
	huma.Register(api, huma.Operation{
		OperationID: "create-contact", Method: http.MethodPost, Path: "/contacts",
		Summary: "Create a contact", Tags: []string{"contacts"},
		Security: []map[string][]string{{"bearer": {}}},
	}, func(ctx context.Context, in *ContactInput) (*ContactOutput, error) {
		p, err := requirePermission(ctx, "contacts.write")
		if err != nil {
			return nil, err
		}
		if in.Body.PrimaryChapterID != nil && !chapterAllowed(p, *in.Body.PrimaryChapterID) {
			return nil, huma.Error403Forbidden("chapter not in your scope")
		}
		c, err := d.Contacts.Create(ctx, in.Body)
		if err != nil {
			return nil, contactErr(err)
		}
		_ = Audit(ctx, d.DB, "create", "contacts", c.ID, nil)
		if d.Bus != nil {
			d.Bus.Publish(ctx, "contact.created", map[string]any{"contact_id": c.ID, "display_name": c.DisplayName})
		}
		return &ContactOutput{Body: *c}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "get-contact", Method: http.MethodGet, Path: "/contacts/{id}",
		Summary: "Get a contact", Tags: []string{"contacts"},
		Security: []map[string][]string{{"bearer": {}}},
	}, func(ctx context.Context, in *ContactIDPath) (*ContactOutput, error) {
		p, err := requirePermission(ctx, "contacts.read")
		if err != nil {
			return nil, err
		}
		c, err := d.Contacts.Get(ctx, in.ID)
		if err != nil {
			return nil, contactErr(err)
		}
		if c.PrimaryChapterID != nil && !chapterAllowed(p, *c.PrimaryChapterID) {
			return nil, huma.Error404NotFound("not found")
		}
		return &ContactOutput{Body: *c}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "update-contact", Method: http.MethodPatch, Path: "/contacts/{id}",
		Summary: "Update a contact", Tags: []string{"contacts"},
		Security: []map[string][]string{{"bearer": {}}},
	}, func(ctx context.Context, in *struct {
		ContactIDPath
		Body contact.Input
	}) (*ContactOutput, error) {
		p, err := requirePermission(ctx, "contacts.write")
		if err != nil {
			return nil, err
		}
		existing, err := d.Contacts.Get(ctx, in.ID)
		if err != nil {
			return nil, contactErr(err)
		}
		if existing.PrimaryChapterID != nil && !chapterAllowed(p, *existing.PrimaryChapterID) {
			return nil, huma.Error404NotFound("not found")
		}
		c, err := d.Contacts.Update(ctx, in.ID, in.Body)
		if err != nil {
			return nil, contactErr(err)
		}
		_ = Audit(ctx, d.DB, "update", "contacts", c.ID, nil)
		return &ContactOutput{Body: *c}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "delete-contact", Method: http.MethodDelete, Path: "/contacts/{id}",
		Summary: "Delete a contact", Tags: []string{"contacts"},
		DefaultStatus: http.StatusNoContent,
		Security:      []map[string][]string{{"bearer": {}}},
	}, func(ctx context.Context, in *ContactIDPath) (*struct{}, error) {
		if _, err := requirePermission(ctx, "contacts.write"); err != nil {
			return nil, err
		}
		if err := d.Contacts.SoftDelete(ctx, in.ID); err != nil {
			return nil, contactErr(err)
		}
		_ = Audit(ctx, d.DB, "delete", "contacts", in.ID, nil)
		return nil, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "list-contacts", Method: http.MethodGet, Path: "/contacts",
		Summary: "Search contacts", Tags: []string{"contacts"},
		Security: []map[string][]string{{"bearer": {}}},
	}, func(ctx context.Context, in *struct {
		Query     string `query:"q" doc:"Full-text query over names + email"`
		ChapterID string `query:"chapter_id" format:"uuid"`
		TagID     string `query:"tag_id" format:"uuid"`
		Limit     int    `query:"limit" default:"50"`
		Offset    int    `query:"offset" default:"0"`
	}) (*struct{ Body contact.SearchResult }, error) {
		p, err := requirePermission(ctx, "contacts.read")
		if err != nil {
			return nil, err
		}
		if in.ChapterID != "" && !chapterAllowed(p, in.ChapterID) {
			return nil, huma.Error403Forbidden("chapter not in your scope")
		}
		res, err := d.Contacts.Search(ctx, contact.SearchParams{
			Query: in.Query, ChapterID: in.ChapterID, TagID: in.TagID,
			Limit: in.Limit, Offset: in.Offset, ChapterScopes: p.ChapterScopes,
		})
		if err != nil {
			return nil, err
		}
		return &struct{ Body contact.SearchResult }{Body: *res}, nil
	})
}

func registerPrivacy(api huma.API, d Deps) {
	huma.Register(api, huma.Operation{
		OperationID: "export-contact", Method: http.MethodGet, Path: "/contacts/{id}/export",
		Summary: "Export all data held about a contact (GDPR/CCPA)", Tags: []string{"contacts"},
		Security: []map[string][]string{{"bearer": {}}},
	}, func(ctx context.Context, in *ContactIDPath) (*struct{ Body map[string]any }, error) {
		if _, err := requirePermission(ctx, "contacts.read"); err != nil {
			return nil, err
		}
		data, err := d.Contacts.Export(ctx, in.ID)
		if err != nil {
			return nil, contactErr(err)
		}
		return &struct{ Body map[string]any }{Body: data}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "erase-contact", Method: http.MethodPost, Path: "/contacts/{id}/erase",
		Summary: "Erase a contact's PII (right to be forgotten)", Tags: []string{"contacts"},
		DefaultStatus: http.StatusNoContent, Security: []map[string][]string{{"bearer": {}}},
	}, func(ctx context.Context, in *ContactIDPath) (*struct{}, error) {
		if _, err := requirePermission(ctx, "admin"); err != nil {
			return nil, err
		}
		if err := d.Contacts.Erase(ctx, in.ID); err != nil {
			return nil, contactErr(err)
		}
		_ = Audit(ctx, d.DB, "erase", "contacts", in.ID, nil)
		return nil, nil
	})
}

func contactErr(err error) error {
	var ve *contact.ValidationError
	switch {
	case errors.Is(err, contact.ErrNotFound):
		return huma.Error404NotFound("contact not found")
	case errors.As(err, &ve):
		return huma.Error422UnprocessableEntity(ve.Msg)
	default:
		return err
	}
}
