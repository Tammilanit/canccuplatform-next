"""The hub's one menu in Python (#1555): the same file of entries as packages/ui, and the same
markup, case by case, as packages/ui's test/hub-bar-cases.json holds it."""

from __future__ import annotations

import json
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import pytest

from lanstage_kit import ui, ui_hub


def _ui_file(name: str) -> Path:
    for parent in Path(__file__).resolve().parents:
        found = parent / "ui" / name
        if found.is_file():
            return found
    raise FileNotFoundError(f"ui/{name} not found above the test")


CASES = json.loads(_ui_file("test/hub-bar-cases.json").read_text(encoding="utf-8"))


@dataclass
class _Viewer:
    rights: set[str] = field(default_factory=set)
    user_name: str = "Someone"

    def has(self, right: str) -> bool:
        return right in self.rights


def _serving(*ids: str) -> dict[str, Any]:
    spec: dict[str, Any] = json.loads(json.dumps(ui_hub.hub_spec()))
    for entry in [*spec["tabs"], spec["bell"]]:
        if entry["id"] in ids:
            entry["served"] = True
    return spec


def _draw(**o: Any) -> str:
    spec = o.pop("spec", None)
    args: dict[str, Any] = {
        "event_name": "Demo Event",
        "current": "now",
        "flags": {},
        "viewer": None,
        "sign_in": "/admin/sign-in?next=%2F",
    }
    args.update(o)
    return ui.hub_bar(**args, spec=spec)


def test_reads_the_one_file_packages_ui_holds() -> None:
    own = json.loads(_ui_file("src/hub-bar.json").read_text(encoding="utf-8"))
    assert ui_hub.hub_spec() == own


def test_finds_the_file_from_a_copy_one_level_deeper(tmp_path: Path) -> None:
    # mutmut runs the tests on a copy of the kit in packages/kit-py/mutants/.
    want = tmp_path / "packages/ui/src/hub-bar.json"
    want.parent.mkdir(parents=True)
    want.write_text("{}", encoding="utf-8")
    for kit in ("packages/kit-py", "packages/kit-py/mutants"):
        here = tmp_path / kit / "src/lanstage_kit/ui_hub.py"
        assert ui_hub.repo_file(here) == want


@pytest.mark.parametrize("case", CASES, ids=[c["name"] for c in CASES])
def test_draws_each_case_as_packages_ui_does(case: dict[str, Any]) -> None:
    o = case["options"]
    rights = o["rights"]
    doc = _draw(
        event_name=o["event"],
        current=o["current"],
        flags=o["flags"],
        viewer=None if rights is None else _Viewer(set(rights)),
        sign_in=o["signIn"],
        unread=o.get("unread"),
        lang=o.get("lang", "en"),
        spec=_serving(*o.get("served", [])),
    )
    # Python's escape writes ' as &#x27;, packages/ui's as &#39;: the same character.
    assert doc.replace("&#x27;", "&#39;") == case["html"]


@pytest.mark.parametrize(
    ("module", "entry"),
    [
        ("games", "games"),
        ("pizza", "food"),
        ("tournament", "play"),
        ("agenda", "schedule"),
        ("notify", "news"),
    ],
)
def test_leaves_out_a_module_that_is_off(module: str, entry: str) -> None:
    spec = _serving("schedule", "news")
    member = _Viewer()
    assert f'data-hub="{entry}"' in _draw(viewer=member, spec=spec)
    off = _draw(viewer=member, flags={f"{module}.enabled": False}, spec=spec)
    assert f'data-hub="{entry}"' not in off


def test_the_bell_loads_its_count_on_every_page_unless_off_or_left_out() -> None:
    spec = _serving("news")
    script = '<script src="/notify/static/bell.js" defer></script>'
    for current in ("now", "games", "food", "play"):
        assert f"</a>{script}" in _draw(current=current, spec=spec)
    assert "bell.js" not in _draw(flags={"notify.enabled": False}, spec=spec)
    assert "bell.js" not in _draw(bell_count=False, spec=spec)


def test_organiser_tools_only_for_somebody_with_a_right() -> None:
    crew = _draw(viewer=_Viewer({"agenda.crew.read"}))
    assert 'href="/admin/desk" data-hub="organiser"' in crew
    assert 'data-hub="organiser"' not in _draw()
    assert 'data-hub="organiser"' not in _draw(viewer=_Viewer())


def test_an_entry_of_mores_sheet_says_how_it_stands_and_one_without_a_state_nothing() -> None:
    # Now's (#1557): words beside Food, Play and Organiser tools, from its own reads.
    states = {"food": "Order open", "play": "Match 20:40", "organiser": "Crew only"}
    crew = _draw(viewer=_Viewer({"agenda.crew.read"}), states=states)
    sheet = crew.split('id="lanstage-hubmore"', 1)[1]
    assert "lanstage-hubmore__state" not in crew.split('id="lanstage-hubmore"', 1)[0]
    state = '<small class="lanstage-hubmore__state">{}</small></a>'
    for entry, said in states.items():
        drawn = sheet.split(f'data-hub="{entry}">', 1)[1].split("</a>", 1)[0] + "</a>"
        assert drawn.endswith(state.format(said)), entry
    # Organiser tools is not drawn for a guest, so neither is its state.
    assert "Crew only" not in _draw(states=states)
    assert "lanstage-hubmore__state" not in _draw(states={"privacy": ""})
    assert "lanstage-hubmore__state" not in _draw()


def test_schedule_and_the_bell_are_served() -> None:
    doc = _draw(viewer=_Viewer(), unread=3)
    assert 'href="/notify/schedule" data-hub="schedule"' in doc  # #1556
    assert '<a class="lanstage-hubbell" href="/notify/news"' in doc  # #1558


def test_a_front_page_carries_the_bar_first() -> None:
    bar = _draw()
    doc = ui.front_page("Play", "<p>card</p>", surface="hub", privacy="/notify/privacy", bar=bar)
    body = doc.split('<body class="lanstage-page lanstage-surface lanstage-surface--hub">')[1]
    assert body.startswith('<header class="lanstage-hubhead">')
    # Privacy is under More, so a page with the menu draws no tag of its own (PR #1565).
    assert "lanstage-privacy-link" not in body and "lanstage-front--privacy" not in body
    assert body.endswith("</div></div></body></html>")


def test_a_front_page_without_its_poster_starts_with_the_card() -> None:
    doc = ui.front_page("Play", "<p>card</p>", surface="hub", poster=False, bar=_draw())
    assert "lanstage-poster" not in doc
    front = '<div class="lanstage-front lanstage-front--bare"><div class="lanstage-front__card">'
    assert f"{front}<p>card</p></div></div></body></html>" in doc


def test_hub_pages_link_the_event_s_app_and_organiser_pages_do_not() -> None:
    # contracts/theming.md, The phone hub (#1559): the hub's pages are what a phone installs.
    hub = ui.front_page("Now", "", css=["/ui/ui.css"], surface="hub")
    assert '<link rel="manifest" href="/theming/manifest.webmanifest">' in hub
    admin = ui.shell_page("Settings", "<p>x</p>", description_html="d", css=["/ui/ui.css"])
    assert 'rel="manifest"' not in admin
