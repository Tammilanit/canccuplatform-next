"""The rights presets (#964, contracts/admin.md, Granting rights: Presets).

`GET /api/admin/rights/presets` answers the named lists of rights the modules' contracts define,
so Studio grants one in a single `PUT`. The list is admin's (presets.py) and these tests hold it to
the contracts: a module that defines a preset in its contract and is not served here fails.
"""

from __future__ import annotations

import re

import pytest
import yaml
from conftest import ROOT, World, owner_and_member
from jsonschema import Draft202012Validator

from canccu_admin.presets import PRESETS
from canccu_admin.roles import EVENT_ADMIN_RIGHTS, RIGHTS_WRITE

PATH = "/api/admin/rights/presets"
CONTRACTS = ROOT / "contracts"


def answer_schema() -> Draft202012Validator:
    spec = yaml.safe_load((CONTRACTS / "admin.openapi.yaml").read_text(encoding="utf-8"))
    schema = {"$ref": "#/components/schemas/RightsPresets", "components": spec["components"]}
    return Draft202012Validator(schema)


def defined_presets() -> dict[str, str]:
    """Each preset a module's own contract defines (`<module>_<name>` in `contracts/<module>.md`,
    as a `<module>_<name>`: bullet or in a line about a preset), with the contract line that
    defines it. Another contract may mention a preset (matches.md names the tournament's); only
    its module's contract defines it."""
    found: dict[str, str] = {}
    for path in sorted(CONTRACTS.glob("*.md")):
        module = path.stem
        for line in path.read_text(encoding="utf-8").splitlines():
            # The definition form: a bullet `<module>_<name>`: rights (tournament.md, Rights).
            bullet = re.match(rf"\s*[-*]\s+`({module}_[a-z0-9_]+)`:", line)
            if bullet:
                found.setdefault(bullet.group(1), line)
                continue
            # A prose line about a preset names it as a word of its own: a field such as
            # `show_preset` is not a preset definition.
            if not re.search(r"\bpresets?\b", line, re.IGNORECASE):
                continue
            for preset in re.findall(rf"`({module}_[a-z0-9_]+)`", line):
                found.setdefault(preset, line)
    return found


async def test_the_owner_reads_every_preset_as_the_contract_shapes_it(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    owner, _ = await owner_and_member(world, caplog)
    r = await world.browser(owner).get(PATH)
    assert r.status_code == 200
    body = r.json()
    assert list(answer_schema().iter_errors(body)) == []
    by_id = {p["id"]: p for p in body["presets"]}
    assert by_id["screen_crew"] == {
        "id": "screen_crew",
        "module": "screen",
        "rights": [
            "screen.devices.read",
            "screen.devices.pair",
            "screen.devices.write",
            "screen.ticker.write",
            "agenda.items.write",
            "agenda.crew.read",
        ],
    }
    assert by_id["moments_crew"]["rights"] == [
        "moments.read",
        "moments.announce",
        "moments.take",
        "moments.scenes.take",
    ]


async def test_the_presets_need_the_right_to_grant(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    _, member = await owner_and_member(world, caplog)
    assert (await world.browser().get(PATH)).status_code == 401
    r = await world.browser(member).get(PATH)
    assert r.status_code == 403 and "screen_crew" not in r.text


def test_every_preset_a_contract_defines_is_served() -> None:
    defined = defined_presets()
    assert defined, "no contract defines a preset: the pattern no longer finds them"
    assert set(defined) == {p.id for p in PRESETS}


def test_each_preset_holds_the_rights_its_contract_names() -> None:
    defined = defined_presets()
    for preset in PRESETS:
        assert preset.id.startswith(f"{preset.module}_")
        line = defined[preset.id]
        for right in preset.rights:
            assert f"`{right}`" in line, f"{preset.id}: {right} is not in its contract"


def test_a_preset_grants_only_rights_a_member_may_be_granted() -> None:
    for preset in PRESETS:
        assert preset.rights, preset.id
        assert len(set(preset.rights)) == len(preset.rights), preset.id
        # Granting passes on no more than the granter holds, and never the right to grant.
        assert set(preset.rights) <= EVENT_ADMIN_RIGHTS, preset.id
        assert RIGHTS_WRITE not in preset.rights
