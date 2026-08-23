package httpapi

import (
	"context"
	"net/http"

	"gitlab.com/gmtech1/opencrm/internal/auth"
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

// authMiddleware resolves a bearer JWT or an X-API-Key into a Principal and
// stores it on the request context. Invalid/missing credentials pass through as
// anonymous; operations enforce their own requirements via requirePermission.
func authMiddleware(provider ports.AuthProvider, apiKeys *auth.APIKeyAuth, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		ctx := r.Context()
		if k := r.Header.Get("X-API-Key"); k != "" && apiKeys != nil {
			if p, err := apiKeys.Verify(ctx, k); err == nil {
				r = r.WithContext(WithPrincipal(ctx, p))
			}
		} else if h := r.Header.Get("Authorization"); h != "" {
			if p, err := provider.Verify(ctx, h); err == nil {
				r = r.WithContext(WithPrincipal(ctx, p))
			}
		}
		next.ServeHTTP(w, r)
	})
}
