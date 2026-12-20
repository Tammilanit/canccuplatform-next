#!/usr/bin/env bash
# Games' checks against the running stack; CI runs it through scripts/stack-smoke (docs/ci.md#compose).
set -euo pipefail
base=$LANSTAGE_SMOKE_BASE_URL
t=$(mktemp -d); trap 'rm -rf "$t"' EXIT

echo "-- games health through Caddy is ok"
curl -fsS "$base/api/games/health" | tee "$t/r.json"; echo
jq -e '.status == "ok"' "$t/r.json"
echo "-- the demo event's catalogue answers, in the contract's shape"
curl -fsS "$base/api/games/catalogue" | tee "$t/c.json"; echo
jq -e '(.catalogue_version | type) == "number" and (.games | type) == "array" and (.featured | type) == "array"' "$t/c.json"
echo "-- the search finds a game of the demo's stand-in list, and only listed games"
for _ in $(seq 1 30); do
  curl -fsS "$base/api/games/catalogue?q=space%20pilots" > "$t/s.json"
  jq -e '.games | length > 0' "$t/s.json" >/dev/null && break
  sleep 1
done
jq -e '.games[0].id == "g_100000000000000002" and .games[0].name == "Space Pilots"' "$t/s.json"
curl -fsS "$base/api/games/catalogue?q=not%20a%20listed%20game" | jq -e '.games == []'
echo "-- ignoring needs a right"
code=$(curl -sS -o "$t/i.json" -w '%{http_code}' -X PUT "$base/api/games/catalogue/g_100000000000000006/ignored")
[ "$code" = 401 ] || { echo "expected 401, got $code"; cat "$t/i.json"; exit 1; }
echo "-- the internal API is never routed from outside"
code=$(curl -sS -o /dev/null -w '%{http_code}' "$base/internal/games/list")
[ "$code" != 200 ] || { echo "the internal API answered through Caddy"; exit 1; }
echo "-- the organiser's Games page sends a guest to sign in and back (#1266)"
curl -sS -o /dev/null -D "$t/h.txt" "$base/games/crew"
grep -qE '^HTTP/[0-9.]+ 303' "$t/h.txt" || { echo "expected 303"; cat "$t/h.txt"; exit 1; }
grep -qiF 'location: /admin/sign-in?next=%2Fgames%2Fcrew' "$t/h.txt" || { cat "$t/h.txt"; exit 1; }
echo "-- its stylesheet is served, and the strip is no second way into the API"
curl -fsS -o /dev/null "$base/games/static/games-crew.css"
code=$(curl -sS -o /dev/null -w '%{http_code}' "$base/games/api/games/catalogue")
[ "$code" = 404 ] || { echo "expected 404, got $code"; exit 1; }
