package httpapi

import (
	"context"
	"errors"
	"net/http"

	"github.com/danielgtaylor/huma/v2"

	"gitlab.com/gmtech1/opencrm/internal/domain/pipeline"
)

type opportunityBody struct {
	ContactID      string `json:"contact_id,omitempty" format:"uuid"`
	OwnerID        string `json:"owner_id,omitempty"`
	Title          string `json:"title,omitempty"`
	Stage          string `json:"stage,omitempty" doc:"identification|qualification|cultivation|solicitation|stewardship"`
	AmountCents    int64  `json:"amount_cents,omitempty"`
	Probability    int    `json:"probability,omitempty"`
	ExpectedClose  string `json:"expected_close,omitempty"`
	FundID         string `json:"fund_id,omitempty"`
	CampaignID     string `json:"campaign_id,omitempty"`
	NextAction     string `json:"next_action,omitempty"`
	NextActionDate string `json:"next_action_date,omitempty"`
	Notes          string `json:"notes,omitempty"`
}

func (b opportunityBody) toInput() pipeline.Input {
	return pipeline.Input{ContactID: b.ContactID, OwnerID: b.OwnerID, Title: b.Title, Stage: b.Stage,
		AmountCents: b.AmountCents, Probability: b.Probability, ExpectedClose: b.ExpectedClose,
		FundID: b.FundID, CampaignID: b.CampaignID, NextAction: b.NextAction,
		NextActionDate: b.NextActionDate, Notes: b.Notes}
}

func pipelineErr(err error) error {
	if errors.Is(err, pipeline.ErrNotFound) {
		return huma.Error404NotFound("not found")
	}
	return err
}

func registerPipeline(api huma.API, d Deps) {
	huma.Register(api, huma.Operation{OperationID: "pipeline-board", Method: http.MethodGet, Path: "/pipeline/board",
		Summary: "Kanban board of open opportunities by stage", Tags: []string{"pipeline"}, Security: sec()},
		func(ctx context.Context, _ *struct{}) (*struct{ Body pipeline.PipelineBoard }, error) {
			if _, err := requirePermission(ctx, "pipeline.read"); err != nil {
				return nil, err
			}
			b, err := d.Pipeline.Board(ctx)
			if err != nil {
				return nil, err
			}
			return &struct{ Body pipeline.PipelineBoard }{Body: *b}, nil
		})

	huma.Register(api, huma.Operation{OperationID: "pipeline-summary", Method: http.MethodGet, Path: "/reports/pipeline-summary",
		Summary: "Pipeline rollup", Tags: []string{"pipeline"}, Security: sec()},
		func(ctx context.Context, _ *struct{}) (*struct{ Body pipeline.PipelineSummary }, error) {
			if _, err := requirePermission(ctx, "pipeline.read"); err != nil {
				return nil, err
			}
			st, err := d.Pipeline.Summary(ctx)
			if err != nil {
				return nil, err
			}
			return &struct{ Body pipeline.PipelineSummary }{Body: *st}, nil
		})

	huma.Register(api, huma.Operation{OperationID: "list-pipeline-opps", Method: http.MethodGet, Path: "/pipeline/opportunities",
		Summary: "List opportunities", Tags: []string{"pipeline"}, Security: sec()},
		func(ctx context.Context, in *struct {
			Status string `query:"status"`
			Stage  string `query:"stage"`
			Owner  string `query:"owner"`
		}) (*struct{ Body []pipeline.PipelineOpportunity }, error) {
			if _, err := requirePermission(ctx, "pipeline.read"); err != nil {
				return nil, err
			}
			o, err := d.Pipeline.List(ctx, in.Status, in.Stage, in.Owner, "")
			if err != nil {
				return nil, err
			}
			return &struct{ Body []pipeline.PipelineOpportunity }{Body: o}, nil
		})

	huma.Register(api, huma.Operation{OperationID: "contact-opportunities", Method: http.MethodGet, Path: "/contacts/{id}/opportunities",
		Summary: "Opportunities for a contact", Tags: []string{"pipeline"}, Security: sec()},
		func(ctx context.Context, in *ContactIDPath) (*struct{ Body []pipeline.PipelineOpportunity }, error) {
			if _, err := requirePermission(ctx, "pipeline.read"); err != nil {
				return nil, err
			}
			o, err := d.Pipeline.List(ctx, "", "", "", in.ID)
			if err != nil {
				return nil, err
			}
			return &struct{ Body []pipeline.PipelineOpportunity }{Body: o}, nil
		})

	huma.Register(api, huma.Operation{OperationID: "get-pipeline-opp", Method: http.MethodGet, Path: "/pipeline/opportunities/{id}",
		Summary: "Get an opportunity with move history", Tags: []string{"pipeline"}, Security: sec()},
		func(ctx context.Context, in *struct {
			ID string `path:"id" format:"uuid"`
		}) (*struct{ Body pipeline.PipelineOpportunity }, error) {
			if _, err := requirePermission(ctx, "pipeline.read"); err != nil {
				return nil, err
			}
			o, err := d.Pipeline.Get(ctx, in.ID)
			if err != nil {
				return nil, pipelineErr(err)
			}
			return &struct{ Body pipeline.PipelineOpportunity }{Body: *o}, nil
		})

	huma.Register(api, huma.Operation{OperationID: "create-pipeline-opp", Method: http.MethodPost, Path: "/pipeline/opportunities",
		Summary: "Create an opportunity", Tags: []string{"pipeline"}, Security: sec()},
		func(ctx context.Context, in *struct{ Body opportunityBody }) (*struct{ Body pipeline.PipelineOpportunity }, error) {
			p, err := requirePermission(ctx, "pipeline.write")
			if err != nil {
				return nil, err
			}
			o, err := d.Pipeline.Create(ctx, in.Body.toInput(), p.SubjectID)
			if err != nil {
				return nil, err
			}
			return &struct{ Body pipeline.PipelineOpportunity }{Body: *o}, nil
		})

	huma.Register(api, huma.Operation{OperationID: "update-pipeline-opp", Method: http.MethodPatch, Path: "/pipeline/opportunities/{id}",
		Summary: "Update an opportunity", Tags: []string{"pipeline"}, Security: sec()},
		func(ctx context.Context, in *struct {
			ID   string `path:"id" format:"uuid"`
			Body opportunityBody
		}) (*struct{ Body pipeline.PipelineOpportunity }, error) {
			if _, err := requirePermission(ctx, "pipeline.write"); err != nil {
				return nil, err
			}
			o, err := d.Pipeline.Update(ctx, in.ID, in.Body.toInput())
			if err != nil {
				return nil, pipelineErr(err)
			}
			return &struct{ Body pipeline.PipelineOpportunity }{Body: *o}, nil
		})

	huma.Register(api, huma.Operation{OperationID: "move-pipeline-opp", Method: http.MethodPost, Path: "/pipeline/opportunities/{id}/move",
		Summary: "Move an opportunity to a stage (or win/lose it)", Tags: []string{"pipeline"}, Security: sec()},
		func(ctx context.Context, in *struct {
			ID   string `path:"id" format:"uuid"`
			Body struct {
				Stage string `json:"stage" doc:"a stage key, or won|lost"`
				Note  string `json:"note,omitempty"`
			}
		}) (*struct{ Body pipeline.PipelineOpportunity }, error) {
			p, err := requirePermission(ctx, "pipeline.write")
			if err != nil {
				return nil, err
			}
			o, err := d.Pipeline.Move(ctx, in.ID, in.Body.Stage, in.Body.Note, p.SubjectID)
			if err != nil {
				return nil, pipelineErr(err)
			}
			if d.Bus != nil && o.Status == "won" {
				d.Bus.Publish(ctx, "opportunity.won", map[string]any{"contact_id": o.ContactID, "opportunity_id": o.ID, "amount_cents": o.AmountCents})
			}
			return &struct{ Body pipeline.PipelineOpportunity }{Body: *o}, nil
		})
}
