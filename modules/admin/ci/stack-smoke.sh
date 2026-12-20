#!/usr/bin/env bash
# Admin's checks against the running stack; CI runs it through scripts/stack-smoke (docs/ci.md#compose).
set -euo pipefail
base=$LANSTAGE_SMOKE_BASE_URL
t=$(mktemp -d); trap 'rm -rf "$t"' EXIT

echo "-- admin health through Caddy is ok"
curl -fsS "$base/api/admin/health" | tee "$t/r.json"; echo
jq -e '.status == "ok" and .module == "admin" and .checks.postgres.status == "ok"' "$t/r.json"

# The dev sign-in (#1035): the stack runs LANSTAGE_VERSION dev, and this runner reaches Caddy from
# Docker's gateway, never from the tailnet.
echo "-- the dev sign-in refuses a client off the tailnet through Caddy"
code=$(curl -sS -o "$t/r.json" -w '%{http_code}' -X POST -H 'content-type: application/json' \
  -d '{"run": "smoke", "role": "crew"}' "$base/api/admin/dev/sessions")
cat "$t/r.json"; echo
# Two lines: under set -e a failing test before `&&` does not stop the script.
[ "$code" = 403 ]
jq -e '.error.code == "not_on_tailnet"' "$t/r.json"
echo "-- from a tailnet address a simulated player and the crew lead sign in; the revoke ends them"
read -ra compose <<< "$LANSTAGE_SMOKE_COMPOSE_ARGS"
# On admin's own port, with the one X-Forwarded-For Caddy would write for a tailnet client.
docker compose "${compose[@]}" exec -T admin python - <<'PY'
import json
import urllib.error
import urllib.request

BASE = "http://127.0.0.1:8080"
TAILNET = {"x-forwarded-for": "100.101.102.103", "content-type": "application/json"}


def call(method, path, body=None, cookie=None):
    headers = dict(TAILNET, **({"cookie": f"lanstage_session={cookie}"} if cookie else {}))
    data = b"{}" if body is None else json.dumps(body).encode()
    request = urllib.request.Request(BASE + path, data if method == "POST" else None, headers)
    request.method = method
    try:
        with urllib.request.urlopen(request) as r:
            return r.status, json.load(r)
    except urllib.error.HTTPError as e:
        return e.code, json.load(e)


sim = {"run": "smoke", "role": "player", "user_id": "sim-smoke-1"}
status, player = call("POST", "/api/admin/dev/sessions", sim)
assert status == 201 and player["rights"] == [], (status, player)
status, lead = call("POST", "/api/admin/dev/sessions", {"run": "smoke", "role": "lead"})
assert status == 201 and "tournament.settings.write" in lead["rights"], (status, lead)
status, session = call("GET", "/api/admin/session", cookie=lead["session"])
assert status == 200 and session["user"]["id"] == "test-crew", (status, session)
status, revoked = call("POST", "/api/admin/dev/runs/smoke/revoke")
assert status == 200 and sorted(revoked["ended"]) == ["sim-smoke-1", "test-crew"], revoked
for ended in (player, lead):
    assert call("GET", "/api/admin/session", cookie=ended["session"])[0] == 401
print("dev sign-in: player and crew lead signed in, revoked")
PY

# The superadmin hostname (#1301), where CI's stack names one (deploy/compose.ci.yml): through Caddy
# from Docker's gateway it answers nothing but 403, and from a tailnet client only its sign-in.
sa=$(docker compose "${compose[@]}" exec -T admin printenv LANSTAGE_SUPERADMIN_HOSTNAME || true)
if [ -n "$sa" ]; then
  echo "-- the superadmin hostname refuses a client off the tailnet through Caddy"
  code=$(curl -sS -o "$t/sa.json" -w '%{http_code}' -H "host: $sa" "$base/admin/sign-in")
  cat "$t/sa.json"; echo
  [ "$code" = 403 ]
  jq -e '.error.code == "not_on_tailnet"' "$t/sa.json"
  echo "-- on the tailnet it shows its own sign-in, and nothing else of admin's"
  docker compose "${compose[@]}" exec -T -e SA="$sa" admin python - <<'PY'
import os
import urllib.error
import urllib.request


def get(path):
    headers = {"host": os.environ["SA"], "x-forwarded-for": "100.101.102.103"}
    request = urllib.request.Request("http://127.0.0.1:8080" + path, headers=headers)
    try:
        with urllib.request.urlopen(request) as r:
            return r.status, r.read().decode()
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode()


status, page = get("/sign-in")
assert status == 200 and "Superadmin sign-in" in page, (status, page[:200])
assert get("/people")[0] == 404
assert get("/api/admin/session")[0] == 401
print("superadmin hostname: its sign-in on the tailnet, 404 for admin's other pages")
PY
fi
