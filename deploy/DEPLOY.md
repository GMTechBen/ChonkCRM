# Deploying Chonk (dev/testing) — Fly.io + Cloudflare Pages

Cheapest, simplest, no-lock-in target for getting a testable instance online:

- **API + worker** → Fly.io (runs `deploy/Dockerfile`; API scales to zero when idle).
- **Postgres** → Fly Postgres (or Supabase free tier — it's just Postgres).
- **Frontends** (`apps/web`, `apps/portal`) → Cloudflare Pages (free static hosting).
- **Blob storage** → a Fly volume (the local adapter; images persist across restarts).
- **CAPTCHA** → Cloudflare Turnstile (set the secret/sitekey once the domain exists).

Everything is Docker + Postgres + static assets, so moving to GCP/AWS later is a
re-point, not a rewrite.

## 0. Prerequisites (one time, local)
```sh
brew install flyctl            # or: curl -L https://fly.io/install.sh | sh
flyctl auth signup             # or: flyctl auth login
npm i -g wrangler              # Cloudflare Pages CLI (or use npx)
```

## 1. Postgres
```sh
flyctl postgres create --name chonk-db --region sea --initial-cluster-size 1 \
  --vm-size shared-cpu-1x --volume-size 1
```
(Or create a free Supabase project and grab its connection string.)

## 2. API app
Edit `deploy/fly.toml` → set a unique `app` name + `primary_region`. Then from the repo root:
```sh
flyctl launch --no-deploy --copy-config --config deploy/fly.toml   # registers the app
flyctl volumes create chonk_data --app <api-app> --region sea --size 1
flyctl postgres attach chonk-db --app <api-app>                  # sets DATABASE_URL
flyctl secrets set --app <api-app> \
  AUTH_JWT_SECRET="$(openssl rand -hex 32)" \
  APP_BASE_URL="https://<api-app>.fly.dev"
# CORS + Turnstile come after the frontend domains exist (step 5).
flyctl deploy --config deploy/fly.toml --dockerfile deploy/Dockerfile --remote-only
```
The `[deploy] release_command` runs `goose up` automatically before each release.
Seed the admin + chapters once:
```sh
flyctl ssh console --app <api-app> -C "/app/server"   # (or run `migrate seed` via a one-off machine)
```
> Seeding: easiest is to run `migrate seed` against `DATABASE_URL` from any machine
> with the image, or temporarily set the worker/api CMD. For a throwaway test DB you
> can also seed from your laptop with the Fly Postgres proxy (`flyctl proxy 5432 -a chonk-db`).

### Reseed / blast the demo DB (repeatable)
For a **throwaway demo DB**, reset it to a known state anytime — migrations +
base seed (resets the `admin@chonk.local` password) + the canonical ~5,000-cat
bulk dataset. Idempotent; schema preserved. Script: `deploy/reseed-demo.sh`.

- **GitLab (one click):** play the manual **`reseed-prod-demo`** job on a green
  `main` pipeline. Needs masked CI/CD variables `PROD_DATABASE_URL` and
  `SEED_ADMIN_PASSWORD`; optionally `SEED_GA_MEASUREMENT_ID` (the GA4 `G-…` id) to
  set analytics on the public pages in the same pass.
- **Local:** from the repo root, with `goose`/`psql`/Go on PATH —
  ```sh
  DATABASE_URL='<db-url>' SEED_ADMIN_PASSWORD='<pw>' sh deploy/reseed-demo.sh
  ```

⚠️ Destructive to demo data: overwrites the admin password and wipes+rebuilds
`source='bulkseed'` rows. Never point it at a DB holding real data.

## 3. Worker app (optional for first test)
Needed only for async automations/webhooks/journey/badge jobs (the live
gala/auction flows + settlement emails run in the API). When you want it:
```sh
# set app name in deploy/fly.worker.toml, then:
flyctl launch --no-deploy --copy-config --config deploy/fly.worker.toml
flyctl postgres attach chonk-db --app <worker-app>
flyctl deploy --config deploy/fly.worker.toml --dockerfile deploy/Dockerfile --remote-only
```

## 4. Frontends (Cloudflare Pages)
Create two Pages projects (dashboard or CLI). Build each pointing at the API:
```sh
cd apps/web   && VITE_API_URL="https://<api-app>.fly.dev" npm ci && npm run build \
  && npx wrangler pages deploy dist --project-name chonk-web
cd apps/portal && VITE_API_URL="https://<api-app>.fly.dev" npm ci && npm run build \
  && npx wrangler pages deploy dist --project-name chonk-portal
```

## 5. Wire origins + Turnstile
```sh
flyctl secrets set --app <api-app> \
  CORS_ORIGINS="https://app.chonkcrm.com,https://my.chonkcrm.com" \
  PORTAL_BASE_URL="https://my.chonkcrm.com"
```
Create a Turnstile widget for the web/portal domains + `localhost`, then:
```sh
flyctl secrets set --app <api-app> TURNSTILE_SECRET="<secret>" TURNSTILE_SITEKEY="<sitekey>"
# rebuild the frontends so the widget renders (TURNSTILE_SITEKEY is served by /public/config,
# so no frontend env is strictly required — the widget reads it at runtime).
```

## 5b. Stripe (optional — payments are stubbed, inert until activated)
Chonk ships a **ready-to-activate Stripe stub**. With no keys set, every public
form (donate / join / event / store) uses the mock processor and the
`/webhooks/stripe` endpoint returns **503** — nothing touches Stripe. Flip it on
by adding four values (no code change):
```sh
# API + worker: select the Stripe adapter and give it the keys
flyctl secrets set --app <api-app> \
  PAY_ADAPTER=stripe \
  STRIPE_SECRET_KEY="sk_live_…" \
  STRIPE_WEBHOOK_SECRET="whsec_…"
flyctl secrets set --app <worker-app> PAY_ADAPTER=stripe STRIPE_SECRET_KEY="sk_live_…"
```
Then point a Stripe webhook at `https://<api-app>.fly.dev/webhooks/stripe`
(events: `payment_intent.succeeded`, `payment_intent.payment_failed`,
`charge.refunded`, `customer.subscription.updated`, `customer.subscription.deleted`)
and copy its signing secret into `STRIPE_WEBHOOK_SECRET`.

Frontend card entry (Stripe Elements) is gated on a **publishable** key — rebuild
the web app with it set and the card field renders in place of the mock note:
```sh
cd apps/web && VITE_API_URL="https://<api-app>.fly.dev" \
  VITE_STRIPE_PUBLISHABLE_KEY="pk_live_…" npm run build \
  && npx wrangler pages deploy dist --project-name chonk-web
```
Notes:
- **Subscriptions are adopted, never recreated** on migration — recurring plans
  keep their `processor_subscription_id` / `processor_customer_id` so live Stripe
  subs charge uninterrupted (see `CUTOVER.md`).
- The webhook verifies the `t=…,v1=…` signature (5-min tolerance) before touching
  any row; a bad/missing secret → 503, a bad signature → 400.
- Real processor fees are captured per charge (`fee_cents` / `net_cents`).
- Verify inert: `curl -XPOST https://<api-app>.fly.dev/webhooks/stripe` → 503.

## 6. CI/CD (manual deploy on green `main`)
Set these masked CI/CD variables in your CI/CD settings:

| Variable | What |
|---|---|
| `FLY_API_TOKEN` | `flyctl tokens create deploy` (scoped to the apps) |
| `CLOUDFLARE_API_TOKEN` | token with Pages:Edit |
| `CLOUDFLARE_ACCOUNT_ID` | your CF account id |
| `CF_PAGES_WEB` / `CF_PAGES_PORTAL` | the two Pages project names |
| `PUBLIC_API_URL` | `https://<api-app>.fly.dev` |

Then every green pipeline on `main` shows manual **deploy-api / deploy-worker /
deploy-web / deploy-portal** buttons. Flip `when: manual` → `on_success` in
`.gitlab-ci.yml` to make it continuous once it's proven.

## Notes
- The API is stateless except the blob volume; scale-to-zero means ~$0 when idle.
- Email: `smtp` adapter is MailHog/dev only (no auth). For **real delivery** use `mailgun`
  or `resend` (HTTP-API adapters). One switch fixes every flow: password reset, welcome,
  receipts, gala statements. Also set `PORTAL_BASE_URL=https://my.chonkcrm.com` so
  reset links resolve.
  - **Mailgun:** `MAIL_ADAPTER=mailgun`, `MAILGUN_API_KEY=…`, `MAILGUN_DOMAIN=mg.<domain>`,
    `MAIL_FROM=no-reply@mg.<domain>` (EU accounts also set `MAILGUN_BASE_URL=https://api.eu.mailgun.net/v3`).
  - **Resend:** `MAIL_ADAPTER=resend`, `RESEND_API_KEY=re_…`, `MAIL_FROM=no-reply@<verified-domain>`.
- Only `BLOB_ADAPTER=local` is implemented today; keep the Fly volume. An S3/R2
  adapter is a future swap (config-only once added).
