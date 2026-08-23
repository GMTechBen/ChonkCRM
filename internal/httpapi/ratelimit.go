package httpapi

import (
	"net"
	"net/http"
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
func publicRateLimit(rl *rateLimiter, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) {
		if len(req.URL.Path) >= 8 && req.URL.Path[:8] == "/public/" {
			if !rl.allow(clientIP(req), time.Now()) {
				http.Error(w, "rate limit exceeded", http.StatusTooManyRequests)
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
