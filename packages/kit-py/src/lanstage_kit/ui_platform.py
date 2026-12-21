"""The superadmin console's pieces of the shell (plan-stack-health A and C): the header that names
the platform, its menu and its phone bar. Only admin serves the console, on the superadmin
hostname, so packages/ui's shell.ts has no twin of these. A platform session holds no event rights,
so the event menu would be empty: the console's pages are listed here instead, and a page joins
the list when it ships."""

from __future__ import annotations

from datetime import UTC, datetime

from .ui_base import esc, icon

# (id, label, label in the phone's bar, href, icon) by group; only pages that exist.
PLATFORM_MENU = (
    (
        "Platform",
        (
            ("stack", "Stack health", "Stack", "/admin/stack", "pulse"),
            ("fixes", "Fixes", "Fixes", "/admin/fixes", "refresh"),
        ),
    ),
)


def _here(item_id: str, current: str | None) -> str:
    return ' aria-current="page"' if item_id == current else ""


def platform_header(now: datetime | None) -> str:
    """The Platform pill, "Superadmin console", the Tailscale chip and the clock in UTC, the
    platform's one zone."""
    now = (now or datetime.now(UTC)).astimezone(UTC)
    chip = (
        '<span class="lanstage-header__chip"><span class="lanstage-hide-phone">Tailscale only'
        '</span><span class="lanstage-show-phone">Tailscale</span></span>'
    )
    clock = (
        f'<time class="lanstage-clock" datetime="{esc(now.isoformat())}">{now:%H:%M}'
        "<small>UTC</small></time>"
    )
    return (
        '<header class="lanstage-header"><span class="lanstage-header__pill">Platform</span>'
        '<span class="lanstage-header__title lanstage-hide-phone">Superadmin console</span>'
        f'{chip}<span class="lanstage-header__end">{clock}</span></header>'
    )


def platform_entry(href: str) -> str:
    """A superadmin's place in an event's header (#744): the slot the event switcher takes once
    the platform lists its events (#52, #150), and the Platform pill to the console's Stack
    health on the superadmin hostname."""
    return (
        '<span class="lanstage-header__switch" data-lanstage-event-switch hidden></span>'
        f'<a class="lanstage-header__pill" href="{esc(href)}">Platform</a>'
    )


def platform_menu(current: str | None, foot: str) -> str:
    """The side menu, on a phone the More sheet; `foot` is the shell's user and Sign out."""
    groups = "".join(
        '<div class="lanstage-menu__group">'
        f'<p class="lanstage-overline lanstage-menu__label">{esc(label)}</p>'
        + "".join(
            f'<a class="lanstage-menu__item" href="{esc(href)}"{_here(item, current)}>'
            f"{icon(mark)}{esc(name)}</a>"
            for item, name, _, href, mark in items
        )
        + "</div>"
        for label, items in PLATFORM_MENU
    )
    sheet = (
        '<div class="lanstage-menu__sheet"><p class="lanstage-menu__title">More</p>'
        '<button class="lanstage-button lanstage-button--ghost" type="button" '
        f'popovertarget="lanstage-menu" popovertargetaction="hide">{icon("close")}Close</button>'
        "</div>"
    )
    return (
        f'<nav class="lanstage-menu" id="lanstage-menu" popover aria-label="Platform">{sheet}'
        f'{groups}<div class="lanstage-menu__foot">{foot}</div></nav>'
    )


def platform_bar(current: str | None) -> str:
    """The phone's bottom bar: the console's pages by their short names, then More."""
    links = "".join(
        f'<a class="lanstage-tabbar__item" href="{esc(href)}"{_here(item, current)}>'
        f"{icon(mark)}{esc(short)}</a>"
        for _, items in PLATFORM_MENU
        for item, _, short, href, mark in items
    )
    more = (
        '<button class="lanstage-tabbar__item" type="button" popovertarget="lanstage-menu">'
        f"{icon('more')}More</button>"
    )
    return f'<nav class="lanstage-tabbar" aria-label="Shortcuts">{links}{more}</nav>'
