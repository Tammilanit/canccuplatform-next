"""What every organiser page must have (#782, docs/design/README.md decisions 8 and 9), as a test
helper the modules' page tests call on each page they draw: a description of at most two
sentences and 240 characters under the title, a tooltip on every status chip (but one inside a
link, which is part of the link's text and opens it on a tap), a label and a tooltip on every
icon-only button, and none of the platform's inner words (#1672). The shell's own header and menu
are the kit's, tested there; the check reads the page's `<main>`. packages/ui's page-check.ts is
its twin."""

from __future__ import annotations

import html
import re

_MAIN = re.compile(r"<main\b.*?</main>", re.S)
_DESC = re.compile(r'<p class="lanstage-pagehead__desc">(.*?)</p>', re.S)
_BADGE = re.compile(r'<span class="lanstage-badge[^"]*"([^>]*)>(.*?)</span>', re.S)
_BUTTON = re.compile(r"<(button|a)\b([^>]*)>(.*?)</\1>", re.S)
_TAG = re.compile(r"<[^>]+>")
# A status chip in a description: its tooltip is shown on demand, not read as the description.
_TIP_TEXT = re.compile(r'<span\b[^>]*class="lanstage-tip__text"[^>]*>.*?</span>', re.S)
_SENTENCE_END = re.compile(r"[.!?](?=\s|$)")
TIP_OPEN = '<span class="lanstage-tip">'
MAX_DESCRIPTION = 240
# Words the platform uses inside (a guild bound to an event, the player bundle, a window's prio,
# the later Cast track) that an organiser does not (#1672): the pages say connected, player
# version, priority. So are the roadmap's steps ("from step 6") and the audit ("Audited"), which
# the pages say as "Recorded with your name" (#1675); a numbered step of the page's own (a
# setup's "Step 2 ·", a story's "Step 3") passes. So are a screen's heartbeat, the ops sidecar
# and a brief's decision code in brackets, "(E8)" or "(D10 B)" (#1698): the pages say what the
# setting does, and the code stays in the brief. Matched as whole words, so "outbound" passes.
# So is a module's event name ("tournament.match.called", "pizza.order.done"), which the pages say
# in words ("When a match is called"; #1697): a module, a noun and a past tense, so a right
# ("agenda.items.write") or a cue ("tournament.start") is not one. So are the screens' inner parts,
# the playlist widget and a hero's idle view, and a docs file's path (#1699).
_INNER_WORD = re.compile(
    r"\b(?:un)?bound\b|\bunbind(?:ing)?\b|\bbundles?\b|\bprio\b|\bcast track\b"
    r"|\b(?:from|in|until|by|after|before|since) step \d+[a-z]?\b|\baudited\b"
    r"|\bheartbeats?\b|\bsidecar\b|\([DELOU]\d{1,2}(?: [A-D])?\)"
    r"|\b(?:admin|agenda|bot|cast|games|matches|moments|notify|ops|pizza|screen|tenants|theming"
    r"|tournament|voices)\.[a-z_]+\.(?:[a-z_]+ed|done)\b"
    r"|\bplaylist widget\b|\bidle view\b|\bdocs/[\w./-]*\.md\b",
    re.I,
)
# What the page shows besides its text: a label, a tooltip, a placeholder, a confirm dialog's words.
_SHOWN_ATTR = re.compile(r'\s(?:aria-label|title|placeholder|data-ask-[a-z]+)="([^"]*)"')
_UNREAD = re.compile(r"<(script|style|template)\b.*?</\1>", re.S)


def _text(markup: str) -> str:
    return html.unescape(_TAG.sub("", markup)).strip()


def page_problems(doc: str) -> list[str]:
    """Each missing description, untipped chip or unlabelled icon button, in words; empty when
    the page keeps the rules."""
    found = _MAIN.search(doc)
    main = found.group(0) if found else doc
    problems: list[str] = []
    if 'class="lanstage-pagehead"' in main:
        desc = _DESC.search(main)
        text = _text(_TIP_TEXT.sub("", desc.group(1))) if desc else ""
        if not text:
            problems.append("no page description")
        elif len(text) > MAX_DESCRIPTION or len(_SENTENCE_END.findall(text)) > 2:
            problems.append(f"page description longer than two sentences: {text!r}")
    for chip in _BADGE.finditer(main):
        before = main[: chip.start()]
        in_link = before.rfind("<a ") > before.rfind("</a>")
        if "aria-describedby=" not in chip.group(1) and not in_link:
            problems.append(f"status chip without a tooltip: {_text(chip.group(2))!r}")
    for button in _BUTTON.finditer(main):
        tag, attrs, inner = button.groups()
        if tag == "a" and "lanstage-button" not in attrs:
            continue
        if len(_text(inner)) > 1:
            continue
        label = re.search(r'aria-label="([^"]*)"', attrs)
        if label is None:
            problems.append(f"icon-only button without a label: {button.group(0)[:80]!r}")
        elif not main[: button.start()].endswith(TIP_OPEN):
            problems.append(f"icon-only button without a tooltip: {label.group(1)!r}")
    problems.extend(_inner_words(main))
    return problems


def _inner_words(main: str) -> list[str]:
    """Each inner word the page shows, once, as it is written first."""
    # A tag stands for what it shows (its labels and tooltips) between spaces, so neither two
    # words nor a word and a label run together.
    shown = _TAG.sub(
        lambda tag: f" {' '.join(_SHOWN_ATTR.findall(tag.group(0)))} ", _UNREAD.sub(" ", main)
    )
    seen: dict[str, str] = {}
    for found in _INNER_WORD.finditer(html.unescape(shown)):
        seen.setdefault(found.group(0).lower(), found.group(0))
    return [f"inner word on the page: {word!r}" for word in seen.values()]
