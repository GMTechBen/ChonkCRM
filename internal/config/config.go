// Package config loads application configuration from the environment. Every
// deployment target (local docker-compose, Fly, GCP, AWS, bare metal) is
// configured the same way — through env vars — so nothing is provider-specific.
package config

import (
	"fmt"
	"os"
	"strconv"
	"strings"
	"time"
)

// defaultJWTSecret is the insecure fallback used for local dev only. Load()
// refuses to boot with this (or any too-short secret) when APP_ENV=production,
// so a misconfigured deploy fails fast instead of signing forgeable tokens.
const defaultJWTSecret = "dev-insecure-change-me"

// Config is the fully-resolved application configuration.
type Config struct {
	Env  string // "local" | "staging" | "production"
	Port int

	DatabaseURL string

	// Adapter selection. Each defaults to the local implementation so the app
	// runs with zero cloud dependencies out of the box.
	BlobAdapter string // "local" | "s3" | "gcs"
	MailAdapter string // "smtp" | "mailgun" | "resend" | "log"
	SMSAdapter  string // "log" | "twilio"
	AuthAdapter string // "local" | "oidc"
	PayAdapter  string // "stripe" | "iats"

	// Local adapter settings.
	BlobLocalDir string
	SMTPAddr     string // e.g. mailhog:1025
	MailFrom     string
	ResendAPIKey string // required when MAIL_ADAPTER=resend

	MailgunAPIKey  string // required when MAIL_ADAPTER=mailgun
	MailgunDomain  string // Mailgun sending domain, e.g. mg.chonkcrm.com
	MailgunBaseURL string // optional; set to https://api.eu.mailgun.net/v3 for EU accounts

	LogLevel string // "debug" | "info" | "warn" | "error"

	// Auth
	AppBaseURL            string        // public base URL (for OAuth redirects)
	PortalBaseURL         string        // constituent portal SPA base URL (for email links)
	JWTSecret             string        // HS256 signing secret
	JWTTTL                time.Duration // access token lifetime
	ConstituentRefreshTTL time.Duration // constituent refresh-token lifetime
	GoogleClientID        string
	GoogleClientSecret    string

	StripeSecretKey      string
	StripePublishableKey string // served to the portal/public frontend to render Stripe Elements (safe to expose)
	StripeWebhookSecret  string // verifies inbound Stripe webhooks (empty = webhook endpoint inert)
	RecaptchaSecret     string

	// Cloudflare Turnstile CAPTCHA for public forms. Secret verifies tokens
	// server-side; sitekey is served to the frontend to render the widget. Empty =
	// disabled (pass-through) for local dev.
	TurnstileSecret  string
	TurnstileSitekey string

	// Twilio SMS (SMS_ADAPTER=twilio) — text-to-give confirmations + outbid alerts.
	TwilioAccountSID string
	TwilioAuthToken  string
	TwilioFrom       string

	// AI layer. Any OpenAI-compatible endpoint (OpenAI, Azure, Together, Groq,
	// GMTech, Ollama/vLLM self-host). When AIBaseURL is empty the LLM adapter
	// reports Enabled()=false and LLM features return 503 — the CRM runs fully
	// without it. AuthScheme is "Bearer" for most, "Api-Key" for GMTech.
	AIBaseURL    string
	AIAPIKey     string
	AIAuthScheme string
	AIChatModel  string

	// Embeddings are a SEPARATE endpoint (not every chat provider serves them —
	// e.g. GMTech is chat-only). Leave AIEmbedBaseURL empty to disable embeddings;
	// semantic search then falls back to keyword search. Key/scheme default to the
	// chat endpoint's when unset.
	AIEmbedBaseURL    string
	AIEmbedAPIKey     string
	AIEmbedAuthScheme string
	AIEmbedModel      string

	CORSOrigins []string // allowed browser origins for the SPA

	// Per-IP rate limits (fixed-window). Defaults are strict for prod; raise them
	// (e.g. in CI/e2e, which drives many requests from one IP) to avoid 429s.
	RateLimitPublicPerMin   int // general /public/ GETs
	RateLimitAuthPerMin     int // /public/auth/* (constituent register/login)
	RateLimitLoginPer15Min  int // staff password login, per email

	ShutdownGrace time.Duration
}

// Load reads configuration from the environment, applying sensible local
// defaults so `docker-compose up` works with no extra setup.
func Load() (Config, error) {
	c := Config{
		Env:                   getenv("APP_ENV", "local"),
		Port:                  getenvInt("PORT", 8080),
		DatabaseURL:           getenv("DATABASE_URL", "postgres://chonk:chonk@localhost:5432/chonk?sslmode=disable"),
		BlobAdapter:           getenv("BLOB_ADAPTER", "local"),
		MailAdapter:           getenv("MAIL_ADAPTER", "smtp"),
		SMSAdapter:            getenv("SMS_ADAPTER", "log"),
		AuthAdapter:           getenv("AUTH_ADAPTER", "local"),
		PayAdapter:            getenv("PAY_ADAPTER", "manual"),
		RateLimitPublicPerMin:  getenvInt("RATE_LIMIT_PUBLIC_PER_MIN", 30),
		RateLimitAuthPerMin:    getenvInt("RATE_LIMIT_AUTH_PER_MIN", 20),
		RateLimitLoginPer15Min: getenvInt("RATE_LIMIT_LOGIN_PER_15MIN", 8),
		BlobLocalDir:          getenv("BLOB_LOCAL_DIR", "./.data/blobs"),
		SMTPAddr:              getenv("SMTP_ADDR", "localhost:1025"),
		MailFrom:              getenv("MAIL_FROM", "no-reply@chonk.local"),
		ResendAPIKey:          getenv("RESEND_API_KEY", ""),
		MailgunAPIKey:         getenv("MAILGUN_API_KEY", ""),
		MailgunDomain:         getenv("MAILGUN_DOMAIN", ""),
		MailgunBaseURL:        getenv("MAILGUN_BASE_URL", ""),
		LogLevel:              getenv("LOG_LEVEL", "info"),
		AppBaseURL:            getenv("APP_BASE_URL", "http://localhost:8080"),
		PortalBaseURL:         getenv("PORTAL_BASE_URL", "http://localhost:5174"),
		JWTSecret:             getenv("AUTH_JWT_SECRET", defaultJWTSecret),
		JWTTTL:                getenvDuration("AUTH_JWT_TTL", 12*time.Hour),
		ConstituentRefreshTTL: getenvDuration("CONSTITUENT_REFRESH_TTL", 720*time.Hour), // 30 days
		GoogleClientID:        getenv("GOOGLE_CLIENT_ID", ""),
		GoogleClientSecret:    getenv("GOOGLE_CLIENT_SECRET", ""),
		StripeSecretKey:       getenv("STRIPE_SECRET_KEY", ""),
		StripePublishableKey:  getenv("STRIPE_PUBLISHABLE_KEY", ""),
		StripeWebhookSecret:   getenv("STRIPE_WEBHOOK_SECRET", ""),
		RecaptchaSecret:       getenv("RECAPTCHA_SECRET", ""),
		TwilioAccountSID:      getenv("TWILIO_ACCOUNT_SID", ""),
		TwilioAuthToken:       getenv("TWILIO_AUTH_TOKEN", ""),
		TwilioFrom:            getenv("TWILIO_FROM", ""),
		TurnstileSecret:       getenv("TURNSTILE_SECRET", ""),
		TurnstileSitekey:      getenv("TURNSTILE_SITEKEY", ""),
		AIBaseURL:             getenv("AI_BASE_URL", ""),
		AIAPIKey:              getenv("AI_API_KEY", ""),
		AIAuthScheme:          getenv("AI_AUTH_SCHEME", "Bearer"),
		AIChatModel:           getenv("AI_CHAT_MODEL", "gpt-4o-mini"),
		AIEmbedBaseURL:        getenv("AI_EMBED_BASE_URL", ""),
		AIEmbedAPIKey:         getenv("AI_EMBED_API_KEY", ""),
		AIEmbedAuthScheme:     getenv("AI_EMBED_AUTH_SCHEME", ""),
		AIEmbedModel:          getenv("AI_EMBED_MODEL", "text-embedding-3-small"),
		CORSOrigins:           splitCSV(getenv("CORS_ORIGINS", "http://localhost:5173")),
		ShutdownGrace:         getenvDuration("SHUTDOWN_GRACE", 15*time.Second),
	}
	if c.DatabaseURL == "" {
		return c, fmt.Errorf("DATABASE_URL is required")
	}
	// Fail fast on insecure production config rather than silently signing
	// forgeable JWTs. Only enforced for production so local/staging stays easy.
	if c.Env == "production" {
		if c.JWTSecret == defaultJWTSecret || len(c.JWTSecret) < 16 {
			return c, fmt.Errorf("AUTH_JWT_SECRET must be set to a strong value (>=16 chars) when APP_ENV=production")
		}
	}
	return c, nil
}

func getenv(key, def string) string {
	if v := strings.TrimSpace(os.Getenv(key)); v != "" {
		return v
	}
	return def
}

func splitCSV(s string) []string {
	var out []string
	for _, p := range strings.Split(s, ",") {
		if p = strings.TrimSpace(p); p != "" {
			out = append(out, p)
		}
	}
	return out
}

func getenvInt(key string, def int) int {
	if v := os.Getenv(key); v != "" {
		if n, err := strconv.Atoi(v); err == nil {
			return n
		}
	}
	return def
}

func getenvDuration(key string, def time.Duration) time.Duration {
	if v := os.Getenv(key); v != "" {
		if d, err := time.ParseDuration(v); err == nil {
			return d
		}
	}
	return def
}
