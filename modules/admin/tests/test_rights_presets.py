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

from lanstage_admin.presets import PRESETS
from lanstage_admin.roles import EVENT_ADMIN_RIGHTS, RIGHTS_WRITE

PATH = "/api/admin/rights/presets"
CONTRACTS = ROOT / "contracts"


def answer_schema() -> Draft202012Validator:
    spec = yaml.safe_load((CONTRACTS / "admin.openapi.yaml").read_text(encoding="utf-8"))
    schema = {"$ref": "#/components/schemas/RightsPresets", "components": spec["components"]}
    return Draft202012Validator(schema)


RIGHT = r"`[a-z]+\.[a-z0-9_.]+`"
# The rights a preset lists: the first run of rights joined by commas, "and" or white space, so a
# right the same paragraph names afterwards (the right to grant it) is not the preset's.
RIGHTS_RUN = re.compile(rf"{RIGHT}(?:(?:\s*,\s*(?:and\s+)?|\s+and\s+|\s+){RIGHT})*")
BULLET = re.compile(r"\s*[-*]\s")


def blocks(text: str) -> list[str]:
    """Paragraphs, and each bullet with its continuation lines: a definition wrapped over lines
    stays whole, and two bullets never share one."""
    found: list[list[str]] = []
    current: list[str] = []
    for line in text.splitlines():
        if not line.strip() or line.lstrip().startswith("#") or BULLET.match(line):
            if current:
                found.append(current)
            current = [line] if line.strip() and not line.lstrip().startswith("#") else []
        else:
            current.append(line)
    if current:
        found.append(current)
    return ["\n".join(b) for b in found]


# Admin's presets the step 10 plan names without a prefix (U1); only admin.md defines them.
UNPREFIXED = ("on_duty",)


def defined_presets(texts: dict[str, str] | None = None) -> dict[str, tuple[str, ...]]:
    """Each preset a module's own contract defines (`<module>_<name>` in `contracts/<module>.md`),
    with the rights it lists. Another contract may mention a preset (matches.md names the
    tournament's); only its module's contract defines it. `texts` (module → contract text) stands
    in for the contracts in the parser's own tests.

    A preset is a `<module>_<name>` in a block that says "preset", or one in a definition's shape
    (`` `<module>_<name>`: `<right>` ``, a bullet or not). "Preset" means other things too (a
    field such as `show_preset`, moments' scene presets), so an own name in such a block must
    list rights: a preset whose rights cannot be read fails the run instead of going unserved."""
    if texts is None:
        texts = {p.stem: p.read_text(encoding="utf-8") for p in sorted(CONTRACTS.glob("*.md"))}
    found: dict[str, tuple[str, ...]] = {}
    for module, text in texts.items():
        own = rf"{module}_[a-z0-9_]+" + ("|" + "|".join(UNPREFIXED) if module == "admin" else "")
        name = re.compile(rf"`({own})`")
        shape = re.compile(rf"`({own})`\)?\**:\s*{RIGHT}")
        for block in blocks(text):
            about_presets = re.search(r"\bpresets?\b", block, re.IGNORECASE) is not None
            presets = [
                m for m in name.finditer(block) if about_presets or shape.match(block, m.start())
            ]
            names = {m.group(1) for m in presets}
            for m in presets:
                # One preset: the block's first list of rights, wherever its name stands. Several:
                # each the list after its own name.
                run = RIGHTS_RUN.search(block, 0 if len(names) == 1 else m.end())
                if run is None:
                    pytest.fail(f"{module}.md: cannot read the rights of the preset {m.group(1)}")
                rights = tuple(r.strip("`") for r in re.findall(RIGHT, run.group(0)))
                found.setdefault(m.group(1), rights)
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
            "games.ignore.write",
            "games.notes.write",
        ],
    }
    assert by_id["moments_crew"]["rights"] == [
        "moments.read",
        "moments.announce",
        "moments.take",
        "moments.scenes.take",
        "games.ignore.write",
        "games.notes.write",
    ]
    # Every crew preset ignores what is no game at a LAN (contracts/games.md, Ignore; #1262).
    crew = ("screen_crew", "moments_crew", "tournament_crew")
    assert all("games.ignore.write" in by_id[p]["rights"] for p in crew)
    # ... and writes the games' notes beside it (contracts/games.md, Links and notes; #1264).
    assert all("games.notes.write" in by_id[p]["rights"] for p in crew)


async def test_the_presets_need_the_right_to_grant(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    _, member = await owner_and_member(world, caplog)
    assert (await world.browser().get(PATH)).status_code == 401
    r = await world.browser(member).get(PATH)
    assert r.status_code == 403 and "screen_crew" not in r.text
    # The admin role holds every right but the one to grant: it catches a switch to a broader one.
    aino = next(u for u, _ in await world.store.list_users() if u.name == "Aino")
    r = await world.client.post(f"/admin/people/{aino.id}", data={"role": "admin"})
    assert r.status_code == 303
    admin = world.browser(member)
    assert (await admin.get("/api/admin/settings/admin")).status_code == 200
    r = await admin.get(PATH)
    assert r.status_code == 403 and r.json()["error"]["code"] == "missing_right"
    assert "screen_crew" not in r.text


def test_every_preset_a_contract_defines_is_served() -> None:
    defined = defined_presets()
    assert defined, "no contract defines a preset: the pattern no longer finds them"
    assert set(defined) == {p.id for p in PRESETS}


def test_each_preset_holds_exactly_the_rights_its_contract_names() -> None:
    # Both ways: a right dropped from presets.py, or added to a contract's list, fails.
    defined = defined_presets()
    for preset in PRESETS:
        assert preset.id.startswith(f"{preset.module}_") or preset.id in UNPREFIXED
        assert set(defined[preset.id]) == set(preset.rights), preset.id


def test_a_preset_split_over_lines_is_still_found() -> None:
    bullet = "Presets:\n\n- `demo_crew`:\n  `demo.a.read`,\n  `demo.b.write`\n"
    assert defined_presets({"demo": bullet}) == {"demo_crew": ("demo.a.read", "demo.b.write")}
    prose = "The\npreset `demo_lead`\nholds `demo.a.read`."
    assert defined_presets({"demo": prose}) == {"demo_lead": ("demo.a.read",)}


def test_a_preset_found_by_its_shape() -> None:
    text = "Crew (`demo_crew`): `demo.a.read` and `demo.b.write`."
    assert defined_presets({"demo": text}) == {"demo_crew": ("demo.a.read", "demo.b.write")}


def test_only_the_first_list_of_rights_is_the_presets() -> None:
    text = (
        "The preset: `demo.a.read`, `demo.b.write` and\n`demo.c.take` (a reason). Admin grants it"
        " (right `admin.rights.write`) as the preset `demo_crew`."
    )
    assert defined_presets({"demo": text}) == {
        "demo_crew": ("demo.a.read", "demo.b.write", "demo.c.take")
    }


def test_a_preset_whose_rights_cannot_be_read_fails_loudly() -> None:
    with pytest.raises(pytest.fail.Exception, match="demo_crew"):
        defined_presets({"demo": "The preset `demo_crew` holds the demo rights."})


def test_only_its_own_module_defines_a_preset() -> None:
    assert defined_presets({"other": "The preset `demo_crew`: `demo.a.read`."}) == {}


def test_a_preset_grants_only_rights_a_member_may_be_granted() -> None:
    for preset in PRESETS:
        assert preset.rights, preset.id
        assert len(set(preset.rights)) == len(preset.rights), preset.id
        # Granting passes on no more than the granter holds, and never the right to grant.
        assert set(preset.rights) <= EVENT_ADMIN_RIGHTS, preset.id
        assert RIGHTS_WRITE not in preset.rights


# Modules whose settings live in their own API under their own right, not in admin's declarations.
OWN_SETTINGS = ("moments", "tournament")


def test_every_module_with_settings_has_a_lead_preset_holding_its_right() -> None:
    # #746: a module's lead changes its settings; organisers keep admin.settings.write for all.
    declared = {p.stem for p in (ROOT / "modules/admin/declarations").glob("*.yaml")}
    by_id = {p.id: p for p in PRESETS}
    for module in sorted((declared - {"admin"}) | set(OWN_SETTINGS)):
        right = f"{module}.settings.write"
        lead = by_id.get(f"{module}_lead")
        assert lead is not None and right in lead.rights, module
        assert right in EVENT_ADMIN_RIGHTS, module
    # No other preset hands out a module's settings: only its lead's.
    for preset in PRESETS:
        others = {r for r in preset.rights if r.endswith(".settings.write")}
        assert others <= {f"{preset.module}.settings.write"}, preset.id
