# Chonk — project guide for Claude

Modern, open-source CRM replacing CiviCRM, demoed as a playful cat-themed org,
**Chonk Cat Collective** (~5,000 members across 11 "clowders"; adoptions, foster, volunteers, events,
recurring donations, merch). API-first, AI-agent-accessible (MCP), webhook/
connector-driven. **All 12 build phases are complete** (foundations → contacts →
fundraising → public embed → memberships → events → commerce → portal →
volunteers → platform → communications → AI → migration).

## Golden rules
- **Clean-slate schema.** Do NOT replicate CiviCRM's data model. CiviCRM is only a
  (a) use-case reference and (b) migration *source*. Every migrated row carries
  `legacy_civi_id` + `legacy_table` for idempotent re-imports.
- **Cloud-agnostic, ports-and-adapters.** Business logic imports only
  `internal/platform/ports`. Cloud SDKs live behind adapters selected at startup.
  Never leak a provider SDK into domain code. Postgres is always plain Postgres.
- **Local-first.** The whole stack runs via docker-compose with zero cloud deps.
- **Money is integer cents** everywhere. Custom fields live in a `custom` JSONB
  column driven by `custom_field_defs` (not per-entity tables).

## Stack
Go 1.25 backend: **Huma v2** (OpenAPI-first) · **pgx v5 + sqlc** · **goose**
migrations · **River** (in-Postgres jobs) · `slog`. Postgres (pgvector image).
React 19 + Vite + Tailwind v4 + TanStack Query (admin `apps/web`, portal
`apps/portal`). MCP server (`apps/mcp`, mark3labs/mcp-go). Embed SDK
(`packages/embed-sdk`). Cloudflare gate-worker (`apps/gate-worker`).

**Admin UI (`apps/web`) — Virtuous-grade, built on shadcn/ui:** design system in
`src/components/ui/*` (Radix primitives, `@/` alias → `src/`, forest-green theme
in `index.css`), Recharts for charts, `@tanstack/react-table` via the shared
`DataTable` (sort/filter/paginate/row-click + opt-in row selection & bulk
actions), `cmdk` ⌘K palette, `@dnd-kit` drag-drop. App shell = grouped sidebar +
top bar (`components/Layout.tsx`). Detail pages use `components/DetailShell.tsx`.
**Five visual builders** (all `@dnd-kit`): email block builder
(`pages/EmailBuilder.tsx` + `components/email/blocks.ts`), journey flow
(`pages/JourneyBuilder.tsx`), and donation-form/membership-form via the shared
`components/formbuilder/FormBuilder.tsx`; plus a campaign creator/editor. Every
list row is clickable into a detail/builder — no dead-ends. Reports + segment
builder + full Settings admin hub. Run: `cd apps/web && npx vite --port <p> --strictPort`.

## Layout
```
apps/{api,worker,migrate,mcp,web,portal,gate-worker}
internal/{config,httpapi,observability,eventbus,jobs,connectors,importer,auth}
internal/domain/{contact,crmcore,lists,fundraising,publicgiving,membership,events,
                 commerce,volunteer,comms,ai}
internal/platform/{platform.go,ports,adapters/{local,payments,ai},captcha}
internal/db            # sqlc-generated (do not hand-edit)
db/{migrations,queries}
deploy/                # docker-compose.yml, CUTOVER.md, ai.env.example
```

## Dev workflow
- Host `go` is 1.19 — **build/test/tidy in a container**:
  `docker run --rm -v "$PWD":/src -w /src -v chonk-gomod:/go/pkg/mod golang:1.25-alpine sh -c '<cmd>'`
- Full stack: `docker compose --env-file .env -f deploy/docker-compose.yml up -d`
  - Postgres host port **5455** (5432/5433 taken). API :8080 (`/docs`). MailHog
    :8025. MinIO :9001.
- Seed admin + 11 chapters: `migrate seed` (prints the generated admin password; set `SEED_ADMIN_PASSWORD` to pin it).
- **Demo data** (for clicking around): `docker exec -i chonk-postgres-1 psql -U
  chonk -d chonk < db/bulk_seed.sql` (idempotent; wipes+rebuilds `source='bulkseed'` —
  ~5,000 cats w/ ~12yr history). Canonical seed; also run on the deployed DB.
- Web dev server: `cd apps/web && npx vite --port <port> --strictPort`. It calls the
  API at `VITE_API_URL` (default `http://localhost:8080`); add the web origin to
  `CORS_ORIGINS` on the API.

## Migrations + sqlc (MANDATORY sequence)
1. Write `db/migrations/000NN_*.sql` (goose up/down).
2. Apply: run goose `up` (see any prior command in history).
3. **Regenerate sqlc**: `docker run --rm -v "$PWD":/src -w /src sqlc/sqlc:latest generate`
   and **commit `internal/db`** — CI fails on stale generated code.
4. Rebuild `api`/`worker` images.
- **pgvector caveat:** the `vector` type breaks sqlc. `sqlc.yaml` has a column
  override (`embeddings.embedding -> string`); we never touch that column via sqlc
  (all vector I/O is hand-written pgx). A `db_type: vector` override alone did NOT work.

## Testing
- `go test ./...` in the golang container. Unit tests cover pure logic: RFM donor
  scoring (`domain/ai`), the OpenAI-compatible adapter incl. auth scheme + wire
  format (`adapters/ai`), the migration **parity gate** + CiviCRM mappers
  (`importer`), segment filter→SQL (`domain/lists`), JWT + password (`auth`),
  payment processors, config defaults. Keep DB-free logic in pure functions so it
  stays testable (see `rfmScore`, `Report.Check`, `buildFilter`).
- Integration verification is done with curl smoke tests against the live stack.

## AI layer
- OpenAI-compatible adapter; configured entirely by env (see `deploy/ai.env.example`).
  **Live provider = GMTech** (`https://app.gmtech.com/v1`, auth `Api-Key`, chat-only).
  Real key lives in gitignored `.env` — never commit it.
- Embeddings are a SEPARATE optional endpoint (`AI_EMBED_BASE_URL`). When absent,
  semantic search + "ask" fall back to Postgres full-text keyword retrieval. Set
  `AI_EMBED_BASE_URL` (+ model) to enable true pgvector search with no code change;
  then POST `/ai/reindex-contacts`.
- Features: donor RFM score (rule-based, always on), semantic search, insights,
  email drafting, "ask your CRM" (RAG). MCP tools: `ask_crm`, `semantic_search`,
  `donor_score`. LLM endpoints 503 when AI unconfigured; donor score always works.

## Migration + cutover
- `migrate import` (needs `CIVI_MYSQL_DSN`; optional `CIVI_FILES_DIR` for
  attachments → BlobStore). Idempotent. Prints a **parity gate** and exits
  non-zero on any mismatch — a red parity blocks cutover. See `deploy/CUTOVER.md`.
- **Stripe subscriptions are ADOPTED, not recreated**: recurs on a Stripe processor
  keep their `processor_subscription_id` + `processor_customer_id` so live
  subscriptions charge uninterrupted. Never recreate subs on cutover.
- Local importer test: use `mysql:8.0` (not `mysql:8` = 8.4+). Load fixture into a
  fresh DB (DROP+CREATE first; fixture uses plain INSERTs that dup-error on reload).

## Gotchas
- **Huma** derives schema names from Go type short-names → exported route-body types
  must be uniquely named across packages. Non-pointer/non-omitempty fields are
  required; use dedicated input structs or `omitempty` for optional body fields.
- **Docker disk fills** from image rebuilds → Postgres "No space left" crash. Run
  `docker builder prune -af` (reclaims 9-23GB); prune BEFORE big rebuilds. Postgres
  auto-recovers on restart once space is free (data survives). If pgdata corrupts:
  `docker compose -f deploy/docker-compose.yml down -v` + up + reseed.
- **Dropped host port after a crash**: if the api container is Up + logs "listening"
  but host `curl :8080` returns 000, Docker's port-forward broke — `docker restart
  chonk-api-1` re-binds it.
- **Frontend deps**: install via editing `apps/web/package.json` + `rm -rf
  node_modules package-lock.json && npm install` — incremental `npm install <pkg>`
  hit an arborist "Cannot read properties of null (matches)" bug.
- **git push**: if SSH :22 to gitlab.com times out, push over 443:
  `GIT_SSH_COMMAND="ssh -i REDACTED -o IdentitiesOnly=yes -o HostName=REDACTED -o Port=443" git push origin main`
- Remotes: `origin` = GitLab (`REDACTED`, SSH alias
  `gitlab.com-gmtech`) for CI/CD + deploys; `github` = public mirror
  (`github.com/GMTechBen/ChonkCRM`). Push to both. Go module path:
  `gitlab.com/gmtech1/chonk` (unchanged — a rename would touch every import).

## Auth / RBAC
- Staff JWT (HS256) + MFA + Google OAuth; constituents (portal) are a separate
  identity. Permissions: `<module>.read|write`, module wildcard `<module>.*`, and
  superuser `*`. Admin role gets `*`. Team inheritance + chapter scopes in
  `auth.LoadAuthz`. API keys via `X-API-Key`.
