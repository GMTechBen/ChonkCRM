#!/usr/bin/env sh
# Reset the Chonk DEMO database to a known, repeatable state:
#   1. apply all migrations (goose up)
#   2. (re)seed base data — chapters, roles, custom fields, and the admin user
#      (its password is OVERWRITTEN with $SEED_ADMIN_PASSWORD)
#   3. load the canonical bulk demo dataset (~5,000 cats, ~12yr history)
#
# Idempotent and safe to run anytime. Non-destructive to the schema: step 2 upserts
# and step 3 wipes+rebuilds only its own source='bulkseed' rows. Intended for the
# throwaway demo/prod DB — NOT for a DB holding real data.
#
# Run from the repo ROOT. Requires on PATH: goose, psql, and either a `migrate`
# binary or the Go toolchain (falls back to `go run`).
#
# Env (both REQUIRED):
#   DATABASE_URL          target DB connection string
#   SEED_ADMIN_PASSWORD   admin password to set for admin@chonk.local
#
# Example (local, against prod Neon):
#   DATABASE_URL='postgres://…neon…?sslmode=require' \
#   SEED_ADMIN_PASSWORD='<admin-password>' sh deploy/reseed-demo.sh
set -eu

: "${DATABASE_URL:?set DATABASE_URL to the target demo DB}"
: "${SEED_ADMIN_PASSWORD:?set SEED_ADMIN_PASSWORD (admin password to set)}"

echo "▶ 1/3  migrations (goose up)…"
goose -dir db/migrations postgres "$DATABASE_URL" up

echo "▶ 2/3  base seed (chapters, roles, admin@chonk.local)…"
if command -v migrate >/dev/null 2>&1; then
  migrate seed
else
  go run ./apps/migrate/cmd/migrate seed
fi

echo "▶ 3/3  bulk demo data (db/bulk_seed.sql)…"
psql "$DATABASE_URL" -f db/bulk_seed.sql

echo "✅ reseed complete — admin login: admin@chonk.local"
