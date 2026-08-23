// Package ports defines the provider-neutral interfaces the rest of the
// application depends on. Business logic imports ONLY these interfaces — never a
// cloud SDK. Concrete implementations live in internal/platform/adapters/* and
// are selected at startup by configuration.
//
// The database is intentionally NOT abstracted here: we always run plain
// Postgres, so domain code uses a *pgxpool.Pool directly and adopters bring any
// Postgres backend (local, Fly Managed PG, Cloud SQL, RDS, self-hosted).
package ports

import (
	"context"
	"io"
	"time"
)

// BlobStore abstracts object storage: local filesystem/MinIO in dev, Tigris on
// Fly, GCS/S3 elsewhere.
type BlobStore interface {
	Put(ctx context.Context, key, contentType string, r io.Reader) error
	Get(ctx context.Context, key string) (io.ReadCloser, error)
	Delete(ctx context.Context, key string) error
	// SignedURL returns a time-limited URL for direct client access.
	SignedURL(ctx context.Context, key string, ttl time.Duration) (string, error)
}

// SecretStore abstracts secret retrieval: env/.env in dev, Fly secrets or a
// cloud Secret Manager in prod.
type SecretStore interface {
	Get(ctx context.Context, name string) (value string, ok bool)
}

// Email is a single outbound message.
type Email struct {
	From    string
	To      []string
	Subject string
	HTML    string
	Text    string
	Headers map[string]string
}

// Mailer sends email: MailHog in dev; Resend/Postmark/SES in prod.
type Mailer interface {
	Send(ctx context.Context, msg Email) error
}

// SmsSender sends SMS: log/no-op in dev; Twilio (or Telnyx/SNS) in prod.
type SmsSender interface {
	Send(ctx context.Context, to, body string) error
}

// PaymentIntentRequest starts a payment.
type PaymentIntentRequest struct {
	AmountCents int64
	Currency    string
	Description string
	Metadata    map[string]string
}

// PaymentIntentResult is the gateway's response.
type PaymentIntentResult struct {
	ID           string
	ClientSecret string
	Status       string
}

// PaymentProcessor abstracts payment gateways: Stripe (primary), iATS (legacy).
type PaymentProcessor interface {
	Name() string
	CreatePaymentIntent(ctx context.Context, req PaymentIntentRequest) (PaymentIntentResult, error)
}

// Enqueuer submits background jobs. Backed by River (in-Postgres) in every
// environment — no cloud-specific queue.
type Enqueuer interface {
	Enqueue(ctx context.Context, kind string, payload any) error
}

// Principal is an authenticated actor (staff user or constituent).
type Principal struct {
	SubjectID     string   // users.id or constituents.id
	Kind          string   // "staff" | "constituent"
	Email         string
	Roles         []string // role/template names
	Permissions   []string // resolved fine-grained grants
	ChapterScopes []string // chapter IDs this principal is scoped to; empty = all
	MFAVerified   bool
}

// AuthProvider verifies a bearer token/session and resolves the Principal.
type AuthProvider interface {
	Verify(ctx context.Context, bearerToken string) (*Principal, error)
}
