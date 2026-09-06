package httpapi

import (
	"context"
	"net/http"

	"github.com/danielgtaylor/huma/v2"

	"gitlab.com/gmtech1/opencrm/internal/domain/ai"
)

// aiEnabled guards LLM-backed endpoints: a clear 503 when no endpoint is
// configured, rather than an opaque failure deep in a handler.
func (d Deps) aiEnabled() error {
	if d.AI == nil || !d.AI.Enabled() {
		return huma.Error503ServiceUnavailable("AI is not configured (set AI_BASE_URL / AI_API_KEY)")
	}
	return nil
}

// aiEmbedEnabled guards the vector-index endpoints: embeddings are a separate,
// optional endpoint, so return a clear 400 (not a 500) when they're absent.
func (d Deps) aiEmbedEnabled() error {
	if d.AI == nil || !d.AI.CanEmbed() {
		return huma.Error400BadRequest("embeddings endpoint not configured (set AI_EMBED_BASE_URL); semantic search is using keyword fallback")
	}
	return nil
}

func registerAI(api huma.API, d Deps) {
	// ---- Semantic index ----
	huma.Register(api, huma.Operation{OperationID: "ai-reindex-contacts", Method: http.MethodPost, Path: "/ai/reindex-contacts",
		Summary: "(Re)build semantic embeddings for all contacts", Tags: []string{"ai"}, Security: sec()},
		func(ctx context.Context, _ *struct{}) (*struct {
			Body struct {
				Indexed int `json:"indexed"`
			}
		}, error) {
			if _, err := requirePermission(ctx, "ai.write"); err != nil {
				return nil, err
			}
			if err := d.aiEmbedEnabled(); err != nil {
				return nil, err
			}
			n, err := d.AI.ReindexContacts(ctx)
			if err != nil {
				return nil, err
			}
			out := &struct {
				Body struct {
					Indexed int `json:"indexed"`
				}
			}{}
			out.Body.Indexed = n
			return out, nil
		})

	huma.Register(api, huma.Operation{OperationID: "ai-index-contact", Method: http.MethodPost, Path: "/contacts/{id}/ai-index",
		Summary: "(Re)build the semantic embedding for one contact", Tags: []string{"ai"}, DefaultStatus: http.StatusNoContent, Security: sec()},
		func(ctx context.Context, in *struct{ ContactIDPath }) (*struct{}, error) {
			if _, err := requirePermission(ctx, "ai.write"); err != nil {
				return nil, err
			}
			if err := d.aiEmbedEnabled(); err != nil {
				return nil, err
			}
			if err := d.AI.IndexContact(ctx, in.ID); err != nil {
				return nil, err
			}
			return nil, nil
		})

	// ---- Semantic search ----
	huma.Register(api, huma.Operation{OperationID: "ai-search", Method: http.MethodGet, Path: "/ai/search",
		Summary: "Semantic contact search (by meaning, not keywords)", Tags: []string{"ai"}, Security: sec()},
		func(ctx context.Context, in *struct {
			Q     string `query:"q"`
			Limit int    `query:"limit" default:"10"`
		}) (*struct{ Body []ai.SearchHit }, error) {
			if _, err := requirePermission(ctx, "ai.read"); err != nil {
				return nil, err
			}
			if err := d.aiEnabled(); err != nil {
				return nil, err
			}
			hits, err := d.AI.SemanticSearch(ctx, in.Q, in.Limit)
			if err != nil {
				return nil, err
			}
			return &struct{ Body []ai.SearchHit }{Body: hits}, nil
		})

	// ---- Donor score (rule-based; always available) ----
	huma.Register(api, huma.Operation{OperationID: "ai-donor-score", Method: http.MethodGet, Path: "/contacts/{id}/donor-score",
		Summary: "Donor RFM score (recency/frequency/monetary)", Tags: []string{"ai"}, Security: sec()},
		func(ctx context.Context, in *struct{ ContactIDPath }) (*struct{ Body ai.DonorScore }, error) {
			if _, err := requirePermission(ctx, "ai.read"); err != nil {
				return nil, err
			}
			ds, err := d.AI.DonorScore(ctx, in.ID)
			if err != nil {
				return nil, err
			}
			return &struct{ Body ai.DonorScore }{Body: *ds}, nil
		})

	// ---- Insights (LLM) ----
	huma.Register(api, huma.Operation{OperationID: "ai-insights", Method: http.MethodGet, Path: "/contacts/{id}/insights",
		Summary: "AI insights + recommended next action for a contact", Tags: []string{"ai"}, Security: sec()},
		func(ctx context.Context, in *struct{ ContactIDPath }) (*struct {
			Body struct {
				Insights string `json:"insights"`
			}
		}, error) {
			if _, err := requirePermission(ctx, "ai.read"); err != nil {
				return nil, err
			}
			if err := d.aiEnabled(); err != nil {
				return nil, err
			}
			text, err := d.AI.Insights(ctx, in.ID)
			if err != nil {
				return nil, err
			}
			out := &struct {
				Body struct {
					Insights string `json:"insights"`
				}
			}{}
			out.Body.Insights = text
			return out, nil
		})

	// ---- Draft email (LLM) ----
	huma.Register(api, huma.Operation{OperationID: "ai-draft-email", Method: http.MethodPost, Path: "/contacts/{id}/draft-email",
		Summary: "AI-draft a personalized email to a contact", Tags: []string{"ai"}, Security: sec()},
		func(ctx context.Context, in *struct {
			ContactIDPath
			Body struct {
				Instruction string `json:"instruction"`
			}
		}) (*struct{ Body ai.EmailDraft }, error) {
			if _, err := requirePermission(ctx, "ai.write"); err != nil {
				return nil, err
			}
			if err := d.aiEnabled(); err != nil {
				return nil, err
			}
			draft, err := d.AI.DraftEmail(ctx, in.ID, in.Body.Instruction)
			if err != nil {
				return nil, err
			}
			return &struct{ Body ai.EmailDraft }{Body: *draft}, nil
		})

	// ---- Ask your CRM (RAG) ----
	huma.Register(api, huma.Operation{OperationID: "ai-ask", Method: http.MethodPost, Path: "/ai/ask",
		Summary: "Ask a natural-language question about your CRM", Tags: []string{"ai"}, Security: sec()},
		func(ctx context.Context, in *struct {
			Body struct {
				Question  string `json:"question"`
				ContactID string `json:"contact_id,omitempty" doc:"Optional: scope the answer to a contact the user is viewing"`
			}
		}) (*struct{ Body ai.AskResult }, error) {
			if _, err := requirePermission(ctx, "ai.read"); err != nil {
				return nil, err
			}
			if err := d.aiEnabled(); err != nil {
				return nil, err
			}
			res, err := d.AI.Ask(ctx, in.Body.Question, in.Body.ContactID)
			if err != nil {
				return nil, err
			}
			return &struct{ Body ai.AskResult }{Body: *res}, nil
		})
}
