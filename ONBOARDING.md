# Chonk — Onboarding & Quick Reference

Everything you need to log in and poke at the live deployment. **Dev/test environment — not production data.**

## 🌐 Live URLs

| What | URL |
|------|-----|
| **Admin UI** (staff CRM) | https://chonk-web.pages.dev |
| **Member Portal** (constituents) | https://chonk-portal.pages.dev |
| **API** | https://chonk-api.fly.dev |
| **API docs** (OpenAPI/Swagger) | https://chonk-api.fly.dev/docs |
| **Health check** | https://chonk-api.fly.dev/healthz |

> ⏱️ The API scales to zero when idle, so the **first request after a quiet spell takes ~2s to wake**. After that it's fast.

## 🔑 Test credentials

**Admin (staff) — log in at the Admin UI:**

| Field | Value |
|-------|-------|
| Email | `demo@chonk.local` |
| Password | `demo12345` |
| Role | Demo — create/edit across modules; no admin hub or superuser |

The admin account and 11 Chonk chapters are seeded. For more clickable sample data (contacts, donations, events, etc.), load the demo dataset — see [Loading demo data](#loading-demo-data).

**Member portal:** self-register at the portal, or create a constituent from the Admin UI and use the portal's sign-up/magic-link flow.

## 🏗️ Where things run

| Layer | Host | Notes |
|-------|------|-------|
| API + background worker | **Fly.io** (region `sjc`) | apps `chonk-api`, `chonk-worker`; API scales to zero |
| Database | **Neon** Postgres (`us-west-2`) | project branch `production` |
| Admin + Portal (static SPAs) | **Cloudflare Pages** | projects `chonk-web`, `chonk-portal` |
| File/blob storage | Fly volume `chonk_data` (`/data`) | local blob adapter |

Full deploy runbook, secrets, and the CI/CD pipeline: [`deploy/DEPLOY.md`](deploy/DEPLOY.md).

## 💻 Run it locally (optional)

Full stack via Docker Compose, zero cloud dependencies:

```bash
docker compose --env-file .env -f deploy/docker-compose.yml up -d
```

- Postgres on host port **5455**, API on **:8080** (`/docs`), MailHog on **:8025**, MinIO on **:9001**.
- Seed admin + 11 chapters: `migrate seed` (prints the generated admin password; set `SEED_ADMIN_PASSWORD` to pin it).
- Admin UI dev server: `cd apps/web && npx vite --port 5173 --strictPort` (calls the API at `VITE_API_URL`, default `http://localhost:8080`).

### Loading demo data

```bash
docker exec -i chonk-postgres-1 psql -U chonk -d chonk < db/bulk_seed.sql
```

Idempotent — wipes and rebuilds all rows tagged `source='bulkseed'` (~5,000 cats with
~12 years of history). This is the canonical seed, used on the deployed demo too.

## 📓 Notes

- Public-form CAPTCHA uses **Cloudflare Turnstile**; it's a safe no-op until a sitekey/secret is configured, so forms work in the meantime.
- Email currently uses the **log** adapter in the cloud deploy (messages are logged, not sent) — check `flyctl logs --app chonk-api` to see them.
- The deeper project guide for contributors (architecture, conventions, gotchas) lives in [`CLAUDE.md`](CLAUDE.md).
