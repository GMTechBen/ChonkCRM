package httpapi

import "net/http"

// securityHeaders sets baseline hardening headers on every response. This is a
// JSON API (plus the /docs OpenAPI explorer), so we deliberately do NOT set a
// Content-Security-Policy here — a strict CSP would break the Scalar/Stoplight
// docs UI, and CSP properly belongs on the Cloudflare Pages frontends that
// actually render HTML. These headers are cheap, universally safe, and apply to
// error responses too since they run outermost.
//
//   - Strict-Transport-Security: force HTTPS for two years (browsers ignore it
//     over plain http, so it's harmless in local dev).
//   - X-Content-Type-Options: stop MIME sniffing.
//   - X-Frame-Options: the API is never meant to be framed.
//   - Referrer-Policy: don't leak full URLs (which can carry ids) cross-origin.
//
// We intentionally skip Cross-Origin-Resource-Policy: the public blob endpoint
// serves images meant to be loaded cross-origin (embed SDK, Hugo site) via
// <img>, which a same-site CORP would break.
func securityHeaders(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h := w.Header()
		h.Set("Strict-Transport-Security", "max-age=63072000; includeSubDomains")
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("X-Frame-Options", "DENY")
		h.Set("Referrer-Policy", "strict-origin-when-cross-origin")
		next.ServeHTTP(w, r)
	})
}
