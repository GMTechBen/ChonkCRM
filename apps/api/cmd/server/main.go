// Command server is the Chonk HTTP API. It wires configuration, logging,
// provider adapters, and the Huma API, then serves with graceful shutdown.
package main

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"gitlab.com/gmtech1/chonk/internal/config"
	"gitlab.com/gmtech1/chonk/internal/httpapi"
	"gitlab.com/gmtech1/chonk/internal/observability"
	"gitlab.com/gmtech1/chonk/internal/platform"
)

func main() {
	if err := run(); err != nil {
		fmt.Fprintln(os.Stderr, "fatal:", err)
		os.Exit(1)
	}
}

func run() error {
	cfg, err := config.Load()
	if err != nil {
		return err
	}
	log := observability.NewLogger(cfg.LogLevel)

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	providers, err := platform.Build(ctx, cfg, log)
	if err != nil {
		return err
	}
	defer providers.Close()

	handler, _ := httpapi.New(httpapi.Deps{
		DB:          providers.DB,
		Log:         log,
		Blob:        providers.Blob,
		Auth:        providers.Auth,
		Provider:    providers.AuthProvider,
		APIKeys:     providers.APIKeys,
		Google:      providers.Google,
		Contacts:    providers.Contacts,
		Core:        providers.Core,
		Lists:       providers.Lists,
		Fundraising: providers.Fundraising,
		Public:      providers.Public,
		LiveGiving:  providers.LiveGiving,
		Auction:     providers.Auction,
		Constituent: providers.Constituent,
		Community:   providers.Community,
		Content:     providers.Content,
		Membership:  providers.Membership,
		Events:      providers.Events,
		Commerce:    providers.Commerce,
		GiftCards:   providers.GiftCards,
		Volunteer:   providers.Volunteer,
		Comms:       providers.Comms,
		Grants:      providers.Grants,
		Tasks:       providers.Tasks,
		Pledges:     providers.Pledges,
		Cases:       providers.Cases,
		Pipeline:    providers.Pipeline,
		Surveys:     providers.Surveys,
		Geo:         providers.Geo,
		Tiers:       providers.Tiers,
		Dashboards:  providers.Dashboards,
		Admin:       providers.Admin,
		AI:          providers.AI,
		Bus:         providers.Bus,
		SMS:         providers.SMS,
		Mail:        providers.Mail,
		MailFrom:    cfg.MailFrom,
		Connectors:  providers.Connectors,
		RecaptchaSecret: cfg.RecaptchaSecret,
		TurnstileSecret: cfg.TurnstileSecret,
		TurnstileSitekey: cfg.TurnstileSitekey,
		StripePublishableKey: cfg.StripePublishableKey,
		StripeWebhookSecret: cfg.StripeWebhookSecret,
		PaymentMode: cfg.PayAdapter,
		RateLimitPublicPerMin: cfg.RateLimitPublicPerMin,
		RateLimitAuthPerMin: cfg.RateLimitAuthPerMin,
		RateLimitLoginPer15Min: cfg.RateLimitLoginPer15Min,
		CORSOrigins: cfg.CORSOrigins,
	})

	srv := &http.Server{
		Addr:              fmt.Sprintf(":%d", cfg.Port),
		Handler:           handler,
		ReadHeaderTimeout: 10 * time.Second,
	}

	errCh := make(chan error, 1)
	go func() {
		log.Info("api listening", "addr", srv.Addr, "env", cfg.Env, "docs", "/docs")
		if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			errCh <- err
		}
	}()

	select {
	case err := <-errCh:
		return err
	case <-ctx.Done():
		log.Info("shutting down")
		shutdownCtx, cancel := context.WithTimeout(context.Background(), cfg.ShutdownGrace)
		defer cancel()
		return srv.Shutdown(shutdownCtx)
	}
}
