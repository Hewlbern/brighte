#!/usr/bin/env bash
#
# Smoke test for Brighte Eats GraphQL API
# Requires: server running on $BASE_URL (default http://localhost:4000)
#
set -euo pipefail

BASE_URL="${BASE_URL:-http://localhost:4000}"
PASS=0
FAIL=0
TOTAL=0

green()  { printf "\033[32m%s\033[0m\n" "$1"; }
red()    { printf "\033[31m%s\033[0m\n" "$1"; }
yellow() { printf "\033[33m%s\033[0m\n" "$1"; }

gql() {
  curl -s -X POST "$BASE_URL" \
    -H "Content-Type: application/json" \
    -d "{\"query\":$(echo "$1" | python3 -c 'import json,sys; print(json.dumps(sys.stdin.read()))')${2:+,\"variables\":$2}}" 2>/dev/null
}

assert_contains() {
  local label="$1" response="$2" expected="$3"
  TOTAL=$((TOTAL + 1))
  if echo "$response" | grep -q "$expected"; then
    green "  ✓ $label"
    PASS=$((PASS + 1))
  else
    red "  ✗ $label"
    red "    Expected to contain: $expected"
    red "    Got: $(echo "$response" | head -c 200)"
    FAIL=$((FAIL + 1))
  fi
}

assert_not_contains() {
  local label="$1" response="$2" unexpected="$3"
  TOTAL=$((TOTAL + 1))
  if echo "$response" | grep -q "$unexpected"; then
    red "  ✗ $label"
    red "    Should NOT contain: $unexpected"
    FAIL=$((FAIL + 1))
  else
    green "  ✓ $label"
    PASS=$((PASS + 1))
  fi
}

json_val() {
  echo "$1" | python3 -c "
import json, sys
d = json.load(sys.stdin)
for k in '$2'.split('.'):
    d = d[int(k)] if k.isdigit() else d[k]
print(d)
" 2>/dev/null
}

assert_json_eq() {
  local label="$1" response="$2" path="$3" expected="$4"
  TOTAL=$((TOTAL + 1))
  local actual
  actual=$(json_val "$response" "$path" || echo "__ERROR__")
  if [ "$actual" = "$expected" ]; then
    green "  ✓ $label"
    PASS=$((PASS + 1))
  else
    red "  ✗ $label"
    red "    Expected $path = $expected, got $actual"
    FAIL=$((FAIL + 1))
  fi
}

echo ""
yellow "=== Brighte Eats Smoke Test ==="
yellow "    Target: $BASE_URL"
echo ""

# -----------------------------------------------------------------------
# 1. Service types
# -----------------------------------------------------------------------
echo "── Service Types ──"

RES=$(gql '{ serviceTypes { key label } }')
assert_contains "returns delivery"  "$RES" '"key":"delivery"'
assert_contains "returns pick-up"   "$RES" '"key":"pick-up"'
assert_contains "returns payment"   "$RES" '"key":"payment"'

# -----------------------------------------------------------------------
# 2. Register — happy path
# -----------------------------------------------------------------------
echo ""
echo "── Register Mutation ──"

UNIQUE_EMAIL="smoke-$(date +%s)@test.com"
RES=$(gql 'mutation Register($name:String!,$email:String!,$mobile:String!,$postcode:String!,$services:[String!]!){register(name:$name,email:$email,mobile:$mobile,postcode:$postcode,services:$services){id name email mobile postcode services{key} createdAt updatedAt}}' \
  "{\"name\":\"Smoke Tester\",\"email\":\"$UNIQUE_EMAIL\",\"mobile\":\"0412345678\",\"postcode\":\"2000\",\"services\":[\"delivery\",\"pick-up\"]}")

assert_contains     "creates lead successfully"  "$RES" '"name":"Smoke Tester"'
assert_contains     "returns email"               "$RES" "\"email\":\"$UNIQUE_EMAIL\""
assert_contains     "returns delivery service"    "$RES" '"key":"delivery"'
assert_contains     "returns pick-up service"     "$RES" '"key":"pick-up"'
assert_contains     "returns createdAt"           "$RES" '"createdAt"'
assert_contains     "returns updatedAt"           "$RES" '"updatedAt"'
assert_not_contains "no errors"                   "$RES" '"errors"'

LEAD_ID=$(echo "$RES" | python3 -c "import json,sys; print(json.load(sys.stdin)['data']['register']['id'])")

# -----------------------------------------------------------------------
# 3. Register — duplicate email (idempotency)
# -----------------------------------------------------------------------
echo ""
echo "── Idempotency: Duplicate Email ──"

RES=$(gql 'mutation Register($name:String!,$email:String!,$mobile:String!,$postcode:String!,$services:[String!]!){register(name:$name,email:$email,mobile:$mobile,postcode:$postcode,services:$services){id}}' \
  "{\"name\":\"Duplicate\",\"email\":\"$UNIQUE_EMAIL\",\"mobile\":\"0411111111\",\"postcode\":\"3000\",\"services\":[\"payment\"]}")

assert_contains "rejects duplicate email"       "$RES" '"errors"'
assert_contains "error says already exists"      "$RES" 'already exists'
assert_contains "error code is CONFLICT"         "$RES" '"code":"CONFLICT"'

# -----------------------------------------------------------------------
# 4. Register — validation failures (required fields regression)
# -----------------------------------------------------------------------
echo ""
echo "── Validation: Required Fields ──"

RES=$(gql 'mutation{register(name:"",email:"a@b.com",mobile:"0412345678",postcode:"2000",services:["delivery"]){id}}')
assert_contains "rejects empty name"            "$RES" '"errors"'

RES=$(gql 'mutation{register(name:"X",email:"not-an-email",mobile:"0412345678",postcode:"2000",services:["delivery"]){id}}')
assert_contains "rejects invalid email"         "$RES" '"errors"'

RES=$(gql 'mutation{register(name:"X",email:"v@v.com",mobile:"123",postcode:"2000",services:["delivery"]){id}}')
assert_contains "rejects invalid mobile"        "$RES" '"errors"'

RES=$(gql 'mutation{register(name:"X",email:"w@w.com",mobile:"0412345678",postcode:"abc",services:["delivery"]){id}}')
assert_contains "rejects invalid postcode"      "$RES" '"errors"'

RES=$(gql 'mutation{register(name:"X",email:"x@x.com",mobile:"0412345678",postcode:"2000",services:[]){id}}')
assert_contains "rejects empty services"        "$RES" '"errors"'

# Schema level: omit required arguments entirely
RES=$(gql 'mutation{register(email:"a@b.com",mobile:"0412345678",postcode:"2000",services:["delivery"]){id}}')
assert_contains "schema rejects missing name"     "$RES" '"errors"'

RES=$(gql 'mutation{register(name:"X",mobile:"0412345678",postcode:"2000",services:["delivery"]){id}}')
assert_contains "schema rejects missing email"    "$RES" '"errors"'

RES=$(gql 'mutation{register(name:"X",email:"a@b.com",postcode:"2000",services:["delivery"]){id}}')
assert_contains "schema rejects missing mobile"   "$RES" '"errors"'

RES=$(gql 'mutation{register(name:"X",email:"a@b.com",mobile:"0412345678",services:["delivery"]){id}}')
assert_contains "schema rejects missing postcode" "$RES" '"errors"'

RES=$(gql 'mutation{register(name:"X",email:"a@b.com",mobile:"0412345678",postcode:"2000"){id}}')
assert_contains "schema rejects missing services" "$RES" '"errors"'

# -----------------------------------------------------------------------
# 5. Register — unknown service type (service type regression)
# -----------------------------------------------------------------------
echo ""
echo "── Service Type Regression ──"

RES=$(gql 'mutation Register($name:String!,$email:String!,$mobile:String!,$postcode:String!,$services:[String!]!){register(name:$name,email:$email,mobile:$mobile,postcode:$postcode,services:$services){id}}' \
  '{"name":"X","email":"unknown-svc@test.com","mobile":"0412345678","postcode":"2000","services":["drone-delivery"]}')
assert_contains "rejects unknown service type"  "$RES" 'Invalid service type'

# -----------------------------------------------------------------------
# 6. Query single lead
# -----------------------------------------------------------------------
echo ""
echo "── Query: Single Lead ──"

RES=$(gql "{ lead(id: $LEAD_ID) { id name email mobile postcode services { key } createdAt updatedAt } }")
assert_contains     "returns correct lead"  "$RES" '"name":"Smoke Tester"'
assert_contains     "includes mobile"       "$RES" '"mobile":"0412345678"'
assert_contains     "includes postcode"     "$RES" '"postcode":"2000"'
assert_contains     "includes services"     "$RES" '"key":"delivery"'
assert_not_contains "no errors"             "$RES" '"errors"'

# Non-existent lead returns null, not an error
RES=$(gql '{ lead(id: 999999) { id } }')
assert_contains     "non-existent returns null"  "$RES" '"lead":null'
assert_not_contains "no errors for missing lead" "$RES" '"errors"'

# -----------------------------------------------------------------------
# 7. Leads list — pagination & sorting regression
# -----------------------------------------------------------------------
echo ""
echo "── Query: Leads Pagination & Sorting ──"

# Seed a few more leads for pagination testing
for i in 1 2 3 4 5; do
  gql 'mutation Register($name:String!,$email:String!,$mobile:String!,$postcode:String!,$services:[String!]!){register(name:$name,email:$email,mobile:$mobile,postcode:$postcode,services:$services){id}}' \
    "{\"name\":\"Paginate $i\",\"email\":\"paginate-$i-$(date +%s%N)@test.com\",\"mobile\":\"041200000$i\",\"postcode\":\"200$i\",\"services\":[\"delivery\"]}" > /dev/null
  sleep 0.1
done

RES=$(gql '{ leads(limit: 3, offset: 0) { items { id name createdAt } total limit offset } }')
assert_json_eq "page 1 has limit 3"    "$RES" "data.leads.limit"  "3"
assert_json_eq "page 1 offset is 0"   "$RES" "data.leads.offset" "0"
TOTAL_LEADS=$(json_val "$RES" "data.leads.total")

PAGE1_IDS=$(echo "$RES" | python3 -c "import json,sys; d=json.load(sys.stdin); print(','.join(str(i['id']) for i in d['data']['leads']['items']))")

# Verify sorting: newest first within page
PAGE1_SORTED=$(echo "$RES" | python3 -c "
import json,sys
items = json.load(sys.stdin)['data']['leads']['items']
ts = [i['createdAt'] for i in items]
print('yes' if ts == sorted(ts, reverse=True) else 'no')
")
TOTAL=$((TOTAL + 1))
if [ "$PAGE1_SORTED" = "yes" ]; then
  green "  ✓ page 1 sorted newest-first"
  PASS=$((PASS + 1))
else
  red "  ✗ page 1 sorted newest-first"
  FAIL=$((FAIL + 1))
fi

# Page 2
RES=$(gql '{ leads(limit: 3, offset: 3) { items { id name createdAt } total } }')
PAGE2_IDS=$(echo "$RES" | python3 -c "import json,sys; d=json.load(sys.stdin); print(','.join(str(i['id']) for i in d['data']['leads']['items']))")

# No overlap between pages
OVERLAP=$(python3 -c "
p1=set('$PAGE1_IDS'.split(','))
p2=set('$PAGE2_IDS'.split(','))
print('yes' if p1 & p2 else 'no')
")
TOTAL=$((TOTAL + 1))
if [ "$OVERLAP" = "no" ]; then
  green "  ✓ no ID overlap between page 1 and page 2"
  PASS=$((PASS + 1))
else
  red "  ✗ pages have overlapping IDs"
  FAIL=$((FAIL + 1))
fi

# Total is consistent
assert_json_eq "total is consistent across pages" "$RES" "data.leads.total" "$TOTAL_LEADS"

# -----------------------------------------------------------------------
# 8. Leads list — filter by service type
# -----------------------------------------------------------------------
echo ""
echo "── Query: Filter by Service Type ──"

RES=$(gql '{ leads(serviceType: "delivery") { items { id services { key } } total } }')
assert_not_contains "no errors on filter"         "$RES" '"errors"'

# Every returned item must have delivery
ALL_HAVE_DELIVERY=$(echo "$RES" | python3 -c "
import json,sys
items = json.load(sys.stdin)['data']['leads']['items']
print('yes' if all('delivery' in [s['key'] for s in i['services']] for i in items) else 'no')
")
TOTAL=$((TOTAL + 1))
if [ "$ALL_HAVE_DELIVERY" = "yes" ]; then
  green "  ✓ all filtered items have delivery service"
  PASS=$((PASS + 1))
else
  red "  ✗ filter returned items without delivery service"
  FAIL=$((FAIL + 1))
fi

# Filter that returns no results
RES=$(gql '{ leads(serviceType: "nonexistent") { items { id } total } }')
assert_json_eq "unknown filter returns 0 total" "$RES" "data.leads.total" "0"

# -----------------------------------------------------------------------
# Summary
# -----------------------------------------------------------------------
echo ""
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
if [ "$FAIL" -eq 0 ]; then
  green "ALL $TOTAL CHECKS PASSED ✓"
else
  red "$FAIL/$TOTAL CHECKS FAILED"
fi
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo ""

exit "$FAIL"
