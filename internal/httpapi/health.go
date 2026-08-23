package httpapi

import (
	"context"
	"net/http"
	"time"

	"github.com/danielgtaylor/huma/v2"
)

// HealthOutput is the response body for liveness/readiness checks.
type HealthOutput struct {
	Body struct {
		Status string `json:"status" example:"ok" doc:"Overall status"`
		DB     string `json:"db,omitempty" doc:"Database connectivity (readiness only)"`
	}
}

func registerHealth(api huma.API, d Deps) {
	// Liveness: process is up.
	huma.Register(api, huma.Operation{
		OperationID: "healthz",
		Method:      http.MethodGet,
		Path:        "/healthz",
		Summary:     "Liveness probe",
		Tags:        []string{"system"},
	}, func(_ context.Context, _ *struct{}) (*HealthOutput, error) {
		out := &HealthOutput{}
		out.Body.Status = "ok"
		return out, nil
	})

	// Readiness: dependencies (DB) are reachable.
	huma.Register(api, huma.Operation{
		OperationID: "readyz",
		Method:      http.MethodGet,
		Path:        "/readyz",
		Summary:     "Readiness probe",
		Tags:        []string{"system"},
	}, func(ctx context.Context, _ *struct{}) (*HealthOutput, error) {
		ctx, cancel := context.WithTimeout(ctx, 2*time.Second)
		defer cancel()
		out := &HealthOutput{}
		if err := d.DB.Ping(ctx); err != nil {
			out.Body.Status = "degraded"
			out.Body.DB = "unreachable"
			return out, huma.Error503ServiceUnavailable("database unreachable", err)
		}
		out.Body.Status = "ok"
		out.Body.DB = "ok"
		return out, nil
	})
}
