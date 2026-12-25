#!/usr/bin/env bash
# Notify's checks against the running stack; CI runs it through scripts/stack-smoke (docs/ci.md#compose).
set -euo pipefail
base=$LANSTAGE_SMOKE_BASE_URL
t=$(mktemp -d); trap 'rm -rf "$t"' EXIT

echo "-- notify health through Caddy is ok"
curl -fsS "$base/api/notify/health" | tee "$t/r.json"; echo
jq -e '.status == "ok" and .module == "notify" and .checks.postgres.status == "ok"' "$t/r.json"
echo "-- notify offers the schedule topic, which the agenda registers at start"
# Other modules may register topics of their own; a failed read (notify still starting) is retried.
for _ in $(seq 30); do
  if curl -fsS "$base/api/notify/topics" > "$t/r.json" 2>/dev/null &&
    jq -e '.topics | map(.topic) | index("schedule")' "$t/r.json" >/dev/null; then
    break
  fi
  sleep 2
done
cat "$t/r.json"; echo
jq -e '.topics | map(.topic) | index("schedule")' "$t/r.json"
echo "-- notify answers the VAPID public key of ci/stack-env.sh's private key"
curl -fsS "$base/api/notify/push-key" | tee "$t/r.json"; echo
jq -e '.vapid_public_key | test("^B[A-Za-z0-9_-]{86}$")' "$t/r.json"
echo "-- the event's base address is its front door, from notify through Caddy (#750)"
# The demo event is open, so the front door is Now (#1557); a guest's way in is More's Sign in.
curl -fsS "$base/" > "$t/front.html"
grep -c '<main class="lanstage-now"' "$t/front.html"
grep -c 'data-hub="sign_in"' "$t/front.html"
