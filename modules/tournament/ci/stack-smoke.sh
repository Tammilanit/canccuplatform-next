#!/usr/bin/env bash
# Tournament's checks against the running stack; CI runs it through scripts/stack-smoke (docs/ci.md#compose).
set -euo pipefail
base=$CANCCU_SMOKE_BASE_URL
t=$(mktemp -d); trap 'rm -rf "$t"' EXIT

echo "-- tournament health through Caddy is ok"
curl -fsS "$base/api/tournament/health" | tee "$t/r.json"; echo
jq -e '.status == "ok"' "$t/r.json"
echo "-- anyone at the event reads the tournaments, without signing in (U15)"
curl -fsS "$base/api/tournament/tournaments" | tee "$t/list.json"; echo
jq -e '.tournaments | type == "array"' "$t/list.json"
echo "-- a signed-out tap is told to sign in, with the link (U12 B)"
code=$(curl -sS -o "$t/me.json" -w '%{http_code}' "$base/api/tournament/me/sessions")
[ "$code" = 401 ] || { echo "expected 401, got $code"; cat "$t/me.json"; exit 1; }
jq -e '.error.code == "not_signed_in" and (.error.sign_in_url | startswith("/admin/sign-in"))' "$t/me.json"
echo "-- My sessions is a page under /tournament/"
code=$(curl -sS -o "$t/page.html" -w '%{http_code}' "$base/tournament/")
[ "$code" = 200 ] || { echo "expected 200, got $code"; exit 1; }
grep -q "My sessions" "$t/page.html"
echo "-- the crew page sends a signed-out visitor to sign in"
code=$(curl -sS -o /dev/null -w '%{http_code}' "$base/tournament/crew")
[ "$code" = 303 ] || { echo "expected 303, got $code"; exit 1; }
