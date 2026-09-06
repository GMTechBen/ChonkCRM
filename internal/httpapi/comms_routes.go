package httpapi

import (
	"context"
	"errors"
	"net/http"
	"time"

	"github.com/danielgtaylor/huma/v2"

	"gitlab.com/gmtech1/opencrm/internal/domain/comms"
)

func registerComms(api huma.API, d Deps) {
	// ---- Templates ----
	huma.Register(api, huma.Operation{OperationID: "create-template", Method: http.MethodPost, Path: "/message-templates",
		Summary: "Create a message template", Tags: []string{"comms"}, Security: sec()},
		func(ctx context.Context, in *struct {
			Body struct {
				Name    string `json:"name"`
				Channel string `json:"channel,omitempty" enum:"email,sms,slack"`
				Subject string `json:"subject,omitempty"`
				Body    string `json:"body"`
				Design  string `json:"design,omitempty" doc:"JSON block tree from the visual builder"`
			}
		}) (*struct{ Body comms.Template }, error) {
			if _, err := requirePermission(ctx, "comms.write"); err != nil {
				return nil, err
			}
			t, err := d.Comms.CreateTemplate(ctx, in.Body.Name, in.Body.Channel, in.Body.Subject, in.Body.Body, in.Body.Design)
			if err != nil {
				return nil, err
			}
			return &struct{ Body comms.Template }{Body: *t}, nil
		})

	huma.Register(api, huma.Operation{OperationID: "list-templates", Method: http.MethodGet, Path: "/message-templates",
		Summary: "List templates", Tags: []string{"comms"}, Security: sec()},
		func(ctx context.Context, _ *struct{}) (*struct{ Body []comms.Template }, error) {
			if _, err := requirePermission(ctx, "comms.read"); err != nil {
				return nil, err
			}
			t, err := d.Comms.ListTemplates(ctx)
			if err != nil {
				return nil, err
			}
			return &struct{ Body []comms.Template }{Body: t}, nil
		})

	huma.Register(api, huma.Operation{OperationID: "get-template", Method: http.MethodGet, Path: "/message-templates/{id}",
		Summary: "Get a template", Tags: []string{"comms"}, Security: sec()},
		func(ctx context.Context, in *struct {
			ID string `path:"id" format:"uuid"`
		}) (*struct{ Body comms.Template }, error) {
			if _, err := requirePermission(ctx, "comms.read"); err != nil {
				return nil, err
			}
			t, err := d.Comms.GetTemplate(ctx, in.ID)
			if err != nil {
				return nil, commsErr(err)
			}
			return &struct{ Body comms.Template }{Body: *t}, nil
		})

	huma.Register(api, huma.Operation{OperationID: "update-template", Method: http.MethodPatch, Path: "/message-templates/{id}",
		Summary: "Update a template", Tags: []string{"comms"}, Security: sec()},
		func(ctx context.Context, in *struct {
			ID   string `path:"id" format:"uuid"`
			Body struct {
				Name    string `json:"name"`
				Subject string `json:"subject,omitempty"`
				Body    string `json:"body"`
				Design  string `json:"design,omitempty" doc:"JSON block tree from the visual builder"`
			}
		}) (*struct{ Body comms.Template }, error) {
			if _, err := requirePermission(ctx, "comms.write"); err != nil {
				return nil, err
			}
			t, err := d.Comms.UpdateTemplate(ctx, in.ID, in.Body.Name, in.Body.Subject, in.Body.Body, in.Body.Design)
			if err != nil {
				return nil, commsErr(err)
			}
			return &struct{ Body comms.Template }{Body: *t}, nil
		})

	huma.Register(api, huma.Operation{OperationID: "delete-template", Method: http.MethodDelete, Path: "/message-templates/{id}",
		Summary: "Delete a template", Tags: []string{"comms"}, DefaultStatus: http.StatusNoContent, Security: sec()},
		func(ctx context.Context, in *struct {
			ID string `path:"id" format:"uuid"`
		}) (*struct{}, error) {
			if _, err := requirePermission(ctx, "comms.write"); err != nil {
				return nil, err
			}
			if err := d.Comms.DeleteTemplate(ctx, in.ID); err != nil {
				return nil, commsErr(err)
			}
			return nil, nil
		})

	// ---- Sends ----
	huma.Register(api, huma.Operation{OperationID: "send-email", Method: http.MethodPost, Path: "/contacts/{id}/send-email",
		Summary: "Send a template email to a contact", Tags: []string{"comms"}, DefaultStatus: http.StatusNoContent, Security: sec()},
		func(ctx context.Context, in *struct {
			ContactIDPath
			Body struct {
				TemplateID string `json:"template_id" format:"uuid"`
			}
		}) (*struct{}, error) {
			if _, err := requirePermission(ctx, "comms.write"); err != nil {
				return nil, err
			}
			if err := d.Comms.SendEmailToContact(ctx, in.ID, in.Body.TemplateID); err != nil {
				return nil, commsErr(err)
			}
			return nil, nil
		})

	huma.Register(api, huma.Operation{OperationID: "send-sms", Method: http.MethodPost, Path: "/contacts/{id}/send-sms",
		Summary: "Send a template SMS to a contact", Tags: []string{"comms"}, DefaultStatus: http.StatusNoContent, Security: sec()},
		func(ctx context.Context, in *struct {
			ContactIDPath
			Body struct {
				TemplateID string `json:"template_id" format:"uuid"`
			}
		}) (*struct{}, error) {
			if _, err := requirePermission(ctx, "comms.write"); err != nil {
				return nil, err
			}
			if err := d.Comms.SendSMSToContact(ctx, in.ID, in.Body.TemplateID); err != nil {
				return nil, commsErr(err)
			}
			return nil, nil
		})

	// ---- Journeys ----
	huma.Register(api, huma.Operation{OperationID: "create-journey", Method: http.MethodPost, Path: "/journeys",
		Summary: "Create a journey", Tags: []string{"comms"}, Security: sec()},
		func(ctx context.Context, in *struct {
			Body struct {
				Name         string `json:"name"`
				TriggerEvent string `json:"trigger_event,omitempty"`
			}
		}) (*struct{ Body comms.Journey }, error) {
			if _, err := requirePermission(ctx, "comms.write"); err != nil {
				return nil, err
			}
			j, err := d.Comms.CreateJourney(ctx, in.Body.Name, in.Body.TriggerEvent)
			if err != nil {
				return nil, err
			}
			return &struct{ Body comms.Journey }{Body: *j}, nil
		})

	huma.Register(api, huma.Operation{OperationID: "list-journeys", Method: http.MethodGet, Path: "/journeys",
		Summary: "List journeys with steps", Tags: []string{"comms"}, Security: sec()},
		func(ctx context.Context, _ *struct{}) (*struct{ Body []comms.Journey }, error) {
			if _, err := requirePermission(ctx, "comms.read"); err != nil {
				return nil, err
			}
			j, err := d.Comms.ListJourneys(ctx)
			if err != nil {
				return nil, err
			}
			return &struct{ Body []comms.Journey }{Body: j}, nil
		})

	huma.Register(api, huma.Operation{OperationID: "get-journey", Method: http.MethodGet, Path: "/journeys/{id}",
		Summary: "Get a journey with steps", Tags: []string{"comms"}, Security: sec()},
		func(ctx context.Context, in *struct {
			ID string `path:"id" format:"uuid"`
		}) (*struct{ Body comms.Journey }, error) {
			if _, err := requirePermission(ctx, "comms.read"); err != nil {
				return nil, err
			}
			j, err := d.Comms.GetJourney(ctx, in.ID)
			if err != nil {
				return nil, commsErr(err)
			}
			return &struct{ Body comms.Journey }{Body: *j}, nil
		})

	huma.Register(api, huma.Operation{OperationID: "update-journey-step", Method: http.MethodPatch, Path: "/journeys/{id}/steps/{stepId}",
		Summary: "Update a journey step", Tags: []string{"comms"}, DefaultStatus: http.StatusNoContent, Security: sec()},
		func(ctx context.Context, in *struct {
			ID     string `path:"id" format:"uuid"`
			StepID string `path:"stepId" format:"uuid"`
			Body   struct {
				Kind   string         `json:"kind" enum:"email,sms,slack,wait,tag"`
				Config map[string]any `json:"config,omitempty"`
			}
		}) (*struct{}, error) {
			if _, err := requirePermission(ctx, "comms.write"); err != nil {
				return nil, err
			}
			if err := d.Comms.UpdateStep(ctx, in.StepID, in.Body.Kind, in.Body.Config); err != nil {
				return nil, commsErr(err)
			}
			return nil, nil
		})

	huma.Register(api, huma.Operation{OperationID: "delete-journey-step", Method: http.MethodDelete, Path: "/journeys/{id}/steps/{stepId}",
		Summary: "Delete a journey step", Tags: []string{"comms"}, DefaultStatus: http.StatusNoContent, Security: sec()},
		func(ctx context.Context, in *struct {
			ID     string `path:"id" format:"uuid"`
			StepID string `path:"stepId" format:"uuid"`
		}) (*struct{}, error) {
			if _, err := requirePermission(ctx, "comms.write"); err != nil {
				return nil, err
			}
			if err := d.Comms.DeleteStep(ctx, in.ID, in.StepID); err != nil {
				return nil, commsErr(err)
			}
			return nil, nil
		})

	huma.Register(api, huma.Operation{OperationID: "reorder-journey-steps", Method: http.MethodPost, Path: "/journeys/{id}/reorder-steps",
		Summary: "Reorder a journey's steps", Tags: []string{"comms"}, DefaultStatus: http.StatusNoContent, Security: sec()},
		func(ctx context.Context, in *struct {
			ID   string `path:"id" format:"uuid"`
			Body struct {
				StepIDs []string `json:"step_ids"`
			}
		}) (*struct{}, error) {
			if _, err := requirePermission(ctx, "comms.write"); err != nil {
				return nil, err
			}
			if err := d.Comms.ReorderSteps(ctx, in.ID, in.Body.StepIDs); err != nil {
				return nil, commsErr(err)
			}
			return nil, nil
		})

	huma.Register(api, huma.Operation{OperationID: "add-journey-step", Method: http.MethodPost, Path: "/journeys/{id}/steps",
		Summary: "Add a step to a journey", Tags: []string{"comms"}, Security: sec()},
		func(ctx context.Context, in *struct {
			ID   string `path:"id" format:"uuid"`
			Body struct {
				Kind   string         `json:"kind" enum:"email,sms,slack,wait,tag"`
				Config map[string]any `json:"config,omitempty"`
			}
		}) (*struct{ Body comms.Step }, error) {
			if _, err := requirePermission(ctx, "comms.write"); err != nil {
				return nil, err
			}
			st, err := d.Comms.AddStep(ctx, in.ID, in.Body.Kind, in.Body.Config)
			if err != nil {
				return nil, err
			}
			return &struct{ Body comms.Step }{Body: *st}, nil
		})

	huma.Register(api, huma.Operation{OperationID: "enroll-journey", Method: http.MethodPost, Path: "/journeys/{id}/enroll",
		Summary: "Enroll a contact in a journey", Tags: []string{"comms"}, DefaultStatus: http.StatusNoContent, Security: sec()},
		func(ctx context.Context, in *struct {
			ID   string `path:"id" format:"uuid"`
			Body struct {
				ContactID string `json:"contact_id" format:"uuid"`
			}
		}) (*struct{}, error) {
			if _, err := requirePermission(ctx, "comms.write"); err != nil {
				return nil, err
			}
			return nil, d.Comms.Enroll(ctx, in.ID, in.Body.ContactID)
		})

	huma.Register(api, huma.Operation{OperationID: "run-journeys-due", Method: http.MethodPost, Path: "/journeys/run-due",
		Summary: "Process due journey enrollments now", Tags: []string{"comms"}, Security: sec()},
		func(ctx context.Context, _ *struct{}) (*struct {
			Body struct {
				Processed int `json:"processed"`
			}
		}, error) {
			if _, err := requirePermission(ctx, "comms.write"); err != nil {
				return nil, err
			}
			n, err := d.Comms.ProcessDueEnrollments(ctx, time.Now(), 500)
			if err != nil {
				return nil, err
			}
			out := &struct {
				Body struct {
					Processed int `json:"processed"`
				}
			}{}
			out.Body.Processed = n
			return out, nil
		})

	huma.Register(api, huma.Operation{OperationID: "suppression-list", Method: http.MethodGet, Path: "/reports/suppression-list",
		Summary: "Contacts suppressed from email (do-not-email, unsub, bounce)", Tags: []string{"comms"}, Security: sec()},
		func(ctx context.Context, _ *struct{}) (*struct{ Body []comms.SuppressionRow }, error) {
			if _, err := requirePermission(ctx, "comms.read"); err != nil {
				return nil, err
			}
			r, err := d.Comms.SuppressionList(ctx)
			if err != nil {
				return nil, err
			}
			return &struct{ Body []comms.SuppressionRow }{Body: r}, nil
		})

	huma.Register(api, huma.Operation{OperationID: "journey-enrollments", Method: http.MethodGet, Path: "/journeys/{id}/enrollments",
		Summary: "A journey's enrolled contacts + progress", Tags: []string{"comms"}, Security: sec()},
		func(ctx context.Context, in *struct {
			ID string `path:"id" format:"uuid"`
		}) (*struct{ Body []comms.EnrollmentRow }, error) {
			if _, err := requirePermission(ctx, "comms.read"); err != nil {
				return nil, err
			}
			e, err := d.Comms.Enrollments(ctx, in.ID)
			if err != nil {
				return nil, err
			}
			return &struct{ Body []comms.EnrollmentRow }{Body: e}, nil
		})

	huma.Register(api, huma.Operation{OperationID: "unenroll-journey", Method: http.MethodDelete, Path: "/journeys/{id}/enrollments/{contactId}", DefaultStatus: http.StatusNoContent,
		Summary: "Unenroll a contact from a journey", Tags: []string{"comms"}, Security: sec()},
		func(ctx context.Context, in *struct {
			ID        string `path:"id" format:"uuid"`
			ContactID string `path:"contactId" format:"uuid"`
		}) (*struct{}, error) {
			if _, err := requirePermission(ctx, "comms.write"); err != nil {
				return nil, err
			}
			if err := d.Comms.Unenroll(ctx, in.ID, in.ContactID); err != nil {
				return nil, commsErr(err)
			}
			return nil, nil
		})

	huma.Register(api, huma.Operation{OperationID: "resubscribe-contact", Method: http.MethodPost, Path: "/contacts/{id}/resubscribe", DefaultStatus: http.StatusNoContent,
		Summary: "Reverse email suppression for a contact", Tags: []string{"comms"}, Security: sec()},
		func(ctx context.Context, in *struct {
			ID string `path:"id" format:"uuid"`
		}) (*struct{}, error) {
			if _, err := requirePermission(ctx, "comms.write"); err != nil {
				return nil, err
			}
			if err := d.Comms.Resubscribe(ctx, in.ID); err != nil {
				return nil, commsErr(err)
			}
			_ = Audit(ctx, d.DB, "resubscribe", "contacts", in.ID, nil)
			return nil, nil
		})

	huma.Register(api, huma.Operation{OperationID: "delete-journey", Method: http.MethodDelete, Path: "/journeys/{id}", DefaultStatus: http.StatusNoContent,
		Summary: "Delete a journey", Tags: []string{"comms"}, Security: sec()},
		func(ctx context.Context, in *struct {
			ID string `path:"id" format:"uuid"`
		}) (*struct{}, error) {
			if _, err := requirePermission(ctx, "comms.write"); err != nil {
				return nil, err
			}
			if err := d.Comms.DeleteJourney(ctx, in.ID); err != nil {
				return nil, commsErr(err)
			}
			_ = Audit(ctx, d.DB, "delete", "journeys", in.ID, nil)
			return nil, nil
		})

	// ---- Preferences + unsubscribe ----
	huma.Register(api, huma.Operation{OperationID: "get-preferences", Method: http.MethodGet, Path: "/contacts/{id}/preferences",
		Summary: "Get a contact's comm preferences", Tags: []string{"comms"}, Security: sec()},
		func(ctx context.Context, in *ContactIDPath) (*struct{ Body []map[string]any }, error) {
			if _, err := requirePermission(ctx, "comms.read"); err != nil {
				return nil, err
			}
			p, err := d.Comms.Preferences(ctx, in.ID)
			if err != nil {
				return nil, err
			}
			return &struct{ Body []map[string]any }{Body: p}, nil
		})

	huma.Register(api, huma.Operation{OperationID: "set-preference", Method: http.MethodPost, Path: "/contacts/{id}/preferences",
		Summary: "Set a comm preference", Tags: []string{"comms"}, DefaultStatus: http.StatusNoContent, Security: sec()},
		func(ctx context.Context, in *struct {
			ContactIDPath
			Body struct {
				Topic      string `json:"topic,omitempty"`
				Channel    string `json:"channel,omitempty"`
				Subscribed bool   `json:"subscribed"`
			}
		}) (*struct{}, error) {
			if _, err := requirePermission(ctx, "comms.write"); err != nil {
				return nil, err
			}
			return nil, d.Comms.SetPreference(ctx, in.ID, in.Body.Topic, in.Body.Channel, in.Body.Subscribed)
		})

	huma.Register(api, huma.Operation{OperationID: "unsub-link", Method: http.MethodGet, Path: "/contacts/{id}/unsubscribe-link",
		Summary: "Get a one-click unsubscribe link for a contact", Tags: []string{"comms"}, Security: sec()},
		func(ctx context.Context, in *ContactIDPath) (*struct {
			Body struct {
				Token string `json:"token"`
			}
		}, error) {
			if _, err := requirePermission(ctx, "comms.read"); err != nil {
				return nil, err
			}
			tok, err := d.Comms.UnsubscribeToken(in.ID)
			if err != nil {
				return nil, err
			}
			out := &struct {
				Body struct {
					Token string `json:"token"`
				}
			}{}
			out.Body.Token = tok
			return out, nil
		})

	// ---- Analytics ----
	huma.Register(api, huma.Operation{OperationID: "email-analytics", Method: http.MethodGet, Path: "/reports/email-analytics",
		Summary: "Email open/click performance rollup", Tags: []string{"comms"}, Security: sec()},
		func(ctx context.Context, _ *struct{}) (*struct{ Body comms.EmailAnalytics }, error) {
			if _, err := requirePermission(ctx, "comms.read"); err != nil {
				return nil, err
			}
			a, err := d.Comms.Analytics(ctx)
			if err != nil {
				return nil, err
			}
			return &struct{ Body comms.EmailAnalytics }{Body: *a}, nil
		})

	// ---- Public open/click tracking (no auth) ----
	huma.Register(api, huma.Operation{OperationID: "track-open", Method: http.MethodGet, Path: "/t/o/{token}",
		Summary: "Email open-tracking pixel", Tags: []string{"public"}},
		func(ctx context.Context, in *struct {
			Token string `path:"token"`
		}) (*struct {
			ContentType string `header:"Content-Type"`
			Body        []byte
		}, error) {
			d.Comms.RecordOpen(ctx, in.Token)
			return &struct {
				ContentType string `header:"Content-Type"`
				Body        []byte
			}{ContentType: "image/gif", Body: comms.PixelGIF()}, nil
		})

	huma.Register(api, huma.Operation{OperationID: "track-click", Method: http.MethodGet, Path: "/t/c/{token}",
		Summary: "Email click-through redirect", Tags: []string{"public"}, DefaultStatus: http.StatusFound},
		func(ctx context.Context, in *struct {
			Token string `path:"token"`
			U     string `query:"u"`
		}) (*struct {
			Location string `header:"Location"`
		}, error) {
			dest := d.Comms.RecordClick(ctx, in.Token, in.U)
			return &struct {
				Location string `header:"Location"`
			}{Location: dest}, nil
		})

	// Public one-click unsubscribe.
	huma.Register(api, huma.Operation{OperationID: "public-unsubscribe", Method: http.MethodPost, Path: "/public/unsubscribe",
		Summary: "Unsubscribe via signed token", Tags: []string{"public"}},
		func(ctx context.Context, in *struct {
			Body struct {
				Token string `json:"token"`
			}
		}) (*struct {
			Body struct {
				Status string `json:"status"`
			}
		}, error) {
			if err := d.Comms.Unsubscribe(ctx, in.Body.Token); err != nil {
				return nil, commsErr(err)
			}
			out := &struct {
				Body struct {
					Status string `json:"status"`
				}
			}{}
			out.Body.Status = "unsubscribed"
			return out, nil
		})
}

func commsErr(err error) error {
	var ve *comms.ValidationError
	switch {
	case errors.Is(err, comms.ErrNotFound):
		return huma.Error404NotFound("not found")
	case errors.As(err, &ve):
		return huma.Error422UnprocessableEntity(ve.Msg)
	default:
		return err
	}
}
