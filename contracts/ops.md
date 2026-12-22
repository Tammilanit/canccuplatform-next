# Ops contract

The ops sidecar (#1304, the [step 10 plan](../docs/briefs/step-10-admin-operations.md#plan), D10 B) is the only container of the stack with the Docker socket. It restarts a part, reads its state and reads its last log lines, for admin's Fixes, and nothing else ([modules/ops](../modules/ops/README.md)).

## Who may call
- Only admin, on the internal network, with the kit's service identity ([README.md](README.md#conventions), Internal paths); another module's identity is 403 `service_forbidden`, none is 401 `service_unauthenticated`. The sidecar is on a network of its own with admin (`ops`, internal), so nothing else reaches it.
- Admin offers these to the superadmin only, as typed actions with a guard and an audit entry ([admin.md](admin.md#fixes)).

## Parts
A **part** is a container of the stack's Compose project labelled `lanstage.part=<name>` in `deploy/compose.yml`: the modules that admin's health checks watch (tenants, agenda, notify, screen, theming, moments, bot, pizza, matches, games, tournament). Postgres, Valkey, Caddy, admin, screen's render pool (`screen-render`) and the sidecar carry no label and cannot be restarted or read. A part is found in any state, so a stopped one (`exited`, or `created` after a dependency failed) can be restarted and read; a `docker compose run` container of a part is none. A name that is not exactly one part of this project is 404 `not_a_part`.

## Paths
- `GET /internal/ops/parts/{part}` → `{"part", "state", "health", "started_at", "restart_count"}`: Docker's state (`running`, `restarting`, `exited`, …), its health check's status (`healthy`, `unhealthy`, `starting` or null), when it last started.
- `POST /internal/ops/parts/{part}/restart` restarts it (10 s to stop before it is killed) and answers as `GET`.
- `GET /internal/ops/parts/{part}/logs?lines=` (1 to 200, default 200) → `{"part", "lines"}`, each `{"at", "text"}`, oldest first: its last lines on stdout and stderr, each redacted with the kits' patterns (`redact_line`: bearer tokens, `key=value` secrets, Discord webhook URLs, three-part tokens) before it leaves the sidecar. Another `lines` is 400 `invalid_request`.
- Any other path or method is refused (404 or 405). The Docker runtime not answering is 503 `docker_unavailable`.
