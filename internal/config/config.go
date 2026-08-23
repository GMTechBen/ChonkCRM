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

// Config is the fully-resolved application configuration.
type Config struct {
	Env  string // "local" | "staging" | "production"
	Port int

	DatabaseURL string

	// Adapter selection. Each defaults to the local implementation so the app
	// runs with zero cloud dependencies out of the box.
	BlobAdapter  string // "local" | "s3" | "gcs"
	MailAdapter  string // "smtp" | "resend" | "postmark" | "ses"
	SMSAdapter   string // "log" | "twilio"
	AuthAdapter  string // "local" | "oidc"
	PayAdapter   string // "stripe" | "iats"

	// Local adapter settings.
	BlobLocalDir string
	SMTPAddr     string // e.g. mailhog:1025
	MailFrom     string

	LogLevel string // "debug" | "info" | "warn" | "error"

	ShutdownGrace time.Duration
}

// Load reads configuration from the environment, applying sensible local
// defaults so `docker-compose up` works with no extra setup.
func Load() (Config, error) {
	c := Config{
		Env:           getenv("APP_ENV", "local"),
		Port:          getenvInt("PORT", 8080),
		DatabaseURL:   getenv("DATABASE_URL", "postgres://opencrm:opencrm@localhost:5432/opencrm?sslmode=disable"),
		BlobAdapter:   getenv("BLOB_ADAPTER", "local"),
		MailAdapter:   getenv("MAIL_ADAPTER", "smtp"),
		SMSAdapter:    getenv("SMS_ADAPTER", "log"),
		AuthAdapter:   getenv("AUTH_ADAPTER", "local"),
		PayAdapter:    getenv("PAY_ADAPTER", "stripe"),
		BlobLocalDir:  getenv("BLOB_LOCAL_DIR", "./.data/blobs"),
		SMTPAddr:      getenv("SMTP_ADDR", "localhost:1025"),
		MailFrom:      getenv("MAIL_FROM", "no-reply@opencrm.local"),
		LogLevel:      getenv("LOG_LEVEL", "info"),
		ShutdownGrace: getenvDuration("SHUTDOWN_GRACE", 15*time.Second),
	}
	if c.DatabaseURL == "" {
		return c, fmt.Errorf("DATABASE_URL is required")
	}
	return c, nil
}

func getenv(key, def string) string {
	if v := strings.TrimSpace(os.Getenv(key)); v != "" {
		return v
	}
	return def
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
