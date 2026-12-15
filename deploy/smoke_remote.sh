#!/usr/bin/env bash
# Remote deployment smoke test — validates the LIVE stack (Fly API + Neon) over
# HTTP only. Unlike deploy/smoke_test.sh (which docker-execs into a local Postgres
# and relies on 'demo'-tagged automations), this makes zero assumptions about where
# the DB lives or how it was seeded, so it's safe to run against production.
#
# Covers: liveness/readiness, TLS security headers, CORS policy (SPA echo-back +
# public wildcard), auth enforcement, OpenAPI docs, and that the reporting surface
# returns real multi-year data.
#
#   API=https://chonk-api.fly.dev ./deploy/smoke_remote.sh
#   (defaults to the live API below; override ADMIN_EMAIL/ADMIN_PASS as needed)
set -uo pipefail

API="${API:-https://chonk-api.fly.dev}"
WEB_ORIGIN="${WEB_ORIGIN:-https://chonk-web.pages.dev}"
EMAIL="${ADMIN_EMAIL:-admin@chonk.local}"
PASS="${ADMIN_PASS:?set ADMIN_PASS to the deployed admin password}"
ok=0; bad=0
good() { printf "  \033[32mPASS\033[0m %s\n" "$1"; ok=$((ok+1)); }
fail() { printf "  \033[31mFAIL\033[0m %s\n" "$1"; bad=$((bad+1)); }
jq() { python3 -c "import sys,json;d=json.load(sys.stdin);print(eval(sys.argv[1]))" "$1" 2>/dev/null; }

echo "== Target: $API =="

echo "== 1. Health / readiness =="
[ "$(curl -s -o /dev/null -w '%{http_code}' "$API/healthz")" = "200" ] && good "/healthz is 200" || fail "/healthz not 200"
RZ=$(curl -s "$API/readyz"); echo "$RZ" | grep -q '"db":"ok"' && good "/readyz reports db ok" || fail "/readyz db not ok ($RZ)"

echo "== 2. TLS security headers =="
H=$(curl -sI "$API/healthz")
echo "$H" | grep -qi "strict-transport-security"  && good "HSTS present"                 || fail "HSTS missing"
echo "$H" | grep -qi "x-content-type-options: nosniff" && good "X-Content-Type-Options nosniff" || fail "nosniff missing"
echo "$H" | grep -qi "x-frame-options: DENY"      && good "X-Frame-Options DENY"          || fail "X-Frame-Options missing"
echo "$H" | grep -qi "referrer-policy"            && good "Referrer-Policy present"        || fail "Referrer-Policy missing"

echo "== 3. CORS policy =="
# SPA origin is echoed back with credentials...
AO=$(curl -s -o /dev/null -D - -H "Origin: $WEB_ORIGIN" "$API/healthz" | grep -i "access-control-allow-origin" | tr -d '\r')
echo "$AO" | grep -q "$WEB_ORIGIN" && good "SPA origin echoed for CORS" || fail "SPA origin not echoed ($AO)"
# ...while /public/* is open to any origin (embed SDK) without credentials.
PO=$(curl -s -o /dev/null -D - -H "Origin: https://chonkcrm.com" "$API/public/blobs/none" | grep -i "access-control-allow-origin" | tr -d '\r')
echo "$PO" | grep -q "\*" && good "public endpoints allow any origin (embed)" || fail "public CORS not wildcard ($PO)"

echo "== 4. Auth enforcement =="
UNAUTH=$(curl -s -o /dev/null -w '%{http_code}' "$API/reports/dashboard")
[ "$UNAUTH" = "401" ] || [ "$UNAUTH" = "403" ] && good "protected route rejects anon ($UNAUTH)" || fail "protected route not guarded ($UNAUTH)"

echo "== 5. OpenAPI docs served =="
[ "$(curl -s -o /dev/null -w '%{http_code}' "$API/docs")" = "200" ] && good "/docs is 200" || fail "/docs not 200"
curl -s "$API/openapi.json" | grep -q '"openapi"' && good "/openapi.json valid" || fail "/openapi.json missing"

echo "== 6. Turnstile enforced on external-facing forms =="
# When a Turnstile secret is configured, tokenless submits must be rejected (400).
# These also confirm staff login can no longer be brute-forced without solving a captcha.
for probe in \
  "/auth/login|{\"email\":\"x@example.org\",\"password\":\"x\"}|staff login" \
  "/public/auth/login|{\"email\":\"x@example.org\",\"password\":\"x\"}|member login" \
  "/public/donations|{\"email\":\"x@example.org\",\"amount_cents\":2500,\"method\":\"card\",\"token\":\"t\"}|donation" \
  "/public/surveys/none/submit|{\"email\":\"x@example.org\"}|survey submit"; do
  path="${probe%%|*}"; rest="${probe#*|}"; body="${rest%%|*}"; name="${rest##*|}"
  code=$(curl -s -o /dev/null -w '%{http_code}' -X POST "$API$path" -H 'Content-Type: application/json' -d "$body")
  [ "$code" = "400" ] && good "$name rejects tokenless submit (400)" || fail "$name not captcha-gated (got $code)"
done

echo "== 7. Staff login rate-limited =="
RL_EMAIL="smoke-rl-$(date +%s)@example.org"
hit429=0
for _ in $(seq 1 11); do
  c=$(curl -s -o /dev/null -w '%{http_code}' -X POST "$API/auth/login" -H 'Content-Type: application/json' -d "{\"email\":\"$RL_EMAIL\",\"password\":\"x\"}")
  [ "$c" = "429" ] && hit429=1
done
[ "$hit429" = "1" ] && good "staff login throttles rapid attempts (429)" || fail "staff login not rate-limited"

echo "== 8. Authenticated reporting (optional — set SMOKE_API_KEY) =="
# Staff password login now requires a captcha, so scripted checks use an API key.
if [ -n "${SMOKE_API_KEY:-}" ]; then
  AUTH=(-H "X-API-Key: $SMOKE_API_KEY")
  YTD=$(curl -s "${AUTH[@]}" "$API/reports/dashboard" | jq "d.get('raised_ytd_cents',0)")
  [ "${YTD:-0}" -gt 0 ] && good "dashboard raised YTD = \$$((YTD/100))" || fail "dashboard raised YTD is zero"
  NZ=$(curl -s "${AUTH[@]}" "$API/reports/giving-trend?months=24" | jq "len([t for t in d if t['cents']>0])")
  [ "${NZ:-0}" -ge 12 ] && good "giving trend spans $NZ/24 months" || fail "giving trend too sparse ($NZ)"
else
  echo "  SKIP authenticated checks (set SMOKE_API_KEY=<key with reports access> to enable)"
fi

echo
echo "== $ok passed, $bad failed =="
[ "$bad" -eq 0 ]
