package httpapi

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"time"

	"github.com/danielgtaylor/huma/v2"

	"gitlab.com/gmtech1/opencrm/internal/domain/contact"
)

// ContactHistoryEntry is one audit_log row scoped to a contact.
type ContactHistoryEntry struct {
	Action  string          `json:"action"`
	Actor   string          `json:"actor"`
	Changes json.RawMessage `json:"changes,omitempty"`
	At      time.Time       `json:"at"`
}

// EmailSendView is one email sent to a contact, for the activity timeline.
type EmailSendView struct {
	ID        string     `json:"id"`
	Subject   string     `json:"subject"`
	Status    string     `json:"status"`
	CreatedAt time.Time  `json:"created_at"`
	OpenedAt  *time.Time `json:"opened_at,omitempty"`
	ClickedAt *time.Time `json:"clicked_at,omitempty"`
	Bounced   bool       `json:"bounced"`
	Unsubbed  bool       `json:"unsubbed"`
}

// SmsSendView is one sent SMS in a contact's history.
type SmsSendView struct {
	ID        string    `json:"id"`
	Body      string    `json:"body"`
	Status    string    `json:"status"`
	CreatedAt time.Time `json:"created_at"`
}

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
		_ = Audit(ctx, d.DB, "update", "contacts", c.ID, jsonDiff(existing, c))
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

	huma.Register(api, huma.Operation{
		OperationID: "contact-history", Method: http.MethodGet, Path: "/contacts/{id}/history",
		Summary: "A contact's change history (audit trail)", Tags: []string{"contacts"},
		Security: []map[string][]string{{"bearer": {}}},
	}, func(ctx context.Context, in *ContactIDPath) (*struct{ Body []ContactHistoryEntry }, error) {
		if _, err := requirePermission(ctx, "contacts.read"); err != nil {
			return nil, err
		}
		rows, err := d.DB.Query(ctx,
			`SELECT a.action, COALESCE(u.display_name, u.email, a.actor_kind, 'system'), a.changes, a.at
			 FROM audit_log a LEFT JOIN users u ON u.id = a.actor_id
			 WHERE a.entity_type = 'contacts' AND a.entity_id = $1
			 ORDER BY a.at DESC LIMIT 100`, in.ID)
		if err != nil {
			return nil, err
		}
		defer rows.Close()
		out := []ContactHistoryEntry{}
		for rows.Next() {
			var e ContactHistoryEntry
			var changes []byte
			if err := rows.Scan(&e.Action, &e.Actor, &changes, &e.At); err != nil {
				return nil, err
			}
			e.Changes = json.RawMessage(changes)
			out = append(out, e)
		}
		return &struct{ Body []ContactHistoryEntry }{Body: out}, rows.Err()
	})

	huma.Register(api, huma.Operation{
		OperationID: "contact-emails", Method: http.MethodGet, Path: "/contacts/{id}/emails",
		Summary: "A contact's sent emails", Tags: []string{"contacts"},
		Security: []map[string][]string{{"bearer": {}}},
	}, func(ctx context.Context, in *ContactIDPath) (*struct{ Body []EmailSendView }, error) {
		if _, err := requirePermission(ctx, "contacts.read"); err != nil {
			return nil, err
		}
		rows, err := d.DB.Query(ctx,
			`SELECT es.id::text, COALESCE(es.subject, ''), es.status, es.created_at, es.opened_at, es.clicked_at,
			        EXISTS(SELECT 1 FROM email_events ev WHERE ev.email_send_id=es.id AND ev.type='bounce'),
			        EXISTS(SELECT 1 FROM email_events ev WHERE ev.email_send_id=es.id AND ev.type='unsub')
			 FROM email_sends es WHERE es.contact_id = $1 ORDER BY es.created_at DESC LIMIT 100`, in.ID)
		if err != nil {
			return nil, err
		}
		defer rows.Close()
		out := []EmailSendView{}
		for rows.Next() {
			var e EmailSendView
			if err := rows.Scan(&e.ID, &e.Subject, &e.Status, &e.CreatedAt, &e.OpenedAt, &e.ClickedAt, &e.Bounced, &e.Unsubbed); err != nil {
				return nil, err
			}
			out = append(out, e)
		}
		return &struct{ Body []EmailSendView }{Body: out}, rows.Err()
	})

	huma.Register(api, huma.Operation{
		OperationID: "contact-sms", Method: http.MethodGet, Path: "/contacts/{id}/sms",
		Summary: "A contact's sent SMS messages", Tags: []string{"contacts"},
		Security: []map[string][]string{{"bearer": {}}},
	}, func(ctx context.Context, in *ContactIDPath) (*struct{ Body []SmsSendView }, error) {
		if _, err := requirePermission(ctx, "contacts.read"); err != nil {
			return nil, err
		}
		rows, err := d.DB.Query(ctx,
			`SELECT id::text, body, status, created_at FROM sms_sends WHERE contact_id=$1 ORDER BY created_at DESC LIMIT 100`, in.ID)
		if err != nil {
			return nil, err
		}
		defer rows.Close()
		out := []SmsSendView{}
		for rows.Next() {
			var s SmsSendView
			if err := rows.Scan(&s.ID, &s.Body, &s.Status, &s.CreatedAt); err != nil {
				return nil, err
			}
			out = append(out, s)
		}
		return &struct{ Body []SmsSendView }{Body: out}, rows.Err()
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
