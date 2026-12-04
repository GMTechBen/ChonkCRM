// Package platform assembles the concrete adapters selected by configuration and
// exposes them to the rest of the app as the neutral ports interfaces. This is
// the ONE place that knows which provider is in use; swapping providers is a
// config change here, never a change in domain code.
package platform

import (
	"context"
	"fmt"
	"log/slog"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/riverqueue/river"
	"github.com/riverqueue/river/riverdriver/riverpgxv5"

	"gitlab.com/gmtech1/chonk/internal/auth"
	"gitlab.com/gmtech1/chonk/internal/config"
	"gitlab.com/gmtech1/chonk/internal/domain/commerce"
	"gitlab.com/gmtech1/chonk/internal/domain/community"
	"gitlab.com/gmtech1/chonk/internal/domain/contact"
	"gitlab.com/gmtech1/chonk/internal/domain/content"
	"gitlab.com/gmtech1/chonk/internal/domain/admin"
	"gitlab.com/gmtech1/chonk/internal/domain/crmcore"
	"gitlab.com/gmtech1/chonk/internal/domain/dashboards"
	"gitlab.com/gmtech1/chonk/internal/domain/events"
	"gitlab.com/gmtech1/chonk/internal/domain/fundraising"
	"gitlab.com/gmtech1/chonk/internal/domain/geo"
	"gitlab.com/gmtech1/chonk/internal/domain/cases"
	"gitlab.com/gmtech1/chonk/internal/domain/grants"
	"gitlab.com/gmtech1/chonk/internal/domain/auction"
	"gitlab.com/gmtech1/chonk/internal/domain/lists"
	"gitlab.com/gmtech1/chonk/internal/domain/livegiving"
	"gitlab.com/gmtech1/chonk/internal/domain/pipeline"
	"gitlab.com/gmtech1/chonk/internal/domain/pledges"
	"gitlab.com/gmtech1/chonk/internal/domain/surveys"
	"gitlab.com/gmtech1/chonk/internal/domain/tasks"
	"gitlab.com/gmtech1/chonk/internal/domain/tiers"
	"gitlab.com/gmtech1/chonk/internal/domain/membership"
	"gitlab.com/gmtech1/chonk/internal/domain/publicgiving"
	"gitlab.com/gmtech1/chonk/internal/connectors"
	"gitlab.com/gmtech1/chonk/internal/domain/ai"
	"gitlab.com/gmtech1/chonk/internal/domain/comms"
	"gitlab.com/gmtech1/chonk/internal/domain/volunteer"
	"gitlab.com/gmtech1/chonk/internal/eventbus"
	"gitlab.com/gmtech1/chonk/internal/jobs"
	aiadapter "gitlab.com/gmtech1/chonk/internal/platform/adapters/ai"
	"gitlab.com/gmtech1/chonk/internal/platform/adapters/email"
	"gitlab.com/gmtech1/chonk/internal/platform/adapters/local"
	"gitlab.com/gmtech1/chonk/internal/domain/giftcards"
	"gitlab.com/gmtech1/chonk/internal/platform/adapters/payments"
	"gitlab.com/gmtech1/chonk/internal/platform/ports"
)

// Providers holds every resolved dependency for the app.
type Providers struct {
	DB           *pgxpool.Pool
	Blob         ports.BlobStore
	Secret       ports.SecretStore
	Mail         ports.Mailer
	SMS          ports.SmsSender
	Pay          ports.PaymentProcessor
	Log          *slog.Logger
	Auth         *auth.Service
	AuthProvider ports.AuthProvider
	APIKeys      *auth.APIKeyAuth
	Google       *auth.GoogleOAuth
	Contacts     *contact.Service
	Core         *crmcore.Service
	Lists        *lists.Service
	Fundraising  *fundraising.Service
	Public       *publicgiving.Service
	LiveGiving   *livegiving.Service
	Auction      *auction.Service
	Constituent  *auth.ConstituentAuth
	Community    *community.Service
	Content      *content.Service
	Membership   *membership.Service
	Events       *events.Service
	Commerce     *commerce.Service
	GiftCards    *giftcards.Service
	Volunteer    *volunteer.Service
	Comms        *comms.Service
	Grants       *grants.Service
	Tasks        *tasks.Service
	Pledges      *pledges.Service
	Cases        *cases.Service
	Pipeline     *pipeline.Service
	Surveys      *surveys.Service
	Geo          *geo.Service
	Tiers        *tiers.Service
	Dashboards   *dashboards.Service
	Admin        *admin.Service
	LLM          ports.LLM
	AI           *ai.Service
	Bus          *eventbus.Bus
	River        *river.Client[pgx.Tx]
	Connectors   *connectors.Service
}

// Build resolves adapters from config and opens the database pool. Only local
// adapters are wired today; cloud adapters slot in behind the same switch.
func Build(ctx context.Context, cfg config.Config, log *slog.Logger) (*Providers, error) {
	pool, err := pgxpool.New(ctx, cfg.DatabaseURL)
	if err != nil {
		return nil, fmt.Errorf("open db pool: %w", err)
	}

	p := &Providers{DB: pool, Secret: local.NewSecretStore(), Log: log}

	switch cfg.BlobAdapter {
	case "local":
		bs, err := local.NewBlobStore(cfg.BlobLocalDir)
		if err != nil {
			pool.Close()
			return nil, err
		}
		p.Blob = bs
	default:
		pool.Close()
		return nil, fmt.Errorf("unsupported BLOB_ADAPTER %q (cloud adapters land in later phases)", cfg.BlobAdapter)
	}

	switch cfg.MailAdapter {
	case "smtp":
		p.Mail = local.NewSMTPMailer(cfg.SMTPAddr, cfg.MailFrom)
	case "log":
		p.Mail = local.NewLogMailer(log)
	case "resend":
		if cfg.ResendAPIKey == "" {
			pool.Close()
			return nil, fmt.Errorf("MAIL_ADAPTER=resend requires RESEND_API_KEY")
		}
		p.Mail = email.NewResendMailer(cfg.ResendAPIKey, cfg.MailFrom)
	case "mailgun":
		if cfg.MailgunAPIKey == "" || cfg.MailgunDomain == "" {
			pool.Close()
			return nil, fmt.Errorf("MAIL_ADAPTER=mailgun requires MAILGUN_API_KEY and MAILGUN_DOMAIN")
		}
		p.Mail = email.NewMailgunMailer(cfg.MailgunAPIKey, cfg.MailgunDomain, cfg.MailFrom, cfg.MailgunBaseURL)
	default:
		pool.Close()
		return nil, fmt.Errorf("unsupported MAIL_ADAPTER %q", cfg.MailAdapter)
	}

	switch cfg.SMSAdapter {
	case "log":
		p.SMS = local.NewLogSMS(log)
	case "twilio":
		if cfg.TwilioAccountSID == "" || cfg.TwilioAuthToken == "" || cfg.TwilioFrom == "" {
			pool.Close()
			return nil, fmt.Errorf("SMS_ADAPTER=twilio requires TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_FROM")
		}
		p.SMS = local.NewTwilio(cfg.TwilioAccountSID, cfg.TwilioAuthToken, cfg.TwilioFrom)
	default:
		pool.Close()
		return nil, fmt.Errorf("unsupported SMS_ADAPTER %q", cfg.SMSAdapter)
	}

	switch cfg.PayAdapter {
	case "manual":
		p.Pay = payments.NewManual()
	case "mock":
		p.Pay = payments.NewMock()
	case "stripe":
		if cfg.StripeSecretKey == "" {
			pool.Close()
			return nil, fmt.Errorf("PAY_ADAPTER=stripe requires STRIPE_SECRET_KEY")
		}
		p.Pay = payments.NewStripe(cfg.StripeSecretKey)
	default:
		pool.Close()
		return nil, fmt.Errorf("unsupported PAY_ADAPTER %q", cfg.PayAdapter)
	}

	// Auth: JWT issuer + DB-backed principal resolution. AUTH_ADAPTER=oidc will
	// slot an external OIDC provider here in a later phase.
	repo := auth.NewRepo(pool)
	issuer := auth.NewTokenIssuer(cfg.JWTSecret, cfg.JWTTTL)
	p.Auth = auth.NewService(issuer, repo)
	p.AuthProvider = auth.NewProvider(issuer, repo)
	p.APIKeys = auth.NewAPIKeyAuth(pool)
	p.Google = auth.NewGoogleOAuth(cfg.GoogleClientID, cfg.GoogleClientSecret, cfg.AppBaseURL+"/auth/google/callback")

	// Domain services
	p.Contacts = contact.NewService(pool)
	p.Core = crmcore.New(pool)
	p.Lists = lists.New(pool)
	p.Fundraising = fundraising.NewService(pool, p.Pay, p.Core)
	p.Public = publicgiving.New(pool, p.Fundraising, p.Contacts)
	p.Constituent = auth.NewConstituentAuth(pool, issuer, p.Mail, cfg.PortalBaseURL, cfg.ConstituentRefreshTTL)
	p.Community = community.New(pool)
	p.Content = content.New(pool)
	p.Membership = membership.New(pool, p.Fundraising, p.Core, p.Contacts)
	p.Events = events.New(pool, p.Fundraising, p.Core, p.Contacts)
	p.Commerce = commerce.New(pool, p.Fundraising, p.Contacts)
	p.GiftCards = giftcards.New(pool, p.Pay)
	p.Volunteer = volunteer.New(pool, p.Core)
	p.Comms = comms.New(pool, p.Mail, p.SMS, p.Core, issuer, cfg.AppBaseURL)
	p.Grants = grants.New(pool)
	p.Tasks = tasks.New(pool)
	p.Pledges = pledges.New(pool, p.Fundraising)
	p.LiveGiving = livegiving.New(pool, p.Fundraising, p.Pledges, p.Contacts)
	p.Auction = auction.New(pool, p.Fundraising, p.Contacts, p.SMS, log)
	p.Cases = cases.New(pool)
	p.Pipeline = pipeline.New(pool)
	p.Surveys = surveys.New(pool)
	p.Geo = geo.New(pool)
	p.Tiers = tiers.New(pool, p.Lists, p.Membership)
	p.Dashboards = dashboards.New(pool)
	p.Admin = admin.New(pool)

	// AI layer. The LLM adapter is OpenAI-compatible and disabled when AI_BASE_URL
	// is unset (Enabled()=false), so the CRM runs identically with or without AI.
	// Embeddings are a separate, optional endpoint; when absent, semantic search
	// falls back to keyword search.
	p.LLM = aiadapter.New(aiadapter.Config{
		BaseURL:         cfg.AIBaseURL,
		APIKey:          cfg.AIAPIKey,
		AuthScheme:      cfg.AIAuthScheme,
		ChatModel:       cfg.AIChatModel,
		EmbedBaseURL:    cfg.AIEmbedBaseURL,
		EmbedAPIKey:     cfg.AIEmbedAPIKey,
		EmbedAuthScheme: cfg.AIEmbedAuthScheme,
		EmbedModel:      cfg.AIEmbedModel,
	})
	p.AI = ai.New(pool, p.LLM)

	// Insert-only River client for enqueuing jobs from the API; the event bus
	// fans events out to webhooks + automation.
	riverClient, err := river.NewClient(riverpgxv5.New(pool), &river.Config{})
	if err != nil {
		pool.Close()
		return nil, fmt.Errorf("river client: %w", err)
	}
	p.River = riverClient
	p.Bus = eventbus.New(pool, riverClient, log)
	p.Connectors = connectors.New(pool, p.Blob)

	// Wire event-lifecycle transactional emails now that the insert-capable River
	// client exists: registration confirmations + waitlist-promotion notices are
	// enqueued from the events domain and sent by the worker.
	p.Events.WithLifecycleEmails(
		jobs.EventEnqueuer{River: riverClient},
		jobs.NewEventConfirmation,
		jobs.NewEventWaitlistPromoted,
	)

	return p, nil
}

// Close releases resources.
func (p *Providers) Close() {
	if p.DB != nil {
		p.DB.Close()
	}
}
