package httpapi

import (
	"context"
	"encoding/json"
	"log/slog"
	"net/http"
	"reflect"
	"strings"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"gitlab.com/gmtech1/opencrm/internal/platform/ports"
)

// auditFlag lets a handler that writes a precise Audit() entry suppress the
// coarse entry the middleware would otherwise write for the same request.
type auditFlag struct{ handled bool }
type auditFlagKey struct{}

// auditMiddleware records a coarse audit_log entry for every successful mutating
// request (non-GET/HEAD/OPTIONS, 2xx) — UNLESS a handler already wrote a precise
// entry via Audit() (tracked by the per-request auditFlag), avoiding duplicates.
func auditMiddleware(db *pgxpool.Pool, log *slog.Logger, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if isReadOnly(r.Method) {
			next.ServeHTTP(w, r)
			return
		}
		flag := &auditFlag{}
		r = r.WithContext(context.WithValue(r.Context(), auditFlagKey{}, flag))
		sw := &statusWriter{ResponseWriter: w, status: http.StatusOK}
		next.ServeHTTP(sw, r)
		if sw.status < 200 || sw.status >= 300 || flag.handled {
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

// Audit writes a precise audit entry from within a handler and marks the request
// as handled so the middleware skips its coarse fallback entry.
func Audit(ctx context.Context, db *pgxpool.Pool, action, entityType, entityID string, changes any) error {
	if f, ok := ctx.Value(auditFlagKey{}).(*auditFlag); ok {
		f.handled = true
	}
	return writeAudit(ctx, db, PrincipalFrom(ctx), action, entityType, entityID, changes)
}

// auditSkipFields are noisy/immutable fields excluded from change diffs.
var auditSkipFields = map[string]bool{"id": true, "created_at": true, "updated_at": true}

// jsonDiff compares two structs field-by-field (via their JSON shape) and returns
// a {field: {from, to}} map of what changed, or nil if nothing meaningful did.
func jsonDiff(before, after any) map[string]any {
	bb, err1 := json.Marshal(before)
	ab, err2 := json.Marshal(after)
	if err1 != nil || err2 != nil {
		return nil
	}
	var bm, am map[string]any
	if json.Unmarshal(bb, &bm) != nil || json.Unmarshal(ab, &am) != nil {
		return nil
	}
	diff := map[string]any{}
	seen := map[string]bool{}
	for k := range bm {
		seen[k] = true
	}
	for k := range am {
		seen[k] = true
	}
	for k := range seen {
		if auditSkipFields[k] {
			continue
		}
		if !reflect.DeepEqual(bm[k], am[k]) {
			diff[k] = map[string]any{"from": bm[k], "to": am[k]}
		}
	}
	if len(diff) == 0 {
		return nil
	}
	return diff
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

// entityFromPath maps a request path to an (entityType, entityID) for coarse
// auditing. /contacts/{id} -> ("contacts","{id}"); /contacts -> ("contacts","").
// A sub-resource path like /contacts/{id}/activities is attributed to the
// sub-resource ("activities",""), NOT the parent — otherwise logging an activity
// or adding a note would masquerade as the parent contact being created.
func entityFromPath(path string) (entityType, entityID string) {
	parts := strings.Split(strings.Trim(path, "/"), "/")
	if len(parts) == 0 || parts[0] == "" {
		return "unknown", ""
	}
	if len(parts) >= 3 {
		return parts[2], ""
	}
	entityType = parts[0]
	if len(parts) >= 2 {
		entityID = parts[1]
	}
	return entityType, entityID
}
