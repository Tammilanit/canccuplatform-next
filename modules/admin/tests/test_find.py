"""Finding an organiser page or a setting by its name (#1605; contracts/admin.md, Find): the
menu's pages and every declared setting, by name, group and a few everyday words, a wrong letter
or the case no matter, and only what the person may open."""

from __future__ import annotations

import pytest
from conftest import World, owner_and_member
from test_settings_by_role import NOTIFY_CREW, holding

from lanstage_admin.alert_settings import GROUP as ALERTS_GROUP
from lanstage_admin.roles import ROLE_RIGHTS

FIND = "/api/admin/find"
SEP = " \u203a "


@pytest.fixture(autouse=True)
def keep_roles(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setitem(ROLE_RIGHTS, "admin", ROLE_RIGHTS["admin"])


async def found(world: World, session: str, q: str) -> list[dict[str, str]]:
    r = await world.browser(session).get(FIND, params={"q": q})
    assert r.status_code == 200, r.text
    results: list[dict[str, str]] = r.json()["results"]
    return results


def anchor(module: str, key: str, group: str) -> str:
    """Where a setting's field is: admin's form, Food's own tab or Health's alerts."""
    if module == "pizza":
        return f"/pizza/crew/settings#pizza-{key}"
    if module == "admin" and group == ALERTS_GROUP:
        return f"/admin/health-view/alerts#lanstage-field-{key}"
    return f"/admin/settings/{module}#lanstage-field-{key}"


async def test_a_setting_of_each_module_is_found_by_its_name(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    owner, _ = await owner_and_member(world, caplog)
    assert set(world.service.declarations) >= {"admin", "agenda", "bot", "games", "notify"}
    for module, settings in world.service.declarations.items():
        groups = {k: g.id for g in world.service.groups[module] for k in g.keys}
        # Every setting, so none is left out of the find.
        for s in settings:
            results = await found(world, owner, s.label)
            hrefs = [r["href"] for r in results]
            assert anchor(module, s.key, groups[s.key]) in hrefs, (module, s.key, hrefs)
            # The best match first: its own name.
            assert results[0]["label"] == s.label, (module, s.key, results[0])


async def test_a_result_says_where_it_is(world: World, caplog: pytest.LogCaptureFixture) -> None:
    owner, _ = await owner_and_member(world, caplog)
    zone = (await found(world, owner, "time zone"))[0]
    assert zone == {
        "label": "Time zone",
        "where": SEP.join(("Settings", "General", "Time and language")),
        "href": "/admin/settings/admin#lanstage-field-timezone",
    }
    food = (await found(world, owner, "pizzas per person"))[0]
    assert food["where"] == SEP.join(("Food", "Settings", "Ordering"))
    theme = (await found(world, owner, "theme studio"))[0]
    assert theme == {
        "label": "Theme studio",
        "where": "Screens and look",
        "href": "/theming/studio/",
    }
    assert (await found(world, owner, "control center"))[0]["where"] == "Menu"


async def test_a_wrong_letter_or_the_case_still_finds_it(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    owner, _ = await owner_and_member(world, caplog)
    for typed, label in (
        ("hartbeat", "Screen heartbeat (seconds)"),  # one letter missing
        ("heartbaet", "Screen heartbeat (seconds)"),  # two swapped
        ("tine zone", "Time zone"),  # one wrong
        ("TIME ZONE", "Time zone"),
        ("anouncements", "Announcements"),
        ("tournamnet", "Tournament"),
    ):
        assert (await found(world, owner, typed))[0]["label"] == label, typed


async def test_everyday_words_find_pages_and_settings(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    owner, _ = await owner_and_member(world, caplog)
    for typed, label in (
        ("logo", "Theme studio"),
        ("colours", "Theme studio"),
        ("colors", "Theme studio"),
        ("wifi", "Announcements"),
        ("Wi-Fi", "Announcements"),
        ("pizza", "Food"),
        ("finnish", "Language"),
    ):
        labels = [r["label"] for r in await found(world, owner, typed)]
        assert label in labels, (typed, labels)
    # A word found as typed leaves out what is only a letter off ("wiki" under Games).
    assert [r["label"] for r in await found(world, owner, "wifi")] == ["Announcements"]
    # A group's name finds its settings.
    ticker = [r["label"] for r in await found(world, owner, "check-in codes")]
    assert "Check-in code rotation (seconds)" in ticker


async def test_only_what_the_person_may_open_is_listed(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    _, crew = await holding(world, caplog, NOTIFY_CREW)
    # Notify's crew reads Notify's settings and opens its page; no one else's.
    pushes = await found(world, crew, "pushes per recipient")
    assert pushes[0]["label"] == "Pushes per recipient per hour"
    assert "Notifications" in [r["label"] for r in await found(world, crew, "notifications")]
    for other in ("heartbeat", "time zone", "people", "theme studio", "pizzas per person"):
        assert await found(world, crew, other) == [], other


async def test_a_part_that_is_off_leaves_the_find(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    world.event["off"] = "pizza"
    owner, _ = await owner_and_member(world, caplog)
    assert await found(world, owner, "pizzas per person") == []
    assert "Food" not in [r["label"] for r in await found(world, owner, "food")]
    assert (await found(world, owner, "heartbeat"))[0]["label"] == "Screen heartbeat (seconds)"


async def test_nothing_found_is_an_empty_list(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    owner, _ = await owner_and_member(world, caplog)
    assert await found(world, owner, "zzqx") == []
    assert await found(world, owner, "   ") == []
    # A long list is cut: the field shows the best few.
    assert len(await found(world, owner, "screen")) <= 8


async def test_finding_needs_a_session(world: World, caplog: pytest.LogCaptureFixture) -> None:
    assert (await world.browser().get(FIND, params={"q": "time"})).status_code == 401
