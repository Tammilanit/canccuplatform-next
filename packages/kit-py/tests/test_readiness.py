"""The readiness shape every module answers admin with (contracts/admin.md, Before the doors open)."""

from __future__ import annotations

import pytest
from lanstage_kit import ServiceForbidden
from lanstage_kit.readiness import Fix, ReadinessCheck, only_admin, parse_readiness, readiness_body

CHECK = ReadinessCheck(
    id="screen.zones",
    name="Screens",
    severity="minor",
    ready=False,
    text="The café has no screen",
    why="The other three places have one.",
    read_right="screen.devices.read",
    fix=Fix("/admin/screen/devices", "Pair a screen", "screen.devices.pair"),
)


def test_body_is_the_contracts_shape() -> None:
    assert readiness_body([CHECK]) == {
        "checks": [
            {
                "id": "screen.zones",
                "name": "Screens",
                "severity": "minor",
                "ready": False,
                "text": "The café has no screen",
                "why": "The other three places have one.",
                "read_right": "screen.devices.read",
                "fix": {
                    "href": "/admin/screen/devices",
                    "label": "Pair a screen",
                    "right": "screen.devices.pair",
                },
            }
        ]
    }


def test_parse_reads_back_what_the_body_wrote() -> None:
    assert parse_readiness(readiness_body([CHECK])) == [CHECK]


def test_a_severity_outside_the_two_is_refused_when_made() -> None:
    with pytest.raises(ValueError):
        ReadinessCheck("x", "X", "blocker", False, "t", "w", "r", Fix("/", "Fix", "r"))


@pytest.mark.parametrize(
    "answer",
    [None, [], {"checks": "no"}, {"nothing": []}],
)
def test_parse_answers_none_for_nonsense(answer: object) -> None:
    assert parse_readiness(answer) is None


def test_parse_drops_a_malformed_check_and_keeps_the_rest() -> None:
    body = readiness_body([CHECK])
    body["checks"].append({"id": "broken", "severity": "serious"})
    body["checks"].append({**body["checks"][0], "severity": "blocker"})
    body["checks"].append({**body["checks"][0], "ready": "yes"})
    assert parse_readiness(body) == [CHECK]


def test_only_admin_may_read() -> None:
    only_admin("admin")
    with pytest.raises(ServiceForbidden):
        only_admin("screen")
    with pytest.raises(ServiceForbidden):
        only_admin(None)
