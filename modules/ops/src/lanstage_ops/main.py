"""Entry point: `python -m lanstage_ops.main` serves on port 8080."""

from __future__ import annotations

import os

import httpx
import uvicorn
from lanstage_kit import ConfigError, ServiceIdentity, create_logger, service_key_from_env

from .app import create_app
from .docker import DockerApi

SOCKET = "/var/run/docker.sock"


def main() -> None:
    create_logger("ops")
    project = os.environ.get("LANSTAGE_OPS_PROJECT", "")
    if not project:
        raise SystemExit("LANSTAGE_OPS_PROJECT must name this stack's Compose project")
    try:
        identity = ServiceIdentity("ops", service_key_from_env())
    except ConfigError as exc:
        raise SystemExit(str(exc)) from exc
    transport = httpx.AsyncHTTPTransport(uds=os.environ.get("LANSTAGE_OPS_SOCKET", SOCKET))
    docker = DockerApi(httpx.AsyncClient(transport=transport, base_url="http://docker"), project)
    version = os.environ.get("LANSTAGE_VERSION", "dev")
    app = create_app(docker, identity, version=version)
    uvicorn.run(app, host="0.0.0.0", port=8080, log_config=None, access_log=False)


if __name__ == "__main__":
    main()
