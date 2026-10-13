package httpapi

import (
	"context"
	"errors"
	"net/http"

	"github.com/danielgtaylor/huma/v2"

	"gitlab.com/gmtech1/chonk/internal/domain/surveys"
	"gitlab.com/gmtech1/chonk/internal/platform/captcha"
)

func surveyErr(err error) error {
	var ve *surveys.ValidationError
	switch {
	case errors.Is(err, surveys.ErrNotFound):
		return huma.Error404NotFound("not found")
	case errors.As(err, &ve):
		return huma.Error422UnprocessableEntity(ve.Msg)
	default:
		return err
	}
}

func registerSurveys(api huma.API, d Deps) {
	// ---- Staff ----
	huma.Register(api, huma.Operation{OperationID: "list-surveys", Method: http.MethodGet, Path: "/surveys",
		Summary: "List surveys & petitions", Tags: []string{"surveys"}, Security: sec()},
		func(ctx context.Context, _ *struct{}) (*struct{ Body []surveys.Survey }, error) {
			if _, err := requirePermission(ctx, "surveys.read"); err != nil {
				return nil, err
			}
			sv, err := d.Surveys.List(ctx)
			if err != nil {
				return nil, err
			}
			return &struct{ Body []surveys.Survey }{Body: sv}, nil
		})

	huma.Register(api, huma.Operation{OperationID: "get-survey", Method: http.MethodGet, Path: "/surveys/{id}",
		Summary: "Get a survey", Tags: []string{"surveys"}, Security: sec()},
		func(ctx context.Context, in *struct {
			ID string `path:"id" format:"uuid"`
		}) (*struct{ Body surveys.Survey }, error) {
			if _, err := requirePermission(ctx, "surveys.read"); err != nil {
				return nil, err
			}
			sv, err := d.Surveys.Get(ctx, in.ID)
			if err != nil {
				return nil, surveyErr(err)
			}
			return &struct{ Body surveys.Survey }{Body: *sv}, nil
		})

	huma.Register(api, huma.Operation{OperationID: "survey-responses", Method: http.MethodGet, Path: "/surveys/{id}/responses",
		Summary: "List a survey's responses", Tags: []string{"surveys"}, Security: sec()},
		func(ctx context.Context, in *struct {
			ID string `path:"id" format:"uuid"`
		}) (*struct{ Body []surveys.SurveyResponse }, error) {
			if _, err := requirePermission(ctx, "surveys.read"); err != nil {
				return nil, err
			}
			r, err := d.Surveys.Responses(ctx, in.ID)
			if err != nil {
				return nil, err
			}
			return &struct{ Body []surveys.SurveyResponse }{Body: r}, nil
		})

	huma.Register(api, huma.Operation{OperationID: "survey-stats", Method: http.MethodGet, Path: "/surveys/{id}/stats",
		Summary: "Survey response analytics", Tags: []string{"surveys"}, Security: sec()},
		func(ctx context.Context, in *struct {
			ID string `path:"id" format:"uuid"`
		}) (*struct{ Body surveys.SurveyStats }, error) {
			if _, err := requirePermission(ctx, "surveys.read"); err != nil {
				return nil, err
			}
			st, err := d.Surveys.Stats(ctx, in.ID)
			if err != nil {
				return nil, surveyErr(err)
			}
			return &struct{ Body surveys.SurveyStats }{Body: *st}, nil
		})

	huma.Register(api, huma.Operation{OperationID: "create-survey", Method: http.MethodPost, Path: "/surveys",
		Summary: "Create a survey or petition", Tags: []string{"surveys"}, Security: sec()},
		func(ctx context.Context, in *struct {
			Body struct {
				Slug        string `json:"slug,omitempty"`
				Title       string `json:"title"`
				Description string `json:"description,omitempty"`
				Kind        string `json:"kind,omitempty" doc:"survey|petition"`
				Fields      string `json:"fields,omitempty" doc:"JSON field array from the form builder"`
				Settings    string `json:"settings,omitempty" doc:"JSON settings object"`
				CampaignID  string `json:"campaign_id,omitempty"`
			}
		}) (*struct{ Body surveys.Survey }, error) {
			if _, err := requirePermission(ctx, "surveys.write"); err != nil {
				return nil, err
			}
			sv, err := d.Surveys.Create(ctx, surveys.Input{Slug: in.Body.Slug, Title: in.Body.Title,
				Description: in.Body.Description, Kind: in.Body.Kind, Fields: in.Body.Fields,
				Settings: in.Body.Settings, CampaignID: in.Body.CampaignID})
			if err != nil {
				return nil, surveyErr(err)
			}
			return &struct{ Body surveys.Survey }{Body: *sv}, nil
		})

	huma.Register(api, huma.Operation{OperationID: "update-survey", Method: http.MethodPatch, Path: "/surveys/{id}",
		Summary: "Update a survey (builder save)", Tags: []string{"surveys"}, Security: sec()},
		func(ctx context.Context, in *struct {
			ID   string `path:"id" format:"uuid"`
			Body struct {
				Title       string `json:"title,omitempty"`
				Description string `json:"description,omitempty"`
				Fields      string `json:"fields,omitempty"`
				Settings    string `json:"settings,omitempty"`
				CampaignID  string `json:"campaign_id,omitempty"`
			}
		}) (*struct{ Body surveys.Survey }, error) {
			if _, err := requirePermission(ctx, "surveys.write"); err != nil {
				return nil, err
			}
			sv, err := d.Surveys.Update(ctx, in.ID, surveys.Input{Title: in.Body.Title,
				Description: in.Body.Description, Fields: in.Body.Fields, Settings: in.Body.Settings,
				CampaignID: in.Body.CampaignID})
			if err != nil {
				return nil, surveyErr(err)
			}
			return &struct{ Body surveys.Survey }{Body: *sv}, nil
		})

	huma.Register(api, huma.Operation{OperationID: "set-survey-status", Method: http.MethodPost, Path: "/surveys/{id}/status",
		Summary: "Publish / close / unpublish a survey", Tags: []string{"surveys"}, Security: sec()},
		func(ctx context.Context, in *struct {
			ID   string `path:"id" format:"uuid"`
			Body struct {
				Status string `json:"status" doc:"draft|published|closed"`
			}
		}) (*struct{ Body surveys.Survey }, error) {
			if _, err := requirePermission(ctx, "surveys.write"); err != nil {
				return nil, err
			}
			sv, err := d.Surveys.SetStatus(ctx, in.ID, in.Body.Status)
			if err != nil {
				return nil, surveyErr(err)
			}
			return &struct{ Body surveys.Survey }{Body: *sv}, nil
		})

	huma.Register(api, huma.Operation{OperationID: "delete-survey", Method: http.MethodDelete, Path: "/surveys/{id}",
		Summary: "Delete a survey", Tags: []string{"surveys"}, DefaultStatus: http.StatusNoContent, Security: sec()},
		func(ctx context.Context, in *struct {
			ID string `path:"id" format:"uuid"`
		}) (*struct{}, error) {
			if _, err := requirePermission(ctx, "surveys.write"); err != nil {
				return nil, err
			}
			if err := d.Surveys.Delete(ctx, in.ID); err != nil {
				return nil, surveyErr(err)
			}
			return nil, nil
		})

	// ---- Public (no auth) ----
	huma.Register(api, huma.Operation{OperationID: "public-survey", Method: http.MethodGet, Path: "/public/surveys/{slug}",
		Summary: "Get a published survey for filling out", Tags: []string{"public"}},
		func(ctx context.Context, in *struct {
			Slug string `path:"slug"`
		}) (*struct{ Body surveys.Survey }, error) {
			sv, err := d.Surveys.BySlug(ctx, in.Slug)
			if err != nil {
				return nil, surveyErr(err)
			}
			return &struct{ Body surveys.Survey }{Body: *sv}, nil
		})

	huma.Register(api, huma.Operation{OperationID: "public-survey-submit", Method: http.MethodPost, Path: "/public/surveys/{slug}/submit",
		Summary: "Submit a survey/petition response", Tags: []string{"public"}},
		func(ctx context.Context, in *struct {
			Slug string `path:"slug"`
			Body struct {
				FirstName    string `json:"first_name,omitempty"`
				LastName     string `json:"last_name,omitempty"`
				Email        string `json:"email,omitempty"`
				Answers      string `json:"answers,omitempty" doc:"JSON object keyed by field id"`
				Comment      string `json:"comment,omitempty"`
				CaptchaToken string `json:"captcha_token,omitempty"`
			}
		}) (*struct {
			Body struct {
				Status string `json:"status"`
			}
		}, error) {
			if !captcha.VerifyTurnstile(ctx, d.TurnstileSecret, in.Body.CaptchaToken, "") {
				return nil, huma.Error400BadRequest("captcha verification failed")
			}
			resp, err := d.Surveys.Submit(ctx, in.Slug, surveys.SubmitInput{FirstName: in.Body.FirstName,
				LastName: in.Body.LastName, Email: in.Body.Email, Answers: in.Body.Answers, Comment: in.Body.Comment})
			if err != nil {
				return nil, surveyErr(err)
			}
			if d.Bus != nil && resp.ContactID != nil {
				d.Bus.Publish(ctx, "survey.submitted", map[string]any{"contact_id": *resp.ContactID, "survey_id": resp.SurveyID})
			}
			out := &struct {
				Body struct {
					Status string `json:"status"`
				}
			}{}
			out.Body.Status = "received"
			return out, nil
		})
}
