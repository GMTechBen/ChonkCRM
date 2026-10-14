package httpapi

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"

	"github.com/danielgtaylor/huma/v2"

	"gitlab.com/gmtech1/chonk/internal/domain/events"
	"gitlab.com/gmtech1/chonk/internal/platform/captcha"
)

func registerEvents(api huma.API, d Deps) {
	huma.Register(api, huma.Operation{
		OperationID: "create-event", Method: http.MethodPost, Path: "/events",
		Summary: "Create an event", Tags: []string{"events"}, Security: sec(),
	}, func(ctx context.Context, in *struct{ Body events.EventInput }) (*struct{ Body events.Event }, error) {
		if _, err := requirePermission(ctx, "events.write"); err != nil {
			return nil, err
		}
		e, err := d.Events.CreateEvent(ctx, in.Body)
		if err != nil {
			return nil, eventsErr(err)
		}
		_ = Audit(ctx, d.DB, "create", "events", e.ID, nil)
		return &struct{ Body events.Event }{Body: *e}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "update-event", Method: http.MethodPatch, Path: "/events/{id}",
		Summary: "Update an event", Tags: []string{"events"}, Security: sec(),
	}, func(ctx context.Context, in *struct {
		ID   string `path:"id" format:"uuid"`
		Body events.EventInput
	}) (*struct{ Body events.Event }, error) {
		if _, err := requirePermission(ctx, "events.write"); err != nil {
			return nil, err
		}
		e, err := d.Events.UpdateEvent(ctx, in.ID, in.Body)
		if err != nil {
			return nil, eventsErr(err)
		}
		_ = Audit(ctx, d.DB, "update", "events", in.ID, nil)
		return &struct{ Body events.Event }{Body: *e}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "delete-event", Method: http.MethodDelete, Path: "/events/{id}", DefaultStatus: http.StatusNoContent,
		Summary: "Delete an event", Tags: []string{"events"}, Security: sec(),
	}, func(ctx context.Context, in *struct {
		ID string `path:"id" format:"uuid"`
	}) (*struct{}, error) {
		if _, err := requirePermission(ctx, "events.write"); err != nil {
			return nil, err
		}
		if err := d.Events.DeleteEvent(ctx, in.ID); err != nil {
			return nil, eventsErr(err)
		}
		_ = Audit(ctx, d.DB, "delete", "events", in.ID, nil)
		return nil, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "list-events", Method: http.MethodGet, Path: "/events",
		Summary: "List events", Tags: []string{"events"}, Security: sec(),
	}, func(ctx context.Context, _ *struct{}) (*struct{ Body []events.Event }, error) {
		if _, err := requirePermission(ctx, "events.read"); err != nil {
			return nil, err
		}
		e, err := d.Events.ListEvents(ctx, false)
		if err != nil {
			return nil, err
		}
		return &struct{ Body []events.Event }{Body: e}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "get-event", Method: http.MethodGet, Path: "/events/{id}",
		Summary: "Get an event", Tags: []string{"events"}, Security: sec(),
	}, func(ctx context.Context, in *struct {
		ID string `path:"id" format:"uuid"`
	}) (*struct{ Body events.Event }, error) {
		if _, err := requirePermission(ctx, "events.read"); err != nil {
			return nil, err
		}
		e, err := d.Events.GetEvent(ctx, in.ID)
		if err != nil {
			return nil, eventsErr(err)
		}
		return &struct{ Body events.Event }{Body: *e}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "add-event-price", Method: http.MethodPost, Path: "/events/{id}/prices",
		Summary: "Add a fee level", Tags: []string{"events"}, Security: sec(),
	}, func(ctx context.Context, in *struct {
		ID   string `path:"id" format:"uuid"`
		Body struct {
			Label       string `json:"label"`
			AmountCents int64  `json:"amount_cents"`
		}
	}) (*struct{ Body events.Price }, error) {
		if _, err := requirePermission(ctx, "events.write"); err != nil {
			return nil, err
		}
		p, err := d.Events.AddPrice(ctx, in.ID, in.Body.Label, in.Body.AmountCents)
		if err != nil {
			return nil, err
		}
		return &struct{ Body events.Price }{Body: *p}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "register-participant", Method: http.MethodPost, Path: "/events/{id}/register",
		Summary: "Register a contact for an event", Tags: []string{"events"}, Security: sec(),
	}, func(ctx context.Context, in *struct {
		ID   string `path:"id" format:"uuid"`
		Body events.RegisterInput
	}) (*struct{ Body events.Registration }, error) {
		p, err := requirePermission(ctx, "events.write")
		if err != nil {
			return nil, err
		}
		in.Body.EventID = in.ID
		r, err := d.Events.Register(ctx, in.Body, p.SubjectID)
		if err != nil {
			return nil, eventsErr(err)
		}
		_ = Audit(ctx, d.DB, "create", "registrations", r.ID, nil)
		if d.Bus != nil {
			d.Bus.Publish(ctx, "event.registered", map[string]any{
				"contact_id": r.ContactID, "event_id": r.EventID, "registration_id": r.ID,
			})
		}
		return &struct{ Body events.Registration }{Body: *r}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "set-registration-form", Method: http.MethodPut, Path: "/events/{id}/registration-form",
		Summary: "Set an event's custom registration fields", Tags: []string{"events"}, Security: sec(),
	}, func(ctx context.Context, in *struct {
		ID   string `path:"id" format:"uuid"`
		Body struct {
			Fields []events.FormField `json:"fields"`
		}
	}) (*struct{ Body events.Event }, error) {
		if _, err := requirePermission(ctx, "events.write"); err != nil {
			return nil, err
		}
		if err := d.Events.SetRegistrationForm(ctx, in.ID, in.Body.Fields); err != nil {
			return nil, eventsErr(err)
		}
		e, err := d.Events.GetEvent(ctx, in.ID)
		if err != nil {
			return nil, eventsErr(err)
		}
		return &struct{ Body events.Event }{Body: *e}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "add-occurrence", Method: http.MethodPost, Path: "/events/{id}/occurrences",
		Summary: "Add a session (occurrence) to an event", Tags: []string{"events"}, Security: sec(),
	}, func(ctx context.Context, in *struct {
		ID   string `path:"id" format:"uuid"`
		Body events.OccurrenceInput
	}) (*struct{ Body events.Occurrence }, error) {
		if _, err := requirePermission(ctx, "events.write"); err != nil {
			return nil, err
		}
		o, err := d.Events.AddOccurrence(ctx, in.ID, in.Body)
		if err != nil {
			return nil, eventsErr(err)
		}
		return &struct{ Body events.Occurrence }{Body: *o}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "delete-occurrence", Method: http.MethodDelete, Path: "/occurrences/{id}", DefaultStatus: http.StatusNoContent,
		Summary: "Delete a session", Tags: []string{"events"}, Security: sec(),
	}, func(ctx context.Context, in *struct {
		ID string `path:"id" format:"uuid"`
	}) (*struct{}, error) {
		if _, err := requirePermission(ctx, "events.write"); err != nil {
			return nil, err
		}
		if err := d.Events.DeleteOccurrence(ctx, in.ID); err != nil {
			return nil, eventsErr(err)
		}
		return nil, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "event-participants", Method: http.MethodGet, Path: "/events/{id}/participants",
		Summary: "List participants", Tags: []string{"events"}, Security: sec(),
	}, func(ctx context.Context, in *struct {
		ID string `path:"id" format:"uuid"`
	}) (*struct{ Body []events.Registration }, error) {
		if _, err := requirePermission(ctx, "events.read"); err != nil {
			return nil, err
		}
		r, err := d.Events.Participants(ctx, in.ID)
		if err != nil {
			return nil, err
		}
		return &struct{ Body []events.Registration }{Body: r}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "checkin-participant", Method: http.MethodPost, Path: "/registrations/{id}/checkin",
		Summary: "Check in a participant", Tags: []string{"events"}, Security: sec(),
	}, func(ctx context.Context, in *struct {
		ID string `path:"id" format:"uuid"`
	}) (*struct{ Body events.Registration }, error) {
		if _, err := requirePermission(ctx, "events.write"); err != nil {
			return nil, err
		}
		r, err := d.Events.CheckIn(ctx, in.ID)
		if err != nil {
			return nil, eventsErr(err)
		}
		_ = Audit(ctx, d.DB, "update", "registrations", r.ID, map[string]string{"checkin": "true"})
		if d.Bus != nil {
			d.Bus.Publish(ctx, "event.checked_in", map[string]any{"contact_id": r.ContactID, "event_id": r.EventID, "registration_id": r.ID})
		}
		return &struct{ Body events.Registration }{Body: *r}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "cancel-registration", Method: http.MethodDelete, Path: "/registrations/{id}",
		Summary: "Cancel a registration", Tags: []string{"events"},
		DefaultStatus: http.StatusNoContent, Security: sec(),
	}, func(ctx context.Context, in *struct {
		ID string `path:"id" format:"uuid"`
	}) (*struct{}, error) {
		if _, err := requirePermission(ctx, "events.write"); err != nil {
			return nil, err
		}
		if err := d.Events.Cancel(ctx, in.ID); err != nil {
			return nil, eventsErr(err)
		}
		return nil, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "contact-registrations", Method: http.MethodGet, Path: "/contacts/{id}/registrations",
		Summary: "A contact's event registrations", Tags: []string{"events"}, Security: sec(),
	}, func(ctx context.Context, in *ContactIDPath) (*struct{ Body []events.Registration }, error) {
		if _, err := requirePermission(ctx, "events.read"); err != nil {
			return nil, err
		}
		r, err := d.Events.ForContact(ctx, in.ID)
		if err != nil {
			return nil, err
		}
		return &struct{ Body []events.Registration }{Body: r}, nil
	})

	// Promo codes are managed via the commerce routes (full CRUD at /promo-codes).

	// ---- Public ----
	huma.Register(api, huma.Operation{
		OperationID: "public-event", Method: http.MethodGet, Path: "/public/events/{slug}",
		Summary: "Get a public event", Tags: []string{"public"},
	}, func(ctx context.Context, in *struct {
		Slug string `path:"slug"`
	}) (*struct{ Body events.Event }, error) {
		e, err := d.Events.GetEventBySlug(ctx, in.Slug)
		if err != nil {
			return nil, eventsErr(err)
		}
		return &struct{ Body events.Event }{Body: *e}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "public-event-register", Method: http.MethodPost, Path: "/public/events/{slug}/register",
		Summary: "Guest event registration", Tags: []string{"public"},
	}, func(ctx context.Context, in *struct {
		Slug string `path:"slug"`
		Body struct {
			Email        string             `json:"email" format:"email"`
			FirstName    string             `json:"first_name,omitempty"`
			LastName     string             `json:"last_name,omitempty"`
			PriceID      string             `json:"price_id,omitempty"`
			OccurrenceID string             `json:"occurrence_id,omitempty"`
			PromoCode    string             `json:"promo_code,omitempty"`
			Method       string             `json:"method,omitempty"`
			Token        string             `json:"token,omitempty"`
			Answers      json.RawMessage    `json:"answers,omitempty"`
			CaptchaToken string             `json:"captcha_token,omitempty"`
		}
	}) (*struct {
		Body struct {
			Status string `json:"status"`
		}
	}, error) {
		if !captcha.VerifyTurnstile(ctx, d.TurnstileSecret, in.Body.CaptchaToken, "") {
			return nil, huma.Error400BadRequest("captcha verification failed")
		}
		r, err := d.Events.PublicRegister(ctx, in.Body.Email, in.Body.FirstName, in.Body.LastName,
			in.Slug, in.Body.PriceID, in.Body.PromoCode, in.Body.Method, in.Body.Token, in.Body.OccurrenceID, in.Body.Answers)
		if err != nil {
			return nil, eventsErr(err)
		}
		out := &struct {
			Body struct {
				Status string `json:"status"`
			}
		}{}
		out.Body.Status = r.Status
		return out, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "public-events", Method: http.MethodGet, Path: "/public/events",
		Summary: "List upcoming public events", Tags: []string{"public"},
	}, func(ctx context.Context, _ *struct{}) (*struct{ Body []events.Event }, error) {
		evs, err := d.Events.ListUpcoming(ctx)
		if err != nil {
			return nil, err
		}
		return &struct{ Body []events.Event }{Body: evs}, nil
	})
}

func eventsErr(err error) error {
	var ve *events.ValidationError
	switch {
	case errors.Is(err, events.ErrNotFound):
		return huma.Error404NotFound("not found")
	case errors.As(err, &ve):
		return huma.Error422UnprocessableEntity(ve.Msg)
	default:
		return err
	}
}
