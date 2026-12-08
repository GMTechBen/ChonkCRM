// Package httpapi builds the HTTP surface: a Huma v2 API over the stdlib
// net/http mux. Huma gives us OpenAPI 3.1 + request validation + generated docs
// for free, which directly serves the project's "REST API + Documentation" goal.
package httpapi

import (
	"context"
	"log/slog"
	"net/http"
	"time"

	"github.com/danielgtaylor/huma/v2"
	"github.com/danielgtaylor/huma/v2/adapters/humago"
	"github.com/jackc/pgx/v5/pgxpool"

	"gitlab.com/gmtech1/chonk/internal/auth"
	"gitlab.com/gmtech1/chonk/internal/domain/commerce"
	"gitlab.com/gmtech1/chonk/internal/domain/giftcards"
	"gitlab.com/gmtech1/chonk/internal/domain/community"
	"gitlab.com/gmtech1/chonk/internal/domain/contact"
	"gitlab.com/gmtech1/chonk/internal/domain/content"
	"gitlab.com/gmtech1/chonk/internal/domain/admin"
	"gitlab.com/gmtech1/chonk/internal/domain/crmcore"
	"gitlab.com/gmtech1/chonk/internal/domain/dashboards"
	"gitlab.com/gmtech1/chonk/internal/domain/events"
	"gitlab.com/gmtech1/chonk/internal/domain/fundraising"
	"gitlab.com/gmtech1/chonk/internal/domain/geo"
	"gitlab.com/gmtech1/chonk/internal/domain/lists"
	"gitlab.com/gmtech1/chonk/internal/domain/livegiving"
	"gitlab.com/gmtech1/chonk/internal/domain/membership"
	"gitlab.com/gmtech1/chonk/internal/domain/publicgiving"
	"gitlab.com/gmtech1/chonk/internal/connectors"
	"gitlab.com/gmtech1/chonk/internal/domain/ai"
	"gitlab.com/gmtech1/chonk/internal/domain/auction"
	"gitlab.com/gmtech1/chonk/internal/domain/comms"
	"gitlab.com/gmtech1/chonk/internal/domain/cases"
	"gitlab.com/gmtech1/chonk/internal/domain/grants"
	"gitlab.com/gmtech1/chonk/internal/domain/pipeline"
	"gitlab.com/gmtech1/chonk/internal/domain/pledges"
	"gitlab.com/gmtech1/chonk/internal/domain/surveys"
	"gitlab.com/gmtech1/chonk/internal/domain/tasks"
	"gitlab.com/gmtech1/chonk/internal/domain/tiers"
	"gitlab.com/gmtech1/chonk/internal/domain/volunteer"
	"gitlab.com/gmtech1/chonk/internal/eventbus"
	"gitlab.com/gmtech1/chonk/internal/platform/ports"
)

// Deps are the collaborators the HTTP layer needs.
type Deps struct {
	DB          *pgxpool.Pool
	Log         *slog.Logger
	Blob        ports.BlobStore
	Auth        *auth.Service
	Provider    ports.AuthProvider
	APIKeys     *auth.APIKeyAuth
	Google      *auth.GoogleOAuth
	Contacts    *contact.Service
	Core        *crmcore.Service
	Lists       *lists.Service
	Fundraising *fundraising.Service
	Public      *publicgiving.Service
	LiveGiving  *livegiving.Service
	Auction     *auction.Service
	Live        *liveHub // set inside New; drives SSE + LISTEN/NOTIFY fan-out
	Constituent *auth.ConstituentAuth
	Community   *community.Service
	Content     *content.Service
	Membership  *membership.Service
	Events      *events.Service
	Commerce    *commerce.Service
	GiftCards   *giftcards.Service
	Volunteer   *volunteer.Service
	Comms       *comms.Service
	Grants      *grants.Service
	Tasks       *tasks.Service
	Pledges     *pledges.Service
	Cases       *cases.Service
	Pipeline    *pipeline.Service
	Surveys     *surveys.Service
	Geo         *geo.Service
	Tiers       *tiers.Service
	Dashboards  *dashboards.Service
	Admin       *admin.Service
	AI          *ai.Service
	Bus         *eventbus.Bus
	SMS         ports.SmsSender
	Mail        ports.Mailer
	MailFrom    string
	Connectors  *connectors.Service
	RecaptchaSecret string
	TurnstileSecret string
	TurnstileSitekey string
	StripePublishableKey string
	StripeWebhookSecret string
	// PaymentMode is the configured payment processor ("stripe" | "mock" | "manual").
	// Surfaced via /public/config so the checkout UI knows whether it can take a
	// (real or simulated) card payment without a Stripe publishable key.
	PaymentMode string
	// Per-IP rate limits (0 = use the built-in default). Configurable so CI/e2e,
	// which drives many requests from one IP, can relax them.
	RateLimitPublicPerMin  int
	RateLimitAuthPerMin    int
	RateLimitLoginPer15Min int
	CORSOrigins []string

	// loginLimiter throttles constituent login attempts per email (set in New).
	loginLimiter *rateLimiter
}

// New builds the http.Handler and the Huma API. Route groups per domain module
// register themselves against the returned huma.API in later phases.
//
// Middleware order (outermost first): request logging → auth (resolve
// principal) → audit (record mutations) → Huma mux.
func New(d Deps) (http.Handler, huma.API) {
	mux := http.NewServeMux()

	// Per-email login throttle: 8 attempts / 15 min (configurable). Blunts credential
	// stuffing against a single account even from rotating IPs. Captured by the login route.
	d.loginLimiter = newRateLimiter(orDefault(d.RateLimitLoginPer15Min, 8), 15*time.Minute)

	// Real-time hub for live fundraising displays. Created here so it can both
	// mount a raw SSE handler on the mux (Huma can't stream) and be referenced by
	// the record-gift route to fan out updates.
	if d.LiveGiving != nil {
		d.Live = newLiveHub(d.DB, d.Log, d.LiveGiving)
	}

	cfg := huma.DefaultConfig("Chonk API", "0.1.0")
	cfg.Info.Description = "Modern, open-source CRM — API-first, AI-agent-accessible. " +
		"Interactive docs at /docs, OpenAPI spec at /openapi.json."
	// Declare the bearer security scheme so /docs offers an Authorize button.
	cfg.Components.SecuritySchemes = map[string]*huma.SecurityScheme{
		"bearer": {Type: "http", Scheme: "bearer", BearerFormat: "JWT"},
	}
	api := humago.New(mux, cfg)

	registerHealth(api, d)
	registerAuth(api, d)
	registerContacts(api, d)
	registerPrivacy(api, d)
	registerEngagement(api, d)
	registerLists(api, d)
	registerDedupe(api, d)
	registerFundraising(api, d)
	registerDonationPages(api, d)
	registerMemberships(api, d)
	registerEvents(api, d)
	registerCommerce(api, d)
	registerGiftCards(api, d)
	registerVolunteer(api, d)
	registerPlatform(api, d)
	registerComms(api, d)
	registerGrants(api, d)
	registerTasks(api, d)
	registerPledges(api, d)
	registerCases(api, d)
	registerPipeline(api, d)
	registerSurveys(api, d)
	registerGeo(api, d)
	registerAutomations(api, d)
	registerTiers(api, d)
	registerDashboard(api, d)
	registerSettings(api, d)
	registerAI(api, d)
	registerAdmin(api, d)
	registerPortal(api, d)
	registerPublic(api, d)
	registerAccess(api, d)
	registerContent(api, d)
	registerBadges(api, d)
	if d.Blob != nil {
		// Raw handlers (Huma is JSON-only): staff image upload + public blob serving.
		mux.HandleFunc("POST /uploads", uploadHandler(d))
		mux.HandleFunc("GET /public/blobs/{key...}", serveBlobHandler(d))
	}
	if d.Auction != nil {
		registerAuction(api, d)
	}
	if d.LiveGiving != nil {
		registerLiveGiving(api, d)
		// Raw SSE stream for gala displays (Huma handlers can't stream). Path lives
		// under /public/* so corsMiddleware applies the wildcard origin.
		mux.HandleFunc("GET /public/live/moments/{slug}/stream", d.Live.serveSSE)
		// Inbound text-to-give SMS (provider posts form-encoded), mounted raw.
		mux.HandleFunc("POST /public/sms/inbound", smsInboundHandler(d))
		// Dedicated LISTEN/NOTIFY consumer for the process lifetime.
		go d.Live.listen(context.Background())
	}

	// Inbound Stripe webhooks — raw handler so the signature covers the exact body
	// bytes. Inert (503) until STRIPE_WEBHOOK_SECRET is configured.
	mux.HandleFunc("POST /webhooks/stripe", stripeWebhookHandler(d))

	var handler http.Handler = mux
	handler = auditMiddleware(d.DB, d.Log, handler)
	handler = authMiddleware(d.Provider, d.APIKeys, handler)
	handler = liveRateLimit(newRateLimiter(600, time.Minute), handler) // generous for gala venues (shared NAT)
	handler = authRateLimit(newRateLimiter(orDefault(d.RateLimitAuthPerMin, 20), time.Minute), handler)  // ceiling on /public/auth/*
	handler = publicRateLimit(newRateLimiter(orDefault(d.RateLimitPublicPerMin, 30), time.Minute), handler)
	handler = corsMiddleware(d.CORSOrigins, handler)
	handler = withRequestLogging(d.Log, handler)
	handler = securityHeaders(handler) // outermost: applies to every response, including errors
	return handler, api
}

// withRequestLogging is a minimal access log. Auth, RBAC, and audit middleware
// layer on in the auth phase.
func withRequestLogging(log *slog.Logger, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		start := time.Now()
		sw := &statusWriter{ResponseWriter: w, status: http.StatusOK}
		next.ServeHTTP(sw, r)
		log.Info("http",
			"method", r.Method,
			"path", r.URL.Path,
			"status", sw.status,
			"dur_ms", time.Since(start).Milliseconds(),
		)
	})
}

type statusWriter struct {
	http.ResponseWriter
	status int
}

func (s *statusWriter) WriteHeader(code int) {
	s.status = code
	s.ResponseWriter.WriteHeader(code)
}

// Flush passes through to the underlying writer so streaming responses (SSE for
// live fundraising displays) can flush past this wrapper.
func (s *statusWriter) Flush() {
	if f, ok := s.ResponseWriter.(http.Flusher); ok {
		f.Flush()
	}
}
