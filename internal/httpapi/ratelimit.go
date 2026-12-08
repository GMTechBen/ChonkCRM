package httpapi

import (
	"net"
	"net/http"
	"strings"
	"sync"
	"time"
)

// rateLimiter is a minimal fixed-window per-IP limiter guarding the public,
// unauthenticated endpoints. Deep rate limiting lands in the platform-hardening
// phase; this stops obvious abuse of /public/*.
type rateLimiter struct {
	mu       sync.Mutex
	windows  map[string]*window
	limit    int
	interval time.Duration
}

type window struct {
	count int
	reset time.Time
}

// orDefault returns v when it's a positive limit, else the built-in default.
func orDefault(v, def int) int {
	if v > 0 {
		return v
	}
	return def
}

func newRateLimiter(limit int, interval time.Duration) *rateLimiter {
	return &rateLimiter{windows: map[string]*window{}, limit: limit, interval: interval}
}

func (r *rateLimiter) allow(key string, now time.Time) bool {
	r.mu.Lock()
	defer r.mu.Unlock()
	w, ok := r.windows[key]
	if !ok || now.After(w.reset) {
		r.windows[key] = &window{count: 1, reset: now.Add(r.interval)}
		return true
	}
	if w.count >= r.limit {
		return false
	}
	w.count++
	return true
}

// publicRateLimit applies the limiter to /public/ paths only.
// isLivePath matches the live-fundraising public surface (display snapshot/stream,
// mobile give, inbound SMS). A packed gala venue shares one NAT IP and everyone
// gives during the same "ask", so these get a separate, generous limiter instead
// of the strict 30/min general public limit.
func isLivePath(p string) bool {
	return strings.HasPrefix(p, "/public/live/") || strings.HasPrefix(p, "/public/sms/")
}

func publicRateLimit(rl *rateLimiter, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) {
		if strings.HasPrefix(req.URL.Path, "/public/") && !isLivePath(req.URL.Path) {
			if !rl.allow(clientIP(req), time.Now()) {
				http.Error(w, "rate limit exceeded", http.StatusTooManyRequests)
				return
			}
		}
		next.ServeHTTP(w, req)
	})
}

// liveRateLimit guards the live-fundraising paths with a high per-IP ceiling so a
// full venue behind one NAT isn't throttled mid-gala, while still bounding abuse.
func liveRateLimit(rl *rateLimiter, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) {
		if isLivePath(req.URL.Path) {
			if !rl.allow(clientIP(req), time.Now()) {
				http.Error(w, "rate limit exceeded", http.StatusTooManyRequests)
				return
			}
		}
		next.ServeHTTP(w, req)
	})
}

// isAuthPath matches every credential-bearing auth surface: the constituent
// (portal) auth endpoints AND the staff login + MFA verify. These are
// credential-stuffing / email-abuse targets, so they get a tighter per-IP ceiling
// than the general /public/ limit. Scoped to the exact staff paths (not all
// /auth/*) so routine authed calls like /me aren't throttled.
func isAuthPath(p string) bool {
	return strings.HasPrefix(p, "/public/auth/") ||
		p == "/auth/login" || strings.HasPrefix(p, "/auth/mfa/")
}

// authRateLimit applies a strict per-IP limiter to /public/auth/* on top of the
// general public limiter. The per-email login throttle (handler-level, in the
// login route) complements this to blunt distributed/NAT'd brute force.
func authRateLimit(rl *rateLimiter, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) {
		if isAuthPath(req.URL.Path) {
			if !rl.allow("auth:"+clientIP(req), time.Now()) {
				http.Error(w, "too many requests — please wait a minute", http.StatusTooManyRequests)
				return
			}
		}
		next.ServeHTTP(w, req)
	})
}

func clientIP(r *http.Request) string {
	if xff := r.Header.Get("X-Forwarded-For"); xff != "" {
		if i := indexByte(xff, ','); i >= 0 {
			return trim(xff[:i])
		}
		return trim(xff)
	}
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		return r.RemoteAddr
	}
	return host
}

func indexByte(s string, b byte) int {
	for i := 0; i < len(s); i++ {
		if s[i] == b {
			return i
		}
	}
	return -1
}

func trim(s string) string {
	for len(s) > 0 && s[0] == ' ' {
		s = s[1:]
	}
	for len(s) > 0 && s[len(s)-1] == ' ' {
		s = s[:len(s)-1]
	}
	return s
}
