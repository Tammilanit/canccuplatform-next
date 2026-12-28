"""The one tooltip and the page check of the organiser pages (#782): the same markup as
packages/ui's tip.ts and page-check.ts."""

from __future__ import annotations

import re

from lanstage_kit.ui import shell_page


def _tip_id(markup: str) -> str:
    found = re.search(r'role="tooltip" id="([^"]+)"', markup)
    return found.group(1) if found else ""


def test_tooltip_names_its_text_on_the_trigger() -> None:
    from lanstage_kit.ui import tooltip

    out = tooltip('<a href="/x">Open</a>', "Opens the <live> view")
    assert f'<a aria-describedby="{_tip_id(out)}" href="/x">Open</a>' in out
    assert "Opens the &lt;live&gt; view</span>" in out


def test_info_tip_and_icon_button_and_status_chip() -> None:
    from lanstage_kit.ui import icon_button, info_tip, status_chip

    info = info_tip("Checks that phones can receive notifications.")
    assert 'class="lanstage-tip__info" aria-label="More about this"' in info
    assert _tip_id(info) != _tip_id(info_tip("b"))
    button = icon_button("close", "Remove the zone", href="/z")
    assert 'aria-label="Remove the zone"' in button and 'href="/z"' in button
    assert 'aria-hidden="true">Remove the zone</span>' in button
    chip = status_chip("down", "Down", "The part does not answer.")
    assert 'class="lanstage-badge lanstage-badge--down" tabindex="0"' in chip
    assert f'aria-describedby="{_tip_id(chip)}"' in chip
    inside_a_link = status_chip("plain", "Crew only", "Only crew see it.", in_link=True)
    assert inside_a_link == '<span class="lanstage-badge lanstage-badge--plain">Crew only</span>'


def test_page_problems_names_what_a_page_lacks() -> None:
    from lanstage_kit.page_check import page_problems
    from lanstage_kit.ui import icon_button, status_chip

    bare = (
        '<main><div class="lanstage-pagehead"><h1>X</h1></div>'
        '<span class="lanstage-badge lanstage-badge--down">Down</span>'
        '<button type="button" class="lanstage-stepper__button">+</button>'
        '<button aria-label="Less">&minus;</button><button>Save</button></main>'
    )
    assert page_problems(bare) == [
        "no page description",
        "status chip without a tooltip: 'Down'",
        "icon-only button without a label: "
        + repr('<button type="button" class="lanstage-stepper__button">+</button>'),
        "icon-only button without a tooltip: 'Less'",
    ]
    good = shell_page(
        "X",
        status_chip("down", "Down", "It does not answer.") + icon_button("close", "Remove"),
        description_html="What X is for.",
    )
    assert page_problems(good) == []
    # A chip inside a link is part of the link's text; one after the link is not.
    chip = '<span class="lanstage-badge lanstage-badge--down">Off</span>'
    row = f'<a class="row" href="/i">Dinner {chip}</a>'
    assert page_problems(shell_page("X", row, description_html="For X.")) == []
    after = shell_page("X", row + chip, description_html="For X.")
    assert page_problems(after) == ["status chip without a tooltip: 'Off'"]
    long = shell_page("X", "", description_html="One. Two. Three.")
    assert page_problems(long) == ["page description longer than two sentences: 'One. Two. Three.'"]
    # Entities count as the characters they stand for; a chip's tooltip is not part of the count.
    coded = shell_page("X", "", description_html="One&#46; Two&#x2e; Three&#46;")
    assert page_problems(coded) == [
        "page description longer than two sentences: 'One. Two. Three.'"
    ]
    chip = status_chip("plain", "Draft", "Kept here. Not published. Yours.")
    tipped = shell_page("X", "", description_html=f"{chip} Nothing published yet.")
    assert page_problems(tipped) == []


def test_page_problems_names_inner_words() -> None:
    """The organiser pages say things in plain words (#1672), as the TypeScript twin checks: an
    inner word in the page's text or a shown attribute is a problem; markup no one reads is not."""
    from lanstage_kit.page_check import page_problems

    body = (
        '<p>Demo server · bound</p><form data-ask-title="Unbind Demo?"><button>Go</button></form>'
        '<span title="all on bundle 0.4.0">4 screens</span><p>prio 10</p>'
        "<li>Stream (Cast track, later)</li>"
    )
    assert page_problems(shell_page("X", body, description_html="For X.")) == [
        "inner word on the page: 'bound'",
        "inner word on the page: 'Unbind'",
        "inner word on the page: 'bundle'",
        "inner word on the page: 'prio'",
        "inner word on the page: 'Cast track'",
    ]
    unread = (
        '<a class="bot-unbind" href="/bot/?done=unbound">Disconnect</a>'
        '<input type="hidden" name="kind" value="bound"><script>const bundle = 1;</script>'
        "<p>Outbound and rebound are other words.</p>"
    )
    assert page_problems(shell_page("X", unread, description_html="For X.")) == []


def test_page_problems_names_event_names() -> None:
    """A module's event name is the platform's; the pages say when in words (#1697), as the
    TypeScript twin checks. A right, a cue, a host and markup no one reads pass."""
    from lanstage_kit.page_check import page_problems

    body = (
        "<p>On tournament.match.called</p><p>until pizza.order.done</p>"
        '<span title="games.surge.started">Hot</span>'
    )
    assert page_problems(shell_page("X", body, description_html="For X.")) == [
        "inner word on the page: 'tournament.match.called'",
        "inner word on the page: 'pizza.order.done'",
        "inner word on the page: 'games.surge.started'",
    ]
    other = (
        "<p>Needs agenda.items.write</p><p>Cue tournament.start</p><p>demo.example.org</p>"
        '<script>on("pizza.order.placed")</script><input name="x" value="moments.scene.changed">'
    )
    assert page_problems(shell_page("X", other, description_html="For X.")) == []


def test_page_problems_names_roadmap_steps_and_the_audit_word() -> None:
    """A roadmap step and the audit are the platform's plan and its record, not the crew's
    (#1675), as the TypeScript twin checks; a numbered step of the page's own passes."""
    from lanstage_kit.page_check import page_problems

    body = (
        "<p>Posted by the bot from step 6.</p><p>Audited: who, what, when.</p>"
        '<span title="which the tournament sends in step 7">Waiting</span><p>Is audited.</p>'
    )
    assert page_problems(shell_page("X", body, description_html="For X.")) == [
        "inner word on the page: 'from step 6'",
        "inner word on the page: 'Audited'",
        "inner word on the page: 'in step 7'",
    ]
    own = (
        "<h2>Step 2 · Add it to your server</h2><p>Step 4 lists them.</p>"
        "<legend>Step 1</legend><p>Step 3 removed</p>"
    )
    assert page_problems(shell_page("X", own, description_html="For X.")) == []


def test_page_problems_names_the_screens_inner_parts_and_docs_paths() -> None:
    """The screens' inner parts and a docs file are the platform's, not the crew's (#1699), as
    the TypeScript twin checks; a playlist, a widget or a view alone passes."""
    from lanstage_kit.page_check import page_problems

    body = (
        "<p>Plays in the playlist widget.</p><p>The hero shows its idle view.</p>"
        '<span title="the kiosk guide: docs/screen-kiosk.md">Guide</span>'
    )
    assert page_problems(shell_page("X", body, description_html="For X.")) == [
        "inner word on the page: 'playlist widget'",
        "inner word on the page: 'idle view'",
        "inner word on the page: 'docs/screen-kiosk.md'",
    ]
    other = (
        "<p>A playlist plays in a widget.</p><p>Pick a view.</p><p>Idle screens dim.</p>"
        '<a href="/docs/guide.md">Guide</a>'
    )
    assert page_problems(shell_page("X", other, description_html="For X.")) == []


def test_page_problems_names_the_stack_words_and_a_briefs_code() -> None:
    """A screen's heartbeat, the ops sidecar and a brief's decision code ("(E8)", "(D10 B)") are
    the platform's own (#1698), as the TypeScript twin checks; a key's name in brackets passes."""
    from lanstage_kit.page_check import page_problems

    body = (
        "<label>Heartbeat</label><p>Runs through the ops sidecar.</p>"
        "<p>An automatic restart waits (E8).</p><p>Superadmin only (D10 B).</p>"
    )
    assert page_problems(shell_page("X", body, description_html="For X.")) == [
        "inner word on the page: 'Heartbeat'",
        "inner word on the page: 'sidecar'",
        "inner word on the page: '(E8)'",
        "inner word on the page: '(D10 B)'",
    ]
    own = "<p>Press F5 (F5) or take seat (A12); Round 2 (R2) of the cup.</p>"
    assert page_problems(shell_page("X", own, description_html="For X.")) == []
