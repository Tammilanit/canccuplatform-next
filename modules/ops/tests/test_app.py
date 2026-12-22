"""The sidecar's own API: admin only, three verbs, a part's last lines redacted (D10, D12)."""

from __future__ import annotations

import httpx
import pytest
from fake_docker import Box, FakeDocker, part
from lanstage_kit import ServiceIdentity
from starlette.testclient import TestClient

from lanstage_ops.app import create_app
from lanstage_ops.docker import DockerApi

KEY = b"k" * 32


def client(fake: FakeDocker) -> TestClient:
    docker = DockerApi(
        httpx.AsyncClient(transport=fake.transport(), base_url="http://docker"), "lanstage"
    )
    return TestClient(create_app(docker, ServiceIdentity("ops", KEY), version="dev"))


def signed(caller: str = "admin") -> dict[str, str]:
    return ServiceIdentity(caller, KEY).headers("ops")


@pytest.fixture
def fake() -> FakeDocker:
    screen = part("screen", ident="abc")
    screen.log = [
        (1, "2026-12-21T09:00:01.000000000Z info started"),
        (2, "2026-12-21T09:00:02.000000000Z info Authorization: Bearer abcdef1234567890"),
        (1, "2026-12-21T09:00:03.000000000Z warn password=hunter2 refused"),
    ]
    return FakeDocker([screen, Box("pg", {"com.docker.compose.project": "lanstage"})])


def test_only_admin_may_call(fake: FakeDocker) -> None:
    c = client(fake)
    assert c.get("/internal/ops/parts/screen").status_code == 401
    refused = c.post("/internal/ops/parts/screen/restart", headers=signed("screen"))
    assert refused.status_code == 403
    assert refused.json()["error"]["code"] == "service_forbidden"
    assert fake.restarted == []


def test_inspect_answers_the_state(fake: FakeDocker) -> None:
    body = client(fake).get("/internal/ops/parts/screen", headers=signed()).json()
    assert body == {
        "part": "screen",
        "state": "running",
        "health": "healthy",
        "started_at": "2026-12-21T09:00:00.123456Z",
        "restart_count": 0,
    }


def test_restart_answers_the_state_after(fake: FakeDocker) -> None:
    response = client(fake).post("/internal/ops/parts/screen/restart", headers=signed())
    assert response.status_code == 200
    assert response.json()["part"] == "screen"
    assert fake.restarted == ["abc"]


def test_logs_are_the_last_lines_redacted_oldest_first(fake: FakeDocker) -> None:
    body = client(fake).get("/internal/ops/parts/screen/logs?lines=50", headers=signed()).json()
    assert body["part"] == "screen"
    assert [line["text"] for line in body["lines"]] == [
        "info started",
        "info [redacted]",
        "warn [redacted] refused",
    ]
    assert body["lines"][0]["at"] == "2026-12-21T09:00:01Z"
    assert ("GET", "/containers/abc/logs") in fake.seen


@pytest.mark.parametrize("lines", ["0", "201", "x", "-1"])
def test_lines_are_1_to_200(fake: FakeDocker, lines: str) -> None:
    response = client(fake).get(f"/internal/ops/parts/screen/logs?lines={lines}", headers=signed())
    assert response.status_code == 400
    assert response.json()["error"]["code"] == "invalid_request"


def test_a_container_that_is_no_part_is_404(fake: FakeDocker) -> None:
    for path in ("/internal/ops/parts/postgres", "/internal/ops/parts/pg"):
        response = client(fake).get(path, headers=signed())
        assert response.status_code == 404
        assert response.json()["error"]["code"] == "not_a_part"
    restart = client(fake).post("/internal/ops/parts/postgres/restart", headers=signed())
    assert restart.status_code == 404
    assert fake.restarted == []


@pytest.mark.parametrize(
    ("method", "path"),
    [
        ("POST", "/internal/ops/parts/screen/stop"),
        ("POST", "/internal/ops/parts/screen/kill"),
        ("DELETE", "/internal/ops/parts/screen"),
        ("POST", "/internal/ops/parts/screen/exec"),
        ("GET", "/internal/ops/containers"),
        ("POST", "/internal/ops/parts/Screen;rm/restart"),
    ],
)
def test_any_other_verb_is_refused(fake: FakeDocker, method: str, path: str) -> None:
    response = client(fake).request(method, path, headers=signed())
    assert response.status_code in (400, 404, 405)
    assert fake.restarted == []
    assert all(m == "GET" for m, _ in fake.seen)


def test_health_lists_parts_through_the_fence(fake: FakeDocker) -> None:
    body = client(fake).get("/health").json()
    assert body["module"] == "ops"
    assert body["checks"]["docker"]["status"] == "ok"
