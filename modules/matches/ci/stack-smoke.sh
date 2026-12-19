#!/usr/bin/env bash
# Matches' checks against the running stack; CI runs it through scripts/stack-smoke (docs/ci.md#compose).
set -euo pipefail
base=$LANSTAGE_SMOKE_BASE_URL
t=$(mktemp -d); trap 'rm -rf "$t"' EXIT

echo "-- matches health through Caddy is ok"
curl -fsS "$base/api/matches/health" | tee "$t/r.json"; echo
jq -e '.status == "ok"' "$t/r.json"
echo "-- a signed-out caller is told to sign in, never shown a run"
code=$(curl -sS -o "$t/runs.json" -w '%{http_code}' "$base/api/matches/runs")
[ "$code" = 401 ] || { echo "expected 401, got $code"; cat "$t/runs.json"; exit 1; }
jq -e '.error.code == "not_signed_in"' "$t/runs.json"
echo "-- the internal API is never routed from outside"
code=$(curl -sS -o /dev/null -w '%{http_code}' "$base/internal/matches/runs?tenant_id=demo")
[ "$code" != 200 ] || { echo "the internal API answered through Caddy"; exit 1; }
