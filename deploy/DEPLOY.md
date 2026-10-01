# Deploying OpenCRM (dev/testing) — Fly.io + Cloudflare Pages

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
flyctl postgres create --name opencrm-db --region sea --initial-cluster-size 1 \
  --vm-size shared-cpu-1x --volume-size 1
```
(Or create a free Supabase project and grab its connection string.)

## 2. API app
Edit `deploy/fly.toml` → set a unique `app` name + `primary_region`. Then from the repo root:
```sh
flyctl launch --no-deploy --copy-config --config deploy/fly.toml   # registers the app
flyctl volumes create opencrm_data --app <api-app> --region sea --size 1
flyctl postgres attach opencrm-db --app <api-app>                  # sets DATABASE_URL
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
> can also seed from your laptop with the Fly Postgres proxy (`flyctl proxy 5432 -a opencrm-db`).

## 3. Worker app (optional for first test)
Needed only for async automations/webhooks/journey/badge jobs (the live
gala/auction flows + settlement emails run in the API). When you want it:
```sh
# set app name in deploy/fly.worker.toml, then:
flyctl launch --no-deploy --copy-config --config deploy/fly.worker.toml
flyctl postgres attach opencrm-db --app <worker-app>
flyctl deploy --config deploy/fly.worker.toml --dockerfile deploy/Dockerfile --remote-only
```

## 4. Frontends (Cloudflare Pages)
Create two Pages projects (dashboard or CLI). Build each pointing at the API:
```sh
cd apps/web   && VITE_API_URL="https://<api-app>.fly.dev" npm ci && npm run build \
  && npx wrangler pages deploy dist --project-name opencrm-web
cd apps/portal && VITE_API_URL="https://<api-app>.fly.dev" npm ci && npm run build \
  && npx wrangler pages deploy dist --project-name opencrm-portal
```

## 5. Wire origins + Turnstile
```sh
flyctl secrets set --app <api-app> \
  CORS_ORIGINS="https://opencrm-web.pages.dev,https://opencrm-portal.pages.dev" \
  PORTAL_BASE_URL="https://opencrm-portal.pages.dev"
```
Create a Turnstile widget for the web/portal domains + `localhost`, then:
```sh
flyctl secrets set --app <api-app> TURNSTILE_SECRET="<secret>" TURNSTILE_SITEKEY="<sitekey>"
# rebuild the frontends so the widget renders (TURNSTILE_SITEKEY is served by /public/config,
# so no frontend env is strictly required — the widget reads it at runtime).
```

## 6. CI/CD (GitLab → manual deploy on green `main`)
Set these masked CI/CD variables (Settings → CI/CD → Variables):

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
- `MAIL_ADAPTER=log` by default (statement/receipt emails are logged). For real email
  set `MAIL_ADAPTER` + SMTP/provider secrets.
- Only `BLOB_ADAPTER=local` is implemented today; keep the Fly volume. An S3/R2
  adapter is a future swap (config-only once added).
