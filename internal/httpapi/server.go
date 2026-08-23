// Package httpapi builds the HTTP surface: a Huma v2 API over the stdlib
// net/http mux. Huma gives us OpenAPI 3.1 + request validation + generated docs
// for free, which directly serves the project's "REST API + Documentation" goal.
package httpapi

import (
	"log/slog"
	"net/http"
	"time"

	"github.com/danielgtaylor/huma/v2"
	"github.com/danielgtaylor/huma/v2/adapters/humago"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Deps are the collaborators the HTTP layer needs.
type Deps struct {
	DB  *pgxpool.Pool
	Log *slog.Logger
}

// New builds the http.Handler and the Huma API. Route groups per domain module
// register themselves against the returned huma.API in later phases.
func New(d Deps) (http.Handler, huma.API) {
	mux := http.NewServeMux()

	cfg := huma.DefaultConfig("OpenCRM API", "0.1.0")
	cfg.Info.Description = "Modern, open-source CRM — API-first, AI-agent-accessible. " +
		"Interactive docs at /docs, OpenAPI spec at /openapi.json."
	api := humago.New(mux, cfg)

	registerHealth(api, d)

	return withRequestLogging(d.Log, mux), api
}

// withRequestLogging is a minimal access log. Auth, RBAC, and audit middleware
// layer on in the auth phase.
func withRequestLogging(log *slog.Logger, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		start := time.Now()
		sw := &statusWriter{ResponseWriter: w, status: http.StatusOK}
		next.ServeHTTP(sw, r)
		log.Info("http",
			"method", r.Method,
			"path", r.URL.Path,
			"status", sw.status,
			"dur_ms", time.Since(start).Milliseconds(),
		)
	})
}

type statusWriter struct {
	http.ResponseWriter
	status int
}

func (s *statusWriter) WriteHeader(code int) {
	s.status = code
	s.ResponseWriter.WriteHeader(code)
}
