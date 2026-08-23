# OpenCRM

A modern, open-source CRM — the successor to CiviCRM. API-first, AI-agent-accessible (MCP),
webhook- and connector-driven, fully documented. Handles nonprofit fundraising, events,
memberships, volunteer/education/camp/trail-day management, and a merch storefront.

Built for Chonk Cat Collective; designed so any nonprofit can self-host it on any
Postgres and any container host.

## Stack

- **Backend:** Go — Huma v2 (OpenAPI-first), pgx v5 + sqlc, goose migrations, River (in-Postgres jobs)
- **Frontend:** React + Vite + Tailwind + shadcn/ui (added in a later phase)
- **Database:** PostgreSQL (+ pgvector)
- **Cloud-agnostic:** business logic depends only on interfaces (`internal/platform/ports`);
  adapters (`internal/platform/adapters/*`) are chosen at startup by config. Reference deploy is
  Fly.io; runs equally on GCP, AWS, or self-hosted.

## Quick start (local-first — no cloud required)

```bash
make tidy      # resolve deps, write go.sum (runs in a golang:1.25 container)
make up        # build + start postgres, api, worker, mailhog, minio
make seed      # load sample chapters + an admin user
```

Then open:

- API docs (OpenAPI): http://localhost:8080/docs
- Liveness: http://localhost:8080/healthz — Readiness: http://localhost:8080/readyz
- MailHog: http://localhost:8025 — MinIO console: http://localhost:9001

Log in with the seeded admin: `admin@opencrm.local` / `REDACTED`

```bash
curl -s -XPOST localhost:8080/auth/login -H 'content-type: application/json' \
  -d '{"email":"admin@opencrm.local","password":"REDACTED"}'
```

### Web admin (SPA)

```bash
cd apps/web
corepack pnpm install
corepack pnpm dev        # http://localhost:5173 (proxied to the API via CORS)
```

Login supports password, MFA (TOTP), and Google OAuth (set `GOOGLE_CLIENT_ID` /
`GOOGLE_CLIENT_SECRET` to enable).

`make help` lists all targets. `make down` stops; `make clean` also removes volumes.

## Layout

```
apps/       api (HTTP), worker (River jobs), migrate (CiviCRM ETL importer)
internal/   config, httpapi, observability, platform (ports + adapters), domain/*
db/         migrations (goose), queries (sqlc)
deploy/     Dockerfile, docker-compose.yml (+ fly.toml / helm / terraform later)
docs/       documentation site + generated OpenAPI reference
```

## Roadmap

See the phased build plan (Phases 0–12) in the project plan. This repository is currently at
**Phase 0 — Foundations**.
