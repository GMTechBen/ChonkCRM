package httpapi

import (
	"context"
	"encoding/json"
	"log/slog"
	"net/http"
	"strings"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"gitlab.com/gmtech1/opencrm/internal/platform/ports"
)

// auditMiddleware records a coarse audit_log entry for every successful mutating
// request (non-GET/HEAD/OPTIONS, 2xx). Handlers may additionally call Audit()
// for precise before/after change records.
func auditMiddleware(db *pgxpool.Pool, log *slog.Logger, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if isReadOnly(r.Method) {
			next.ServeHTTP(w, r)
			return
		}
		sw := &statusWriter{ResponseWriter: w, status: http.StatusOK}
		next.ServeHTTP(sw, r)
		if sw.status < 200 || sw.status >= 300 {
			return
		}
		entityType, entityID := entityFromPath(r.URL.Path)
		go func(p *ports.Principal) {
			ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
			defer cancel()
			if err := writeAudit(ctx, db, p, actionFromMethod(r.Method), entityType, entityID, nil); err != nil {
				log.Warn("audit write failed", "err", err)
			}
		}(PrincipalFrom(r.Context()))
	})
}

// Audit writes a precise audit entry from within a handler.
func Audit(ctx context.Context, db *pgxpool.Pool, action, entityType, entityID string, changes any) error {
	return writeAudit(ctx, db, PrincipalFrom(ctx), action, entityType, entityID, changes)
}

func writeAudit(ctx context.Context, db *pgxpool.Pool, p *ports.Principal, action, entityType, entityID string, changes any) error {
	var actorID *string
	var actorKind *string
	if p != nil {
		actorID = &p.SubjectID
		actorKind = &p.Kind
	}
	var changesJSON []byte
	if changes != nil {
		changesJSON, _ = json.Marshal(changes)
	}
	_, err := db.Exec(ctx,
		`INSERT INTO audit_log (actor_id, actor_kind, action, entity_type, entity_id, changes)
		 VALUES ($1,$2,$3,$4,$5,$6)`,
		actorID, actorKind, action, entityType, entityID, changesJSON)
	return err
}

func isReadOnly(method string) bool {
	switch method {
	case http.MethodGet, http.MethodHead, http.MethodOptions:
		return true
	}
	return false
}

func actionFromMethod(method string) string {
	switch method {
	case http.MethodPost:
		return "create"
	case http.MethodPut, http.MethodPatch:
		return "update"
	case http.MethodDelete:
		return "delete"
	default:
		return strings.ToLower(method)
	}
}

// entityFromPath maps /contacts/{id} -> ("contacts","{id}"); /contacts -> ("contacts","").
func entityFromPath(path string) (entityType, entityID string) {
	parts := strings.Split(strings.Trim(path, "/"), "/")
	if len(parts) == 0 || parts[0] == "" {
		return "unknown", ""
	}
	entityType = parts[0]
	if len(parts) >= 2 {
		entityID = parts[1]
	}
	return entityType, entityID
}
