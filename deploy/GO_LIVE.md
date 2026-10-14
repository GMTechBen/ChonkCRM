# Chonk — Go-Live Checklist

Running record of what must happen before Chonk handles **real money / real
members** in production. Cross things off as they land. Companion to
`DEPLOY.md` (how to deploy) and `CUTOVER.md` (CiviCRM migration + parity gate).

Status legend: ☐ todo · ◐ partial/stubbed · ☑ done

---

## 1. Payments / Stripe

Everything below is **stubbed and inert today** — no keys set, mock processor
in use, `/webhooks/stripe` returns 503. See `DEPLOY.md §5b` for the activation
commands.

- ☑ Stripe charge adapter (PaymentIntents via REST, no SDK) + real fee capture
  (`fee_cents` / `net_cents`).
- ☑ Webhook endpoint with `t=,v1=` signature verification (5-min tolerance);
  inert (503) until `STRIPE_WEBHOOK_SECRET` set, 400 on bad signature.
- ☑ Webhook events wired: `payment_intent.succeeded` / `payment_failed`,
  `charge.refunded`, `customer.subscription.updated` / `deleted`.
- ☑ Frontend Stripe Elements card entry, gated on `VITE_STRIPE_PUBLISHABLE_KEY`
  (falls back to mock when absent), on all four public forms.
- ☑ Subscription **adoption** columns preserved on migration
  (`processor_subscription_id` / `processor_customer_id`) so live Stripe subs
  charge uninterrupted — never recreated.
- ☐ **Live keys set** (`PAY_ADAPTER=stripe`, `STRIPE_SECRET_KEY`,
  `STRIPE_WEBHOOK_SECRET` on api+worker; `VITE_STRIPE_PUBLISHABLE_KEY` baked
  into the web build). Start in **test mode** first.
- ☐ Register the webhook in the Stripe dashboard →
  `https://chonk-api.fly.dev/webhooks/stripe`, copy signing secret.
- ☐ End-to-end test-mode smoke: one-time donation, membership join, paid event
  registration, store purchase → confirm payment + order rows flip to
  `completed` and fees land.

### ◐ Recurring on Stripe — NOT production-ready yet (important)
New recurring gifts are **Chonk-scheduled**, not Stripe-native subscriptions:
the first gift charges immediately, then a River periodic job (hourly,
`RecurringBillingArgs` → `ChargeDueRecurring`) re-charges the **stored token**
off-session on each due date.

- The card field returns a `pm_…` PaymentMethod that is **not attached to a
  Stripe Customer**. The first (on-session) charge succeeds, but an
  `off_session` re-bill of an unattached PaymentMethod will be **declined by
  Stripe**. One-time gifts, memberships, events, and store are unaffected.
- ☐ Before enabling Stripe for *recurring*: create/attach a Stripe Customer at
  first charge and store its id on the plan (the `processor_customer_id` column
  already exists), then have `ChargeDueRecurring` charge `customer` +
  `payment_method` off-session. (Adopted subs from CiviCRM already have both ids
  and are unaffected — they stay Stripe-native and the webhook syncs status.)
- Until then: run recurring on the **manual/mock** processor, or activate Stripe
  for one-time payments only.

### Webhook hardening (optional, before high volume)
- ◐ Handlers are idempotent by design (they set absolute status, so Stripe's
  at-least-once retries are safe). No event-id dedupe table — fine for now.
- ☐ Consider persisting `payments.processor_customer_id` on one-time charges too
  for easier reconciliation/refunds from the dashboard.

---

## 2. Security / auth
- ☑ Turnstile CAPTCHA on all external forms (donate, join, event, store,
  login, constituent register).
- ☑ Brute-force lockout + API-key expiry.
- ☑ Production JWT guard (API refuses to boot with a default/short
  `AUTH_JWT_SECRET` when `APP_ENV=production`).
- ☐ Set `APP_ENV=production` + a real 32-byte `AUTH_JWT_SECRET` on the live app.
- ☐ Rotate any secrets that touched a laptop/`.env` before real launch.
- ☐ Confirm `CORS_ORIGINS` is the final production web/portal domains only.
- ☐ Real Turnstile keys for the production domains (not the test keys).

## 3. Email / deliverability
- ◐ `MAIL_ADAPTER=log` today (receipts/statements are logged, not sent).
- ☐ Set a real mail provider (`MAIL_ADAPTER` + SMTP/provider secrets), verify
  SPF/DKIM, send a live receipt + a membership reminder end-to-end.

## 4. Data / migration
- ☑ Idempotent CiviCRM importer with `legacy_civi_id` + parity gate (red parity
  blocks cutover).
- ☐ Run the real import against the production CiviCRM dump; parity gate green.
- ☐ Verify adopted Stripe subscriptions kept their ids and still charge.
- ☐ Swap demo/bulk seed data out of the production DB (`source IN
  ('demo','bulkseed')`), or point at a clean DB.

## 5. Infra / ops
- ☑ API + worker on Fly, web + portal on Cloudflare Pages, Neon Postgres.
- ☑ Migrations auto-apply via Fly `release_command` (`goose up`).
- ☐ Neon: confirm plan/row limits for real volume (free tier = 1 GB/project).
- ☐ Backups: enable Neon PITR / scheduled dumps; test a restore.
- ☐ `BLOB_ADAPTER=local` → keep the Fly volume, or add an S3/R2 adapter
  (config-only swap) before scaling.
- ☐ Set up uptime + error alerting on the API.

## 6. Known product gaps (non-blocking, track for later)
- ☐ Event capacity is **per-event, not per-session** — a registration maps to
  one session or "all", but capacity isn't enforced per session. Add per-session
  caps if camps/classes need them.
- ☐ Live-fundraising P2–P4 roadmap items (see memory `live-fundraising`).

---

### Quick verify commands
```sh
# webhook inert (expect 503 until STRIPE_WEBHOOK_SECRET set)
curl -s -o /dev/null -w "%{http_code}\n" -XPOST https://chonk-api.fly.dev/webhooks/stripe
# api health
curl -s -o /dev/null -w "%{http_code}\n" https://chonk-api.fly.dev/public/config
```
