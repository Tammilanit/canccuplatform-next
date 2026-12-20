#!/usr/bin/env bash
# Tournament's checks against the running stack; CI runs it through scripts/stack-smoke (docs/ci.md#compose).
set -euo pipefail
base=$LANSTAGE_SMOKE_BASE_URL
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
echo "-- the dev-only test run: S4 to the last call, one run at a time, then cleaned up (#1041)"
read -ra compose <<< "$LANSTAGE_SMOKE_COMPOSE_ARGS"
test_run() { docker compose "${compose[@]}" exec -T tournament node dist/test-run-cli.js "$@"; }
test_run start --scenario S4 --phase last_call --crew sim | tee "$t/start.txt"
run=$(sed -n 's/^run \([a-z0-9]*\):.*/\1/p' "$t/start.txt" | head -1)
grep -q "/tournament/crew?t=" "$t/start.txt"
if test_run start --scenario S1 --crew sim > "$t/again.txt" 2>&1; then
  echo "a second start was not refused"; exit 1
fi
grep -q "cleanup first" "$t/again.txt"
for _ in $(seq 1 36); do
  test_run status > "$t/status.txt"
  grep -q "^seen: .*last_call" "$t/status.txt" && break
  sleep 5
done
grep -q "^seen: .*last_call" "$t/status.txt" || { cat "$t/status.txt"; exit 1; }
# The whole answer, its errors too, then the verdict: a cleanup that does not end with `clean`
# names what is left above the failure (#1163).
cleanup() {
  test_run cleanup "$@" > "$t/clean.txt" 2>&1 || true
  cat "$t/clean.txt"
  [ "$(tail -1 "$t/clean.txt")" = clean ] || { echo "the cleanup did not end with clean: what it left is above"; exit 1; }
}
cleanup
cleanup --run "$run"
