# OpenCRM gate-worker

A tiny Cloudflare Worker that gates members-only pages on the Hugo site by
checking the visitor's OpenCRM entitlements. It only calls the public
`/portal/entitlements` API, so the CRM can run on any host — Cloudflare is used
here purely at the edge, not for compute lock-in.

## How it works

1. The member logs into the portal (`apps/portal`), which stores their token.
   Set that token as a cookie `opencrm_portal` on the site's domain (or send it
   as `Authorization: Bearer`).
2. When a visitor requests a gated path, this Worker reads the token, calls
   `GET {API_URL}/portal/entitlements`, and checks for `REQUIRED_ENTITLEMENT`.
3. Entitled → the origin content is served unchanged. Otherwise → 302 redirect to
   `LOGIN_URL?return=<original url>`.

## Configure

Edit `wrangler.toml`:

- `API_URL` — OpenCRM API base URL
- `REQUIRED_ENTITLEMENT` — `member` (any active member) or a tier like `member:builder`
- `LOGIN_URL` — the portal login page
- Add a `[[routes]]` block matching the gated paths (e.g. `example.org/members/*`)

## Deploy

```bash
corepack pnpm install
pnpm deploy   # wrangler deploy
```

Entitlements are computed from active memberships: `member` plus `member:<tier>`
for each current tier (see `internal/auth` Entitlements).
