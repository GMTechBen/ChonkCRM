#!/usr/bin/env bash
# End-to-end smoke test: proves the data/reporting, giving segments, tier ladder,
# and automations actually work against a running local stack (api :8080 + worker
# + seeded demo data). Exits non-zero on any failure.
#
#   ./deploy/smoke_test.sh
#
# Prereqs: stack up (docker compose ... up -d) and demo seed loaded.
set -uo pipefail

API="${API:-http://localhost:8080}"
EMAIL="${ADMIN_EMAIL:-admin@chonk.local}"
PASS="${ADMIN_PASS:?set ADMIN_PASS to the deployed admin password}"
PG="docker exec chonk-postgres-1 psql -U chonk -d chonk -tAc"
ok=0; bad=0
say()  { printf "  %s\n" "$1"; }
good() { printf "  \033[32mPASS\033[0m %s\n" "$1"; ok=$((ok+1)); }
fail() { printf "  \033[31mFAIL\033[0m %s\n" "$1"; bad=$((bad+1)); }
jq() { python3 -c "import sys,json;d=json.load(sys.stdin);print(eval(sys.argv[1]))" "$1"; }

TOK=$(curl -s -X POST "$API/auth/login" -H 'Content-Type: application/json' -d "{\"email\":\"$EMAIL\",\"password\":\"$PASS\"}" | jq "d.get('access_token','')")
[ -n "$TOK" ] || { echo "login failed"; exit 1; }
AUTH=(-H "Authorization: Bearer $TOK")
GET()  { curl -s "${AUTH[@]}" "$API$1"; }
POST() { curl -s -X POST "${AUTH[@]}" -H 'Content-Type: application/json' -d "$2" "$API$1"; }

echo "== 1. Data sanity (multi-year) =="
R=$(GET /reports/retention)
TY=$(echo "$R" | jq "d['this_year_donors']"); LY=$(echo "$R" | jq "d['last_year_donors']")
[ "$TY" -gt 0 ] && [ "$LY" -gt 0 ] && good "retention has this-year ($TY) + last-year ($LY) cohorts" || fail "retention missing multi-year cohorts (this=$TY last=$LY)"
NZ=$(GET "/reports/giving-trend?months=24" | jq "len([t for t in d if t['cents']>0])")
[ "$NZ" -ge 12 ] && good "giving trend spans $NZ/24 months" || fail "giving trend too sparse ($NZ months)"
YTD=$(GET /reports/dashboard | jq "d['raised_ytd_cents']")
[ "$YTD" -gt 0 ] && good "dashboard raised YTD = \$$((YTD/100))" || fail "dashboard raised YTD is zero"

echo "== 2. Giving segments (buildFilter over real data) =="
C1=$(POST /segments/preview-count '{"filter":{"giving_total_gte":100000}}' | jq "d['count']")
[ "$C1" -gt 0 ] && good "\$1,000+ lifetime donors: $C1" || fail "no \$1,000+ donors matched"
WT=$(POST /segments/preview-count '{"filter":{"window":"this_year","window_giving_gte":10000}}' | jq "d['count']")
WL=$(POST /segments/preview-count '{"filter":{"window":"last_year","window_giving_gte":10000}}' | jq "d['count']")
[ "$WT" -gt 0 ] && [ "$WT" != "$WL" ] && good "windowed giving differs: this-year=$WT vs last-year=$WL" || fail "windowed giving not distinguishing years (this=$WT last=$WL)"

echo "== 3. Tier ladder reconcile (promote/demote) =="
LID=$(GET /tier-ladders | jq "d[0]['id']")
PV=$(GET "/tier-ladders/$LID/preview" | jq "sum(c['count'] for c in d['counts'])")
[ "$PV" -gt 0 ] && good "ladder preview sorts $PV contacts into levels" || fail "ladder preview empty"
POST "/tier-ladders/$LID/reconcile" '{}' >/dev/null
CH2=$(POST "/tier-ladders/$LID/reconcile" '{}' | jq "d['changed']")
[ "$CH2" -eq 0 ] && good "reconcile is stable on re-run (0 changes)" || fail "reconcile not idempotent (changed=$CH2)"

echo "== 4. Segment automation (entry-once) =="
AID=$(GET /automations | jq "next((a['id'] for a in d if a['trigger']=='segment.entered'), '')")
if [ -n "$AID" ]; then
  POST "/automations/$AID/run-now" '{}' >/dev/null
  A2=$(POST "/automations/$AID/run-now" '{}' | jq "d['actioned']")
  [ "$A2" -eq 0 ] && good "segment automation fires once per entry (re-run actioned 0)" || fail "segment automation re-fired (actioned=$A2)"
else
  fail "no segment.entered automation found (reseed demo)"
fi

echo "== 5. Event automation (donation -> action via worker) =="
CID=$($PG "select c.id from contacts c where c.source='demo' and not exists(select 1 from taggables t join tags tg on tg.id=t.tag_id where t.entity_id=c.id and tg.name='demo_major_donor') limit 1" | tr -d ' ')
if [ -n "$CID" ]; then
  BEFORE=$($PG "select count(*) from rule_runs r join automation_rules a on a.id=r.rule_id where a.name='Demo: Large gift → tag major donor' and r.matched")
  POST /donations "{\"contact_id\":\"$CID\",\"amount_cents\":50000,\"method\":\"check\"}" >/dev/null
  for _ in $(seq 1 15); do
    T=$($PG "select exists(select 1 from taggables t join tags tg on tg.id=t.tag_id where t.entity_id='$CID' and tg.name='demo_major_donor')")
    [ "$T" = "t" ] && break; sleep 1
  done
  AFTER=$($PG "select count(*) from rule_runs r join automation_rules a on a.id=r.rule_id where a.name='Demo: Large gift → tag major donor' and r.matched")
  [ "$T" = "t" ] && [ "$AFTER" -gt "$BEFORE" ] && good "\$500 gift → worker matched the rule + tagged the donor" || fail "event automation did not fire (tagged=$T runs $BEFORE→$AFTER)"
else
  fail "no untagged demo contact to test event automation"
fi

echo
echo "== $ok passed, $bad failed =="
[ "$bad" -eq 0 ]
