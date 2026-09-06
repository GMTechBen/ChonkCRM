package httpapi

import (
	"context"
	"errors"
	"net/http"
	"time"

	"github.com/danielgtaylor/huma/v2"

	"gitlab.com/gmtech1/opencrm/internal/domain/crmcore"
)

func sec() []map[string][]string { return []map[string][]string{{"bearer": {}}} }

// crmcoreCatalogErr maps catalog rename errors: not-found → 404, else → 422.
func crmcoreCatalogErr(err error) error {
	if errors.Is(err, crmcore.ErrNotFound) {
		return huma.Error404NotFound("not found")
	}
	return huma.Error422UnprocessableEntity(err.Error())
}

func registerEngagement(api huma.API, d Deps) {
	// ---- Tags ----
	huma.Register(api, huma.Operation{
		OperationID: "create-tag", Method: http.MethodPost, Path: "/tags",
		Summary: "Create a tag", Tags: []string{"tags"}, Security: sec(),
	}, func(ctx context.Context, in *struct {
		Body struct {
			Name     string  `json:"name"`
			Label    string  `json:"label"`
			ParentID *string `json:"parent_id,omitempty"`
			Color    *string `json:"color,omitempty"`
			UsedFor  string  `json:"used_for,omitempty"`
		}
	}) (*struct{ Body crmcore.Tag }, error) {
		if _, err := requirePermission(ctx, "contacts.write"); err != nil {
			return nil, err
		}
		t, err := d.Core.CreateTag(ctx, in.Body.Name, in.Body.Label, in.Body.ParentID, in.Body.Color, in.Body.UsedFor)
		if err != nil {
			return nil, err
		}
		return &struct{ Body crmcore.Tag }{Body: *t}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "update-tag", Method: http.MethodPatch, Path: "/tags/{id}",
		Summary: "Rename/recolor a tag", Tags: []string{"tags"}, Security: sec(),
	}, func(ctx context.Context, in *struct {
		ID   string `path:"id" format:"uuid"`
		Body struct {
			Label   string  `json:"label"`
			Color   *string `json:"color,omitempty"`
			UsedFor string  `json:"used_for,omitempty"`
		}
	}) (*struct{ Body crmcore.Tag }, error) {
		if _, err := requirePermission(ctx, "contacts.write"); err != nil {
			return nil, err
		}
		t, err := d.Core.UpdateTag(ctx, in.ID, in.Body.Label, in.Body.Color, in.Body.UsedFor)
		if err != nil {
			return nil, crmcoreCatalogErr(err)
		}
		_ = Audit(ctx, d.DB, "update", "tags", t.ID, nil)
		return &struct{ Body crmcore.Tag }{Body: *t}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "list-tags", Method: http.MethodGet, Path: "/tags",
		Summary: "List tags", Tags: []string{"tags"}, Security: sec(),
	}, func(ctx context.Context, _ *struct{}) (*struct{ Body []crmcore.Tag }, error) {
		if _, err := requirePermission(ctx, "contacts.read"); err != nil {
			return nil, err
		}
		t, err := d.Core.ListTags(ctx)
		if err != nil {
			return nil, err
		}
		return &struct{ Body []crmcore.Tag }{Body: t}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "attach-tag", Method: http.MethodPost, Path: "/contacts/{id}/tags",
		Summary: "Attach a tag to a contact", Tags: []string{"tags"},
		DefaultStatus: http.StatusNoContent, Security: sec(),
	}, func(ctx context.Context, in *struct {
		ContactIDPath
		Body struct {
			TagID string `json:"tag_id" format:"uuid"`
		}
	}) (*struct{}, error) {
		if _, err := requirePermission(ctx, "contacts.write"); err != nil {
			return nil, err
		}
		if err := d.Core.AttachTag(ctx, in.Body.TagID, "contact", in.ID); err != nil {
			return nil, err
		}
		return nil, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "detach-tag", Method: http.MethodDelete, Path: "/contacts/{id}/tags/{tagId}",
		Summary: "Detach a tag", Tags: []string{"tags"},
		DefaultStatus: http.StatusNoContent, Security: sec(),
	}, func(ctx context.Context, in *struct {
		ContactIDPath
		TagID string `path:"tagId" format:"uuid"`
	}) (*struct{}, error) {
		if _, err := requirePermission(ctx, "contacts.write"); err != nil {
			return nil, err
		}
		if err := d.Core.DetachTag(ctx, in.TagID, "contact", in.ID); err != nil {
			return nil, err
		}
		return nil, nil
	})

	// ---- Notes ----
	huma.Register(api, huma.Operation{
		OperationID: "create-note", Method: http.MethodPost, Path: "/contacts/{id}/notes",
		Summary: "Add a note to a contact", Tags: []string{"notes"}, Security: sec(),
	}, func(ctx context.Context, in *struct {
		ContactIDPath
		Body struct {
			Subject *string `json:"subject,omitempty"`
			Body    string  `json:"body"`
		}
	}) (*struct{ Body crmcore.Note }, error) {
		p, err := requirePermission(ctx, "contacts.write")
		if err != nil {
			return nil, err
		}
		n, err := d.Core.CreateNote(ctx, "contact", in.ID, in.Body.Subject, in.Body.Body, &p.SubjectID)
		if err != nil {
			return nil, err
		}
		return &struct{ Body crmcore.Note }{Body: *n}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "list-notes", Method: http.MethodGet, Path: "/contacts/{id}/notes",
		Summary: "List a contact's notes", Tags: []string{"notes"}, Security: sec(),
	}, func(ctx context.Context, in *ContactIDPath) (*struct{ Body []crmcore.Note }, error) {
		if _, err := requirePermission(ctx, "contacts.read"); err != nil {
			return nil, err
		}
		n, err := d.Core.ListNotes(ctx, "contact", in.ID)
		if err != nil {
			return nil, err
		}
		return &struct{ Body []crmcore.Note }{Body: n}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "delete-note", Method: http.MethodDelete, Path: "/notes/{id}",
		Summary: "Delete a note", Tags: []string{"notes"},
		DefaultStatus: http.StatusNoContent, Security: sec(),
	}, func(ctx context.Context, in *ContactIDPath) (*struct{}, error) {
		if _, err := requirePermission(ctx, "contacts.write"); err != nil {
			return nil, err
		}
		if err := d.Core.DeleteNote(ctx, in.ID); err != nil {
			return nil, coreErr(err)
		}
		return nil, nil
	})

	// ---- Activities ----
	huma.Register(api, huma.Operation{
		OperationID: "create-activity", Method: http.MethodPost, Path: "/contacts/{id}/activities",
		Summary: "Log an activity", Tags: []string{"activities"}, Security: sec(),
	}, func(ctx context.Context, in *struct {
		ContactIDPath
		Body struct {
			Type       string     `json:"type"`
			Subject    *string    `json:"subject,omitempty"`
			Body       *string    `json:"body,omitempty"`
			Direction  *string    `json:"direction,omitempty"`
			Medium     *string    `json:"medium,omitempty"`
			OccurredAt *time.Time `json:"occurred_at,omitempty"`
		}
	}) (*struct{ Body crmcore.Activity }, error) {
		p, err := requirePermission(ctx, "contacts.write")
		if err != nil {
			return nil, err
		}
		act := crmcore.Activity{
			ContactID: in.ID, Type: in.Body.Type, Subject: in.Body.Subject, Body: in.Body.Body,
			Direction: in.Body.Direction, Medium: in.Body.Medium, CreatedBy: &p.SubjectID,
		}
		if in.Body.OccurredAt != nil {
			act.OccurredAt = *in.Body.OccurredAt
		}
		a, err := d.Core.CreateActivity(ctx, act)
		if err != nil {
			return nil, err
		}
		return &struct{ Body crmcore.Activity }{Body: *a}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "list-activities", Method: http.MethodGet, Path: "/contacts/{id}/activities",
		Summary: "Contact activity timeline", Tags: []string{"activities"}, Security: sec(),
	}, func(ctx context.Context, in *ContactIDPath) (*struct{ Body []crmcore.Activity }, error) {
		if _, err := requirePermission(ctx, "contacts.read"); err != nil {
			return nil, err
		}
		a, err := d.Core.ListActivities(ctx, in.ID)
		if err != nil {
			return nil, err
		}
		return &struct{ Body []crmcore.Activity }{Body: a}, nil
	})

	// ---- Relationships ----
	huma.Register(api, huma.Operation{
		OperationID: "create-rel-type", Method: http.MethodPost, Path: "/relationship-types",
		Summary: "Create a relationship type", Tags: []string{"relationships"}, Security: sec(),
	}, func(ctx context.Context, in *struct {
		Body struct {
			NameAB string `json:"name_a_b"`
			NameBA string `json:"name_b_a"`
		}
	}) (*struct{ Body crmcore.RelationshipType }, error) {
		if _, err := requirePermission(ctx, "contacts.write"); err != nil {
			return nil, err
		}
		rt, err := d.Core.CreateRelationshipType(ctx, in.Body.NameAB, in.Body.NameBA)
		if err != nil {
			return nil, err
		}
		return &struct{ Body crmcore.RelationshipType }{Body: *rt}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "update-rel-type", Method: http.MethodPatch, Path: "/relationship-types/{id}",
		Summary: "Rename a relationship type", Tags: []string{"relationships"}, Security: sec(),
	}, func(ctx context.Context, in *struct {
		ID   string `path:"id" format:"uuid"`
		Body struct {
			NameAB   string `json:"name_a_b"`
			NameBA   string `json:"name_b_a"`
			IsActive *bool  `json:"is_active,omitempty"`
		}
	}) (*struct{ Body crmcore.RelationshipType }, error) {
		if _, err := requirePermission(ctx, "contacts.write"); err != nil {
			return nil, err
		}
		active := in.Body.IsActive == nil || *in.Body.IsActive
		rt, err := d.Core.UpdateRelationshipType(ctx, in.ID, in.Body.NameAB, in.Body.NameBA, active)
		if err != nil {
			return nil, crmcoreCatalogErr(err)
		}
		_ = Audit(ctx, d.DB, "update", "relationship_types", rt.ID, nil)
		return &struct{ Body crmcore.RelationshipType }{Body: *rt}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "list-rel-types", Method: http.MethodGet, Path: "/relationship-types",
		Summary: "List relationship types", Tags: []string{"relationships"}, Security: sec(),
	}, func(ctx context.Context, _ *struct{}) (*struct{ Body []crmcore.RelationshipType }, error) {
		if _, err := requirePermission(ctx, "contacts.read"); err != nil {
			return nil, err
		}
		rt, err := d.Core.ListRelationshipTypes(ctx)
		if err != nil {
			return nil, err
		}
		return &struct{ Body []crmcore.RelationshipType }{Body: rt}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "create-relationship", Method: http.MethodPost, Path: "/contacts/{id}/relationships",
		Summary: "Relate this contact to another", Tags: []string{"relationships"}, Security: sec(),
	}, func(ctx context.Context, in *struct {
		ContactIDPath
		Body struct {
			OtherContactID string  `json:"other_contact_id" format:"uuid"`
			TypeID         string  `json:"type_id" format:"uuid"`
			Description    *string `json:"description,omitempty"`
		}
	}) (*struct {
		Body struct {
			ID string `json:"id"`
		}
	}, error) {
		if _, err := requirePermission(ctx, "contacts.write"); err != nil {
			return nil, err
		}
		id, err := d.Core.CreateRelationship(ctx, in.ID, in.Body.OtherContactID, in.Body.TypeID, in.Body.Description)
		if err != nil {
			return nil, err
		}
		out := &struct {
			Body struct {
				ID string `json:"id"`
			}
		}{}
		out.Body.ID = id
		return out, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "list-relationships", Method: http.MethodGet, Path: "/contacts/{id}/relationships",
		Summary: "List a contact's relationships", Tags: []string{"relationships"}, Security: sec(),
	}, func(ctx context.Context, in *ContactIDPath) (*struct{ Body []crmcore.RelationshipView }, error) {
		if _, err := requirePermission(ctx, "contacts.read"); err != nil {
			return nil, err
		}
		v, err := d.Core.ListRelationships(ctx, in.ID)
		if err != nil {
			return nil, err
		}
		return &struct{ Body []crmcore.RelationshipView }{Body: v}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "delete-relationship", Method: http.MethodDelete, Path: "/relationships/{id}",
		Summary: "Delete a relationship", Tags: []string{"relationships"},
		DefaultStatus: http.StatusNoContent, Security: sec(),
	}, func(ctx context.Context, in *ContactIDPath) (*struct{}, error) {
		if _, err := requirePermission(ctx, "contacts.write"); err != nil {
			return nil, err
		}
		if err := d.Core.DeleteRelationship(ctx, in.ID); err != nil {
			return nil, coreErr(err)
		}
		return nil, nil
	})
}

func coreErr(err error) error {
	if errors.Is(err, crmcore.ErrNotFound) {
		return huma.Error404NotFound("not found")
	}
	return err
}
