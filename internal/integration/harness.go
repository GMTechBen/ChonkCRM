//go:build integration

// Package integration holds cross-domain integration tests that need the full
// wired service graph. It lives in its own package (not testutil) so testutil
// stays domain-free and importable by any domain's own tests without an import
// cycle. Gated behind the `integration` build tag.
package integration

import (
	"testing"

	"github.com/jackc/pgx/v5/pgxpool"

	"gitlab.com/gmtech1/opencrm/internal/domain/cases"
	"gitlab.com/gmtech1/opencrm/internal/domain/commerce"
	"gitlab.com/gmtech1/opencrm/internal/domain/contact"
	"gitlab.com/gmtech1/opencrm/internal/domain/crmcore"
	"gitlab.com/gmtech1/opencrm/internal/domain/events"
	"gitlab.com/gmtech1/opencrm/internal/domain/fundraising"
	"gitlab.com/gmtech1/opencrm/internal/domain/geo"
	"gitlab.com/gmtech1/opencrm/internal/domain/giftcards"
	"gitlab.com/gmtech1/opencrm/internal/domain/lists"
	"gitlab.com/gmtech1/opencrm/internal/domain/membership"
	"gitlab.com/gmtech1/opencrm/internal/domain/pledges"
	"gitlab.com/gmtech1/opencrm/internal/domain/tasks"
	"gitlab.com/gmtech1/opencrm/internal/platform/adapters/payments"
	"gitlab.com/gmtech1/opencrm/internal/testutil"
)

type services struct {
	DB          *pgxpool.Pool
	Core        *crmcore.Service
	Contacts    *contact.Service
	ContactRepo *contact.Repo
	Fundraising *fundraising.Service
	GiftCards   *giftcards.Service
	Membership  *membership.Service
	Commerce    *commerce.Service
	Events      *events.Service
	Pledges     *pledges.Service
	Cases       *cases.Service
	Tasks       *tasks.Service
	Lists       *lists.Service
	Geo         *geo.Service
}

func newServices(t *testing.T) *services {
	t.Helper()
	pool := testutil.Pool(t)
	pay := payments.NewMock()
	core := crmcore.New(pool)
	contacts := contact.NewService(pool)
	fr := fundraising.NewService(pool, pay, core)
	return &services{
		DB: pool, Core: core, Contacts: contacts, ContactRepo: contact.NewRepo(pool),
		Fundraising: fr, GiftCards: giftcards.New(pool, pay),
		Membership: membership.New(pool, fr, core, contacts),
		Commerce:   commerce.New(pool, fr, contacts),
		Events:     events.New(pool, fr, core, contacts),
		Pledges:    pledges.New(pool, fr),
		Cases:      cases.New(pool), Tasks: tasks.New(pool), Lists: lists.New(pool), Geo: geo.New(pool),
	}
}
