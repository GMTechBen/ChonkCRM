# Chonk

<img src=".github/chonk.png" alt="Chonk the cat" width="150" align="right">

A modern, open-source CRM — the successor to CiviCRM. API-first, AI-agent-accessible (MCP),
webhook- and connector-driven, fully documented. Handles nonprofit fundraising, events,
memberships, volunteer/education/camp/trail-day management, and a merch storefront.

Built for Chonk Cat Collective; designed so any nonprofit can self-host it on any
Postgres and any container host.

> 🚀 **Try the live demo** — admin at <https://app.chonkcrm.com>, member portal at
> <https://my.chonkcrm.com>. Log in with `demo@chonk.local` / `demo12345`.
> It's a shared, resettable sandbox — **don't enter real personal data.** Full URLs and
> credentials: **[ONBOARDING.md](ONBOARDING.md)**.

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

Log in as the admin `make seed` creates — its password is printed in the seed output (set `SEED_ADMIN_PASSWORD` to choose your own)

```bash
curl -s -XPOST localhost:8080/auth/login -H 'content-type: application/json' \
  -d '{"email":"admin@chonk.local","password":"<your-seed-admin-password>"}'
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

## Status

All 12 build phases are complete (foundations → contacts → fundraising → public embed →
memberships → events → commerce → portal → volunteers → platform → communications → AI →
migration), plus a live "raise-the-paddle" fundraising/auction platform. The stack is
**deployed and running** on Fly.io (API + worker), Neon (Postgres), and Cloudflare Pages
(admin + portal SPAs) — see **[ONBOARDING.md](ONBOARDING.md)** for URLs and
[`deploy/DEPLOY.md`](deploy/DEPLOY.md) for the deploy runbook.

Contributor guide (conventions, migration/sqlc workflow, gotchas): [`CLAUDE.md`](CLAUDE.md).

## Deploy

Three independent deploy targets — keep them distinct:

| Target | What | Flow | Runbook |
|---|---|---|---|
| **Marketing site** | Hugo brand/content site (`chonkcrm.com`) | Separate `chonkhugo` repo → push → Cloudflare Pages auto-builds | [`deploy/PUBLIC_SITE.md`](deploy/PUBLIC_SITE.md) |
| **CRM app** | API + worker + web + portal | **GitLab** = the real platform: push runs CI; deploy to Fly.io (API/worker) + Cloudflare Pages (admin/portal) is a manual step; migrations auto-apply on API deploy | [`deploy/DEPLOY.md`](deploy/DEPLOY.md) |
| **GitHub** | public mirror of the CRM repo | push-only mirror — **no** pipelines/deploys run here | — |

Demo DB reseed (admin + ~5,000-row dataset) is repeatable via the `reseed-prod-demo`
CI job or [`deploy/reseed-demo.sh`](deploy/reseed-demo.sh).

> **Maintainers:** each flow has a local Claude Code skill (gitignored) encoding the
> exact steps — `/deploy-marketing`, `/deploy-crm-gitlab`, `/deploy-crm-github`.

## Community, bugs & feature requests

Code and community live on **GitHub** (`github.com/GMTechBen/ChonkCRM`) — open issues and
discussions there.

- 🐛 **Found a bug?** Open a [bug report](https://github.com/GMTechBen/ChonkCRM/issues/new/choose).
  Include your commit SHA and how you're running it.
- ✨ **Have an idea?** Start a [Discussion](https://github.com/GMTechBen/ChonkCRM/discussions).
  Scoped ideas graduate into tracked feature requests.
- 🔒 **Security issue?** **Don't** open a public issue — see [SECURITY.md](SECURITY.md).
- 🤝 **Want to contribute code?** Read [CONTRIBUTING.md](CONTRIBUTING.md) first.

By participating you agree to our [Code of Conduct](CODE_OF_CONDUCT.md).

## License

Chonk is licensed under the **[GNU AGPL-3.0](LICENSE)**. You're free to use, modify, and
self-host it; if you run a modified version as a network service, AGPL requires you to make
your source available to its users. (Same license as CiviCRM.)
