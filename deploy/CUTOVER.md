# CiviCRM → OpenCRM Cutover Runbook

The migration is **import-first and idempotent**: every imported row carries
`legacy_civi_id` + `legacy_table`, so the importer can run as many times as you
like during rehearsal and only upserts. Cutover is gated by an automated
**parity report** — you do not flip DNS until every line reconciles.

## What the importer covers

Contacts (+emails/phones/addresses), tags, funds, contributions (money-exact),
recurring plans (**Stripe subscriptions adopted, not recreated** — see below),
donation pages, P2P pages, membership types + memberships, events +
registrations + promo codes, products, volunteer opportunities, and
attachments (into object storage). Missing source tables are skipped, so it
degrades gracefully across CiviCRM versions.

## Prerequisites

- A **read-replica or dump** of the production CiviCRM MySQL DB. Never point the
  importer at the live primary.
- `CIVI_MYSQL_DSN` — e.g. `user:pass@tcp(replica-host:3306)/civicrm`
- `DATABASE_URL` — the target OpenCRM Postgres (migrations already applied).
- (Optional) `CIVI_FILES_DIR` — a copy of CiviCRM's upload dir for attachment
  migration; `BLOB_LOCAL_DIR` / the configured `BlobStore` is the destination.
- Stripe: the **same** Stripe account CiviCRM uses. We adopt existing
  subscriptions by their processor id; we do **not** create new ones.

## Stripe subscription adoption (critical)

Recurring plans on a Stripe payment processor are imported with:
- `processor = 'stripe'`
- `processor_subscription_id` = CiviCRM `contribution_recur.processor_id`
  (falling back to `trxn_id`)
- `processor_customer_id` = Stripe customer id from `civicrm_stripe_customers`

This means **the live subscriptions keep charging uninterrupted** — OpenCRM's
recurring-billing worker recognizes them by their existing subscription id and
never re-creates or double-charges. The parity gate's `stripe_subs_adopted`
line must equal the count of source recurs on the Stripe processor.

> Non-Stripe recurs are imported as `processor = 'import'` for manual review
> (offline/iATS/legacy). They will not auto-charge until reassigned.

## Step 1 — Rehearsal import + parity gate (repeat until green)

```bash
# From a build of apps/migrate, against the replica + a staging Postgres:
DATABASE_URL=postgres://…  CIVI_MYSQL_DSN=user:pass@tcp(replica:3306)/civicrm \
CIVI_FILES_DIR=/data/civicrm/upload  BLOB_LOCAL_DIR=/data/blobs \
  migrate import
```

The command prints the JSON parity report followed by the **parity gate**:

```
=== Parity gate ===
entity                       source       target  status
contacts                       9254         9254  OK        (member/contact count)
contributions                  …            …     OK
stripe_subs_adopted            …            …     OK        (subscriptions preserved, not recreated)
contributed_cents              …            …     OK        (completed contribution $ reconciliation)
…
PARITY PASSED ✓ — safe to proceed with cutover
```

`migrate import` **exits non-zero if any line mismatches** — wire it into CI /
a cutover script so a red parity blocks the flip. Investigate every MISMATCH:
- counts off → a source table the mapper skipped, or contacts filtered as
  deleted/test; check the importer warnings.
- `contributed_cents` off → a contribution status or `is_test` edge case.
- `stripe_subs_adopted` off → a Stripe processor not detected (name/class_name)
  or a recur missing `processor_id`/`trxn_id`.

## Step 2 — Staff UAT

With the staging import green, have staff verify in the OpenCRM admin: spot-check
major donors, the ~9,254 member count, a few recurring donors (confirm the
Stripe subscription id shows on the plan), event rosters, and a couple of
migrated attachments open from the 360° profile.

## Step 3 — Freeze + final import

1. Put CiviCRM in **maintenance/read-only** (stop new gifts/registrations).
2. Take a final replica/dump.
3. Run `migrate import` one last time against the **production** OpenCRM
   Postgres. Confirm **PARITY PASSED ✓**.
4. Re-run once more — it must still pass with identical counts (idempotency
   check: no duplicates created).

## Step 4 — Verify totals

- Member/contact count matches CiviCRM (~9,254).
- Total completed contribution $ reconciles to the cent (`contributed_cents`).
- Active Stripe subscriptions count matches (`stripe_subs_adopted`).
- Spot-check attachment bytes are retrievable from object storage.

## Step 5 — Flip DNS (Cloudflare)

Cloudflare is **DNS only**. Point the app hostnames at the OpenCRM deploy
(Fly.io reference target). Keep the Hugo site on Cloudflare Pages; it now embeds
OpenCRM widgets + the gate-worker hits the OpenCRM entitlements API.

- Lower TTLs ~24h beforehand so the flip propagates fast.
- Flip the records; watch the API `/health` and the worker logs.
- Verify a live donation through the embedded widget end-to-end (contact +
  order + payment created; receipt sent).

## Step 6 — Post-cutover watch

- Watch the recurring-billing worker through the first billing cycle — confirm
  adopted Stripe subscriptions charge on schedule with **no duplicates**.
- Keep CiviCRM frozen (not deleted) for a rollback window.

## Rollback

Because the import is additive and idempotent, rollback is a DNS flip back to
CiviCRM (still frozen but intact). No destructive change is made to CiviCRM at
any point. If issues surface post-flip, revert DNS, thaw CiviCRM, and resume
diagnosis against the staging import.
