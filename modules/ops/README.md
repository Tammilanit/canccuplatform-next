# ops

The ops sidecar (#1304, step 10 plan D10 B) serves [contracts/ops.md](../../contracts/ops.md): it is the only container that holds the Docker socket, and it lets admin restart a part, read its state and read its last log lines. Nothing else.

## How it works
- **The fence** (`docker.py`): every request to the Docker Engine API goes through `DockerApi.call`, which knows four calls (list containers by label, inspect, restart, logs) and refuses any other before it reaches the socket. Each call on a container finds it by its part name: exactly one container of this Compose project (`LANSTAGE_OPS_PROJECT`) labelled `lanstage.part=<name>`, in any state (a stopped part most needs Restart and Logs) and never a `compose run` one-off, checked again on its own inspect. Postgres, Valkey, Caddy, admin and the sidecar itself carry no such label, so they cannot be restarted or read.
- **Who calls:** only admin, with the kit's service identity (any other caller is 403 `service_forbidden`). The sidecar is on the `ops` network alone with admin (`internal: true`), so no other container can reach it at all.
- **Log lines** are redacted with the kit's patterns (`lanstage_kit.redact_line`, D13) before they leave the sidecar; at most 200, oldest first.
- **Runs as** root in its container only to open the root-owned socket, with every capability dropped, `no-new-privileges` and a read-only filesystem. Holding the socket is as strong as root on the host; the fence and the network are what keep it to the three verbs.

## Checks
```sh
pip install -e '.[dev]' && ruff check . && ruff format --check . && mypy . && pytest
```
`scripts/check-module ops` runs the same, as CI does.

## Environment
| Variable | What |
|---|---|
| `LANSTAGE_OPS_PROJECT` | The Compose project whose parts it may touch (Compose sets it from the project name). |
| `LANSTAGE_SERVICE_KEY` | The stack's service key (the kit's service identity). |
| `LANSTAGE_OPS_SOCKET` | The Docker socket, default `/var/run/docker.sock`. |
