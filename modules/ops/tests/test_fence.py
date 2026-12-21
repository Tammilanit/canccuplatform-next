"""The fence (D10 B): only list-by-label, inspect, restart and logs ever reach the Docker socket,
and only for containers labelled `lanstage.part` in the sidecar's own Compose project."""

from __future__ import annotations

import httpx
import pytest
from fake_docker import Box, FakeDocker, part

from lanstage_ops.docker import DockerApi, NotAPart, Refused


def api(fake: FakeDocker, project: str = "lanstage") -> DockerApi:
    return DockerApi(
        httpx.AsyncClient(transport=fake.transport(), base_url="http://docker"), project
    )


@pytest.mark.parametrize(
    ("method", "path"),
    [
        ("DELETE", "/containers/abc"),
        ("POST", "/containers/abc/kill"),
        ("POST", "/containers/abc/stop"),
        ("POST", "/containers/abc/exec"),
        ("POST", "/containers/create"),
        ("POST", "/containers/abc/restart/../exec"),
        ("GET", "/images/json"),
        ("GET", "/containers/abc/archive"),
        ("POST", "/exec/abc/start"),
        ("GET", "/containers/abc/logs?follow=1"),
        ("GET", "/_ping"),
    ],
)
async def test_every_other_docker_call_is_refused_before_the_socket(method: str, path: str) -> None:
    fake = FakeDocker([part("screen", ident="abc")])
    with pytest.raises(Refused):
        await api(fake).call(method, path)
    assert fake.seen == []


async def test_a_container_without_the_label_is_not_a_part() -> None:
    fake = FakeDocker([Box("pg", {"com.docker.compose.project": "lanstage"})])
    with pytest.raises(NotAPart):
        await api(fake).restart("postgres")
    assert fake.restarted == []


async def test_another_projects_part_is_not_ours() -> None:
    fake = FakeDocker([part("screen", project="other")])
    with pytest.raises(NotAPart):
        await api(fake).restart("screen")
    assert fake.restarted == []


async def test_a_list_answer_naming_an_unlabelled_container_is_refused() -> None:
    """Belt and braces: the id the list gives is inspected and its labels checked again, so a
    filter Docker ignored never reaches restart."""
    fake = FakeDocker([Box("pg", {"com.docker.compose.project": "lanstage"})])

    async def wrong_list(_part: str) -> list[str]:
        return ["pg"]

    docker = api(fake)
    docker.ids = wrong_list  # type: ignore[method-assign,assignment]
    with pytest.raises(NotAPart):
        await docker.restart("screen")
    assert fake.restarted == []


async def test_two_containers_for_one_part_are_refused() -> None:
    fake = FakeDocker([part("screen", ident="a"), part("screen", ident="b")])
    with pytest.raises(NotAPart):
        await api(fake).restart("screen")
    assert fake.restarted == []


async def test_restart_inspects_then_restarts_the_one_part() -> None:
    fake = FakeDocker([part("screen", ident="abc"), part("bot", ident="def")])
    await api(fake).restart("screen")
    assert fake.restarted == ["abc"]
    assert [m for m, _ in fake.seen] == ["GET", "GET", "POST", "GET", "GET"]
    assert fake.seen[2] == ("POST", "/containers/abc/restart")


async def test_a_stopped_part_is_found_restarted_and_read() -> None:
    """A part stopped by hand, or left `created` after a dependency failed, is the one most in
    need of Restart and Logs: the list asks for every state, not only running ones."""
    fake = FakeDocker([part("screen", ident="abc", state="exited")])
    fake.boxes[0].log = [(2, "2026-12-21T09:00:01.000000000Z fatal: no database")]
    assert (await api(fake).inspect("screen"))["State"]["Status"] == "exited"
    await api(fake).restart("screen")
    assert fake.restarted == ["abc"]
    [line] = await api(fake).logs("screen", 200)
    assert line.text == "fatal: no database"


async def test_a_one_off_container_of_the_part_is_not_a_second_one() -> None:
    """A stale `docker compose run screen …` carries the part's labels too; it is never counted,
    so the part stays one container and is restarted, never refused as scaled."""
    fake = FakeDocker([part("screen", ident="abc"), part("screen", ident="run1", oneoff=True)])
    await api(fake).restart("screen")
    assert fake.restarted == ["abc"]
