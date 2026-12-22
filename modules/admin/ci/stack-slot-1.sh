#!/usr/bin/env bash
# The step 10 gate's slot 1, a part down (#1406; docs/briefs/step-10-admin-operations.md, The step
# 10 gate), against the CI stack's fake Discord (deploy/compose.ci.yml). scripts/demo-stack-test
# runs it with admin's and the bot's tests: only that stack has fake-discord, which
# scripts/stack-smoke's plain stack lacks. Run from the repo root, with LANSTAGE_DEMO_COMPOSE as
# demo-stack-test's. Prints each step; exits non-zero on the first that fails.
#
# A superadmin (admin account, tenants' flag with Discord two-factor, a platform session) and an
# event member are seeded, and the platform guild bound to a fake-Discord guild made now, as the
# superadmin's bind would. With the demo event live a part stops: one platform incident, one
# message; its Acknowledge, pressed as the superadmin, acks it; no other message follows; the part
# back closes it and edits that message to "back". Platform incidents are acked by a superadmin,
# as #1303 built them (#1406's open point for the gate's text).
set -euo pipefail
read -ra compose <<< "${LANSTAGE_DEMO_COMPOSE:-docker compose -f deploy/compose.yml -f deploy/compose.ci.yml}"
# The demo event's hostname, as scripts/demo-stack-test takes it; its tenant is read from it.
demo_host=${LANSTAGE_DEMO_HOST:-demo.localhost}
if ! [[ $demo_host =~ ^[A-Za-z0-9.-]+$ ]]; then
  echo "LANSTAGE_DEMO_HOST is no hostname: $demo_host" >&2
  exit 2
fi
# No other part's health asks matches, so stopping it opens exactly one incident. Each run flips
# it twice: a run within 10 minutes of the last finds it "keeps changing" (four flips), which holds
# the recovery 5 minutes and fails the last step, so wait that long between runs on one stack.
part=matches
name=Matches  # as its alerts name it
app=100000000000000002  # the CI stack's shared application (deploy/compose.ci.yml)
sa_discord=100000000000001406
member_discord=100000000000001407
sa_cookie=$(openssl rand -hex 24)
member_cookie=$(openssl rand -hex 24)
guild=
channel=
message=

sql() {
  "${compose[@]}" exec -T postgres psql -U lanstage -d lanstage -v ON_ERROR_STOP=1 -qtA "$@"
}
# in_admin <<'PY' … PY: Python after the prelude below, on admin's own port with the
# X-Forwarded-For Caddy writes for a tailnet client (as stack-smoke.sh's dev sign-in), and
# fake-discord by its service name.
in_admin() {
  "${compose[@]}" exec -T -e SA_COOKIE="$sa_cookie" -e MEMBER_COOKIE="$member_cookie" \
    -e GUILD="$guild" -e CHANNEL="$channel" -e PART="$part" -e NAME="$name" \
    -e APP="$app" -e SA_DISCORD="$sa_discord" -e MESSAGE="$message" -e DEMO_HOST="$demo_host" \
    admin python - < <(printf '%s\n' "$PRELUDE"; cat)
}
PRELUDE=$(cat <<'PY'
import json, os, time, urllib.error, urllib.request

ADMIN, FAKE = "http://127.0.0.1:8080", "http://fake-discord:8080"
SA_HOST = os.environ.get("LANSTAGE_SUPERADMIN_HOSTNAME", "")
NAME = os.environ["NAME"]  # the part as its alerts name it


class Keep(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def http(method, url, body=None, headers=None):
    data = None if body is None else json.dumps(body).encode()
    sent = {"content-type": "application/json", **(headers or {})}
    request = urllib.request.Request(url, data, sent, method=method)
    try:
        with urllib.request.build_opener(Keep).open(request, timeout=10) as r:
            status, headers, text = r.status, r.headers, r.read().decode()
    except urllib.error.HTTPError as e:
        status, headers, text = e.code, e.headers, e.read().decode()
    try:
        return status, headers, json.loads(text)
    except ValueError:
        return status, headers, text


def platform(method, path, cookie, client="100.101.102.103"):
    headers = {"host": SA_HOST, "x-forwarded-for": client, "cookie": "lanstage_session=" + cookie}
    return http(method, ADMIN + path, None, headers)


def open_incident():
    """The open incidents' answer, and the part's among them or None."""
    path = "/api/admin/platform/incidents?state=open"
    status, _, body = platform("GET", path, os.environ["SA_COOKIE"])
    assert status == 200, (status, body)
    mine = [i for i in body["incidents"] if i["subject"] == "part:" + os.environ["PART"]]
    return body, (mine[0] if mine else None)


def messages():
    path = "/_fake/messages?channel_id=" + os.environ["CHANNEL"]
    status, _, body = http("GET", FAKE + path)
    assert status == 200, (status, body)
    return body["messages"]


def ours(message_id):
    """The incident's message, and the messages posted after it."""
    posted = messages()
    at = next(i for i, m in enumerate(posted) if m["id"] == message_id)
    return posted[at], posted[at + 1:]


def repeats(message_id, after):
    """A reply to the message (a reminder) or another message about the part. Other parts'
    alerts may come too: one of them queued earlier goes out once the channel is bound."""
    return [m for m in after if (m.get("message_reference") or {}).get("message_id") == message_id
            or any(e.get("title", "").startswith(NAME + " ") for e in m.get("embeds") or [])]


def labels(message):
    return [b["label"] for row in message["components"] for b in row["components"]]


def wait(what, probe, seconds):
    for _ in range(seconds):
        found = probe()
        if found:
            return found
        time.sleep(1)
    raise SystemExit(f"timed out after {seconds} s: {what}")
PY
)

# A platform binding already there (made by hand on a kept local stack) is put back afterwards:
# the slot binds its own guild over it. The slot's PUT owed and settled a removal of `/platform`
# from that guild, so its registration is owed again with it, and the bot's sweep writes it back.
kept=$(sql -c "SELECT row_to_json(b) FROM bot_platform_binding b")
cleanup() {
  # The part comes back whatever failed, so the tests after this one find the whole stack.
  "${compose[@]}" start "$part" > /dev/null 2>&1 || true
  sql -v kept="$kept" > /dev/null 2>&1 <<'SQL' || true
BEGIN;
DELETE FROM bot_platform_binding;
INSERT INTO bot_platform_binding
  SELECT * FROM json_populate_record(NULL::bot_platform_binding, NULLIF(:'kept', '')::json)
  WHERE :'kept' <> '';
INSERT INTO bot_platform_commands (guild_id, wanted, since)
  SELECT NULLIF(:'kept', '')::json ->> 'guild_id', true, now() WHERE :'kept' <> ''
  ON CONFLICT (guild_id) DO UPDATE SET wanted = true, since = EXCLUDED.since;
DELETE FROM admin_sessions WHERE user_id IN ('u_slot1_sa', 'u_slot1_member');
COMMIT;
SQL
}
trap cleanup EXIT

echo "-- the platform guild: a fake-Discord guild with an alerts channel, bound for the platform"
made=$("${compose[@]}" exec -T fake-discord python -I -c 'import json, urllib.request as u
body = {"name": "Platform Server", "application_id": "'"$app"'", "bot_permissions": 268528656,
        "channels": ["platform-alerts"]}
ask = u.Request("http://127.0.0.1:8080/_fake/guilds", json.dumps(body).encode(),
                {"content-type": "application/json"})
made = json.load(u.urlopen(ask))
print(made["guild_id"], made["channels"]["platform-alerts"])')
read -r guild channel <<< "$made"

echo "-- a superadmin with Discord two-factor and an event member, each with a session"
# Superuser writes, as scripts/demo-screenshots-health.sql seeds Stack health's superadmin:
# admin's account, tenants' registry (the flag and two-factor, read at every lookup, #1301) and
# the sessions, stored as their hashes. The binding is the row the bot's PUT writes.
sql <<SQL
BEGIN;
INSERT INTO admin_users (id, discord_id, name, handle, created_at, last_seen_at) VALUES
  ('u_slot1_sa', '$sa_discord', 'Slot One Superadmin', 'slot.one', now(), now()),
  ('u_slot1_member', '$member_discord', 'Slot One Member', 'slot.member', now(), now())
  ON CONFLICT (discord_id) DO NOTHING;
INSERT INTO admin_roles (user_id, role, granted_at) VALUES ('u_slot1_member', 'admin', now())
  ON CONFLICT (user_id) DO NOTHING;
INSERT INTO users (id, discord_id, name, mfa_enabled, superadmin, audit_ref)
  VALUES ('u_slot1_sa', '$sa_discord', 'Slot One Superadmin', true, true, 'aud_slot1_sa')
  ON CONFLICT (discord_id) DO UPDATE SET superadmin = true, mfa_enabled = true;
INSERT INTO admin_sessions (id_hash, user_id, created_at, last_seen_at, expires_at, platform,
                            mfa_enabled) VALUES
  (encode(sha256('$sa_cookie'::bytea), 'hex'), 'u_slot1_sa', now(), now(),
   now() + interval '1 hour', true, true),
  (encode(sha256('$member_cookie'::bytea), 'hex'), 'u_slot1_member', now(), now(),
   now() + interval '1 hour', false, false);
INSERT INTO bot_platform_binding (guild_id, alerts_channel_id, alert_role_id, bound_by, bound_at)
  VALUES ('$guild', '$channel', NULL, 'u_slot1_sa', now())
  ON CONFLICT (only_row) DO UPDATE SET guild_id = EXCLUDED.guild_id,
    alerts_channel_id = EXCLUDED.alerts_channel_id, alert_role_id = NULL,
    bound_by = EXCLUDED.bound_by, bound_at = EXCLUDED.bound_at;
COMMIT;
SQL

echo "-- Stack health opens for the superadmin on the tailnet; not off it, nor for a member"
in_admin <<'PY'
assert SA_HOST, "admin has no superadmin hostname on this stack"
status, _, page = platform("GET", "/stack", os.environ["SA_COOKIE"])
assert status == 200 and "Stack health" in page, (status, str(page)[:300])
status, _, body = platform("GET", "/stack", os.environ["SA_COOKIE"], client="203.0.113.9")
assert status == 403 and body["error"]["code"] == "not_on_tailnet", (status, body)
status, headers, _ = platform("GET", "/stack", os.environ["MEMBER_COOKIE"])
assert status == 303 and headers["location"] == "/admin/sign-in", (status, dict(headers))
status, _, body = platform("GET", "/api/admin/platform/incidents", os.environ["MEMBER_COOKIE"])
assert status == 401, (status, body)
# A member indeed: on the event's own hostname the same session holds the event's rights.
member = {"host": os.environ["DEMO_HOST"], "x-forwarded-for": "100.101.102.103",
          "cookie": "lanstage_session=" + os.environ["MEMBER_COOKIE"]}
status, _, body = http("GET", ADMIN + "/api/admin/session", None, member)
assert status == 200 and "admin.alerts.ack" in body["rights"], (status, body)
print("Stack health: 200 for the superadmin, 403 off the tailnet, sign-in for the member")
PY

echo "-- the demo event is live, so platform alerts are sent; nothing is open for the part yet"
tenant=$(sql -c "SELECT tenant_id FROM hostnames WHERE hostname = '$demo_host'")
# Two commands, not one and-list: under set -e a failed test before the last `&&` stops nothing.
[ -n "$tenant" ] || { echo "no tenant for $demo_host" >&2; exit 1; }
[ "$(sql -c "SELECT status FROM tenants WHERE id = '$tenant'")" = live ]
in_admin <<'PY'
body, mine = open_incident()
assert body["in_window"] is True and mine is None, body
PY

echo "-- $part stops: one platform incident opens and fake Discord gets one message for it"
"${compose[@]}" stop "$part" > /dev/null 2>&1
said=$(in_admin <<'PY'
incident = wait("a part_down incident for the part", lambda: open_incident()[1], 120)
assert incident["kind"] == "part_down" and incident["acked_at"] is None, incident


def for_incident():
    return [m for m in messages() if any(incident["id"] in b.get("custom_id", "")
                                         for row in m["components"] for b in row["components"])]


found = wait("the incident's message in the platform channel", for_incident, 90)
assert len(found) == 1, found
time.sleep(5)  # a second message (a repeat, a reminder) would come within the sender's round
message, after = ours(found[0]["id"])
assert repeats(message["id"], after) == [], repeats(message["id"], after)
assert message["embeds"][0]["title"] == NAME + " is down", message["embeds"]
assert labels(message) == ["Acknowledge", "Mute 1 h"], labels(message)
print(incident["id"] + ": " + message["embeds"][0]["title"] + ", one message")
print("MESSAGE " + message["id"])
PY
)
grep -v '^MESSAGE ' <<< "$said"
message=$(sed -n 's/^MESSAGE //p' <<< "$said")

echo "-- its Acknowledge, pressed as the superadmin, acks it; no reminder follows"
in_admin <<'PY'
message = ours(os.environ["MESSAGE"])[0]
ack = next(b["custom_id"] for row in message["components"] for b in row["components"]
           if b["label"] == "Acknowledge")
press = {"id": "100000000000009001", "token": "slot1-ack", "type": 3,
         "application_id": os.environ["APP"], "guild_id": os.environ["GUILD"],
         "channel_id": os.environ["CHANNEL"],
         "member": {"user": {"id": os.environ["SA_DISCORD"], "username": "slot.one"}},
         "data": {"custom_id": ack, "component_type": 2}, "message": {"id": message["id"]},
         "locale": "en-US"}
dispatch = {"application_id": os.environ["APP"], "t": "INTERACTION_CREATE", "d": press}
status, _, sent = http("POST", FAKE + "/_fake/dispatch", dispatch)
assert status == 200 and sent["sent"] >= 1, (status, sent)


def acked_incident():
    incident = open_incident()[1]
    return incident if incident and incident["acked_at"] else None


def acked_message():
    message = ours(os.environ["MESSAGE"])[0]
    fields = message["embeds"][0].get("fields") or []
    return message if any(f["value"] == "Down, acked" for f in fields) else None


incident = wait("the incident acked", acked_incident, 30)
assert incident["acked_by"] == "u_slot1_sa", incident
message = wait("the message edited to acked", acked_message, 30)
assert labels(message) == ["Mute 1 h"], labels(message)
after = ours(os.environ["MESSAGE"])[1]
assert repeats(message["id"], after) == [], repeats(message["id"], after)
print("acked by the superadmin; the message says so and keeps only Mute 1 h")
PY

echo "-- $part starts again: the incident closes and the message says it is back"
"${compose[@]}" start "$part" > /dev/null 2>&1
in_admin <<'PY'
wait("the incident closed", lambda: open_incident()[1] is None, 120)


def back():
    message = ours(os.environ["MESSAGE"])[0]
    return message if message["embeds"][0]["title"] == NAME + " is back" else None


message = wait("the message edited to back", back, 60)
embed = message["embeds"][0]
assert embed["description"].startswith("Back after "), embed
assert message["components"] == [], message["components"]
after = ours(os.environ["MESSAGE"])[1]
assert repeats(message["id"], after) == [], repeats(message["id"], after)
print(embed["title"] + ": " + embed["description"] + "; still one message")
PY
echo "slot 1: passed"
