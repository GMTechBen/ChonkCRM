# Public site architecture & per-org setup

How the public-facing website, the member portal, and the staff CRM fit together —
and how to configure them when standing this app up for a new organization.

## The pieces

| Piece | Repo / app | Role |
|---|---|---|
| **API** | `apps/api` (+ `apps/worker`) → Fly.io | One backend, three auth surfaces |
| **App** | `apps/web` → Cloudflare Pages | **Both** the staff **CRM/admin** (authenticated, `/`) **and** the **public transactional pages** (anonymous: `/home`, `/e`, `/shop`, `/give`, `/join`, `/p`, `/checkout`) |
| **Portal** | `apps/portal` → Cloudflare Pages | Member / constituent self-service ("My Account") |
| **Marketing site** | separate Hugo repo → Cloudflare Pages | Static brand / content / SEO (home, about, blog). Optional. |
| **Embed SDK** | `packages/embed-sdk` | Drop-in widgets (donation, event signup, store, membership) for any external site |

## Three identities (the backbone)

- **Anonymous public** — browse + guest donate / register / buy / checkout. No login.
- **Members (constituents)** — portal accounts (dues, registrations, family, giving). A
  **separate identity** from staff. Surfaced in the public nav as **"Log in / My Account"**.
- **Staff** — the CRM. Separate identity (JWT + MFA + Google OAuth). **Never** linked from
  the public nav — staff bookmark the admin URL (at most a discreet footer "Staff" link).

## Two models

### Model A — the app is the whole website (default, `VITE_PUBLIC_SITE=standalone`)
One domain → the app's public pages are the entire site (home + events + shop + donate +
CMS content pages). Simplest; one system to run. Trade-off: SPA SEO / first paint is weaker
than static. Good for a small org with no separate marketing site.

### Model B — Hugo front door + app for the functional pages (`VITE_PUBLIC_SITE=companion`)
A separate **Hugo** site owns brand/marketing/SEO; the **app** owns the dynamic transactional
flows; the **portal** owns member accounts; the **CRM** is staff-only. In this mode the app's
own `/home` is unused (the Hugo site is the home), the nav drops "Home", and the logo links
back to the marketing site (`VITE_MARKETING_URL`).

#### Domain map (Model B)
| Subdomain | Serves | Tech |
|---|---|---|
| `org.org` | marketing: home, about, blog | **Hugo** / CF Pages |
| `app.org.org` | events, shop, donate, join, checkout, content | **apps/web** (public routes) |
| `my.org.org` | member portal | **apps/portal** |
| `admin.org.org` | staff CRM | **apps/web** (authenticated routes) |
| `api.org.org` | backend | **API** / Fly |

`admin.org.org` and `app.org.org` are the **same bundle** (`apps/web`), different routes — one
Pages project; the admin routes sit behind login. You can expose them on two hostnames or one.

#### Connecting Hugo ↔ app (two glue options — not wired yet; set up per org)
1. **Link out** — the Hugo nav links to the app pages:
   - Events → `https://app.org.org/e`
   - Shop → `https://app.org.org/shop`
   - Donate → `https://app.org.org/give/<slug>`
   - Join → `https://app.org.org/join`
   - Log in → `https://my.org.org`
2. **Embed** — Hugo pages embed the app's widgets via the embed SDK (keeps users on the Hugo
   domain). E.g. on the Hugo `/donate` page:
   ```html
   <div id="donate"></div>
   <script type="module">
     import { mountDonation } from "https://app.org.org/embed-sdk.js";
     mountDonation("#donate", { apiUrl: "https://api.org.org", pageSlug: "annual" });
   </script>
   ```
   Available mounts: `mountDonation`, `mountMembership`, `mountEventSignup`, `mountStore`,
   `mountBuyButton`. Most orgs mix: blog/about on Hugo, Donate/Events either embedded or linked.

## Per-org configuration (build-time, `apps/web`)

Vite inlines `VITE_*` at build time, so each org's Pages build carries its own values
(see `apps/web/.env.example`):

| Var | Purpose |
|---|---|
| `VITE_API_URL` | backend origin |
| `VITE_STRIPE_PUBLISHABLE_KEY` | client card entry (also served at `/public/config`) |
| `VITE_PUBLIC_SITE` | `standalone` (Model A) or `companion` (Model B) |
| `VITE_PORTAL_URL` | portal URL for the "Log in / My Account" link (both models) |
| `VITE_MARKETING_URL` | companion mode: the Hugo site URL the logo links to |

The portal (`apps/portal`) and API are configured as documented in `deploy/DEPLOY.md`.

## Analytics (GA4)

Marketing analytics is wired into the **public** surfaces only — never the staff
admin or the member portal (both authenticated + PII-heavy). Two independent knobs:

| Surface | Where the measurement ID comes from | How it loads |
|---|---|---|
| **Public app pages** (`apps/web`: `/give`, `/join`, `/e`, `/shop`, `/checkout`, …) + **embed SDK** conversions | `org_settings.ga_measurement_id`, served at `GET /public/config` | Loaded by `PublicShell` only (scoped to public routes — admin routes never load GA). Set it in **Settings → Organization**, or at seed via `SEED_GA_MEASUREMENT_ID`. |
| **Hugo marketing site** | `HUGO_PARAMS_GAMEASUREMENTID` build env var (Cloudflare Pages → Settings → Environment variables) | `partials/ga.html`, gated — renders nothing when the var is unset. **Not** committed to `hugo.toml`. |

- A GA4 ID (`G-XXXXXXXXXX`) is public by nature (it ships to browsers); we still
  keep it out of source — in the DB for the app, in a build env var for Hugo.
- Clearing the Settings field disables analytics on the app/embed with no deploy.
- Conversion events fired: `donation_complete`, `membership_join`, `event_signup`,
  `purchase` — all PII-free (value/slug/counts only). The embed SDK does **not**
  inject its own GA onto third-party sites; it emits events into the host page's
  existing `gtag`/`dataLayer` when present.

## New-org setup checklist (Model B)
1. **Fork/duplicate** the repos; set the module/brand name.
2. **API** (Fly): create the app + worker, set DB/secrets (`MAIL_ADAPTER`, Stripe, Turnstile,
   `PORTAL_BASE_URL`, `CORS_ORIGINS` for all four hostnames). See `deploy/DEPLOY.md`.
3. **apps/web**: build with `VITE_PUBLIC_SITE=companion`, `VITE_PORTAL_URL`, `VITE_MARKETING_URL`,
   `VITE_API_URL`, `VITE_STRIPE_PUBLISHABLE_KEY`. Deploy to Pages; attach `app.` (+ `admin.`).
4. **apps/portal**: build with `VITE_API_URL`; deploy to Pages; attach `my.`.
5. **Hugo site**: build/deploy to Pages; attach the apex. Wire its nav to the app pages
   (and/or embed widgets per above).
6. **DNS/CORS**: point all subdomains; add every public origin to the API's `CORS_ORIGINS`.
7. **Content**: seed the org's content pages (CMS), donation pages, events, products.
8. **Analytics** (optional): set the GA4 ID in Settings → Organization (or
   `SEED_GA_MEASUREMENT_ID` at seed), and `HUGO_PARAMS_GAMEASUREMENTID` on the Hugo
   Pages project. See **Analytics (GA4)** above.

## Notes / follow-ups
- The in-app `/home` + full nav remain available for **standalone** orgs; `companion` orgs
  defer to Hugo. The toggle lives in `apps/web/src/lib/publicSite.ts`.
- A general **Donate landing** and a **Volunteer** public page don't exist yet (the Donate/
  Volunteer nav + home CTAs currently point to `/join` with a `TODO`). Add per org, or embed.
