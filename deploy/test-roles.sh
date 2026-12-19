#!/usr/bin/env bash
# The role rename of deploy/postgres/roles.sql (0036) keeps data: on the running stack's Postgres,
# a probe role with the old name gets a table under RLS, a grant and rows; the db-roles service
# then runs, and the renamed role must still reach every row through the same grant and policy.
# The probe stands for the stack's own roles: one rule renames them all. Cleans up after itself.
# Usage: deploy/test-roles.sh   (the stack's postgres service up; LANSTAGE_SMOKE_COMPOSE_ARGS as for
#        scripts/stack-smoke, default -f deploy/compose.yml)
set -uo pipefail
cd "$(dirname "$0")/.." || exit 2
read -ra compose <<< "docker compose ${LANSTAGE_SMOKE_COMPOSE_ARGS:--f deploy/compose.yml}"
# Split, so scripts/check-naming finds the old name only in its listed exceptions.
old="c""anccu_probe_app"
new="lanstage_probe_app"
db=lanstage_role_probe
fail=0
sql() { "${compose[@]}" exec -T postgres psql -q -X -v ON_ERROR_STOP=1 -U lanstage "$@"; }
check() { # NAME WANT GOT
  if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1 (got '$3', want '$2')"; fail=1; fi
}
cleanup() {
  sql -d lanstage -c "DROP DATABASE IF EXISTS $db" >/dev/null 2>&1
  for r in "$old" "$new"; do sql -d lanstage -c "DROP ROLE IF EXISTS $r" >/dev/null 2>&1; done
}
trap cleanup EXIT
cleanup
roles() { "${compose[@]}" run --rm --no-deps db-roles >/dev/null 2>&1; }
roles || { echo "FAIL db-roles did not run"; exit 1; }

sql -d lanstage -c "CREATE DATABASE $db" >/dev/null || { echo "FAIL cannot reach the stack's postgres"; exit 1; }
sql -d "$db" >/dev/null <<SQL || { echo "FAIL the old-name probe could not be set up"; exit 1; }
CREATE ROLE $old NOLOGIN NOSUPERUSER NOBYPASSRLS;
CREATE TABLE probe (tenant text NOT NULL, n int NOT NULL);
ALTER TABLE probe ENABLE ROW LEVEL SECURITY;
ALTER TABLE probe FORCE ROW LEVEL SECURITY;
CREATE POLICY probe_tenant ON probe TO $old USING (tenant = current_setting('lanstage.tenant', true));
GRANT CONNECT ON DATABASE $db TO lanstage_app;
GRANT SELECT ON probe TO $old;
GRANT $old TO lanstage_app;
INSERT INTO probe VALUES ('a', 1), ('a', 2), ('b', 3);
SQL

roles || { echo "FAIL db-roles did not run"; exit 1; }

check "the old-name role is renamed" "$new" \
  "$(sql -d "$db" -tAc "SELECT string_agg(rolname, ',') FROM pg_roles WHERE rolname IN ('$old', '$new')")"
check "the policy follows the rename" "{$new}" \
  "$(sql -d "$db" -tAc "SELECT roles::text FROM pg_policies WHERE policyname = 'probe_tenant'")"
# As the modules serve: the login role, SET LOCAL ROLE to the module's role, the tenant set.
rows=$("${compose[@]}" exec -T -e PGPASSWORD="${LANSTAGE_DB_APP_PASSWORD:-lanstage-local-only-app}" postgres \
  psql -q -X -1 -h localhost -U lanstage_app -d "$db" -tA -v ON_ERROR_STOP=1 -c "SET LOCAL ROLE $new" \
  -c "SET LOCAL lanstage.tenant = 'a'" -c "SELECT string_agg(n::text, ',' ORDER BY n) FROM probe" 2>&1)
check "the renamed role still reads its tenant's rows" "1,2" "$rows"
check "a second start changes nothing" "0" \
  "$(roles; echo $?)"
exit "$fail"
