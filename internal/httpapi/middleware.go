package httpapi

import (
	"context"
	"net/http"

	"gitlab.com/gmtech1/opencrm/internal/platform/ports"
)

type ctxKey int

const principalKey ctxKey = iota

// WithPrincipal stores the authenticated principal on the context.
func WithPrincipal(ctx context.Context, p *ports.Principal) context.Context {
	return context.WithValue(ctx, principalKey, p)
}

// PrincipalFrom returns the principal, or nil if unauthenticated.
func PrincipalFrom(ctx context.Context) *ports.Principal {
	p, _ := ctx.Value(principalKey).(*ports.Principal)
	return p
}

// authMiddleware resolves a bearer token into a Principal and stores it on the
// request context. Invalid/missing tokens are allowed through as anonymous;
// individual operations enforce their own requirements via requirePermission.
func authMiddleware(provider ports.AuthProvider, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if h := r.Header.Get("Authorization"); h != "" {
			if p, err := provider.Verify(r.Context(), h); err == nil {
				r = r.WithContext(WithPrincipal(r.Context(), p))
			}
		}
		next.ServeHTTP(w, r)
	})
}
