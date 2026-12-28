"""What the sign-in page and its neighbours say, state by state (docs/design/mockups.html, sheets 3
and 8; #440). Each returns HTML for the front page's card or the shell's error view; the routes
pick the state. The page tells people what to do, never operator wording such as env names.
The sign-in page visitors meet speaks their language (#1655): its views take the words to say;
the superadmin hostname's card and the offline page stay English."""

from __future__ import annotations

from urllib.parse import urlencode

from lanstage_kit.i18n import Words
from lanstage_kit.ui import esc, icon, notice, sign_out_form

from .pages import BASE

SIGN_IN = f"{BASE}/sign-in"
PRIMARY = "lanstage-button lanstage-button--primary lanstage-button--lg lanstage-button--block"
SECONDARY = "lanstage-button lanstage-button--secondary lanstage-button--lg lanstage-button--block"


def _link(href: str, label: str, cls: str = PRIMARY) -> str:
    return f'<a class="{cls}" href="{esc(href)}">{esc(label)}</a>'


def sign_in_card(
    say: Words, *, archived: bool, ready: bool, warning: str = "", hidden: str = ""
) -> str:
    """The card for the visitor's language (`say`, sign_in_words.py). Its title follows the
    event (run it, or look back at an archived one); its body follows the platform: Discord's
    button once sign-in is set up, else no dead button, a way to check and the words to pass on."""
    overline = f'<p class="lanstage-overline">{esc(say("sign_in.overline"))}</p>'
    if archived:
        head = f"<h1>{esc(say('sign_in.archived_title'))}</h1>"
        lead, hint = say("sign_in.archived_lead"), ""
    else:
        head = f"<h1>{esc(say('sign_in.run_title'))}</h1>"
        lead = say("sign_in.run_lead")
        hint = f'<p class="lanstage-small lanstage-muted">{esc(say("sign_in.run_hint"))}</p>'
    if not ready:
        return (
            overline
            + head
            + notice("info", say("sign_in.off_title"), say("sign_in.off_text"))
            + _link(SIGN_IN, say("sign_in.check_again"), SECONDARY)
            + f'<p class="lanstage-small lanstage-muted">{esc(say("sign_in.off_tell"))}</p>'
        )
    label = say("sign_in.try_again" if warning else "sign_in.continue")
    return (
        overline
        + head
        + (warning or f'<p class="lanstage-muted">{esc(lead)}</p>')
        + f'<form method=post action="{SIGN_IN}">{hidden}<button class="{PRIMARY}">'
        f"{esc(label)}</button></form>{hint}"
    )


def first_start_line(say: Words) -> str:
    """Before the platform has an owner: the way to the first-run code."""
    return (
        f'<p class="lanstage-small">{esc(say("sign_in.first_start"))} <a href="{BASE}/first-run">'
        f"{esc(say('sign_in.first_run_code'))}</a>.</p>"
    )


PLATFORM = '<p class="lanstage-overline">Platform</p>'


def platform_sign_in_card(*, ready: bool, warning: str = "", hidden: str = "") -> str:
    """The superadmin hostname's card (#1301): the same front door, for the platform, with what
    the sign-in asks of a superadmin said before Discord does."""
    head = "<h1>Superadmin sign-in</h1>"
    if not ready:
        return (
            PLATFORM
            + head
            + notice(
                "info",
                "Sign-in isn't switched on here yet",
                "Discord sign-in for this hostname is finished in the setup guide.",
            )
            + _link(SIGN_IN, "Check again", SECONDARY)
        )
    lead = (
        "For the platform's superadmins, over Tailscale. Your Discord account needs two-factor"
        " turned on."
    )
    label = "Try again with Discord" if warning else "Continue with Discord"
    return (
        PLATFORM
        + head
        + (warning or f'<p class="lanstage-muted">{lead}</p>')
        + f'<form method=post action="{SIGN_IN}">{hidden}<button class="{PRIMARY}">'
        f"{label}</button></form>"
    )


def no_role_card(say: Words, user_name: str, event_name: str | None) -> str:
    """Signed in, but no role: who you are, who can help, and a way to check."""
    text = (
        say("no_role.text", name=user_name, event=event_name)
        if event_name
        else say("no_role.text_here", name=user_name)
    )
    return (
        # settings.js tells this card from an ended session after a save is sent to sign in.
        f'<p class="lanstage-overline" data-lanstage-no-role>{esc(say("no_role.overline"))}</p>'
        f"<h1>{esc(say('no_role.title'))}</h1><p>{esc(text)}</p>"
        f'<p class="lanstage-muted">{esc(say("no_role.ask"))}</p>'
        + _link(f"{BASE}/", say("sign_in.check_again"))
        + sign_out_form(
            say("no_role.someone_else"),
            "lanstage-button lanstage-button--ghost lanstage-button--block",
        )
    )


def _error(
    ico: str, title: str, text: str, next_step: str, actions: str, *, offline: bool = False
) -> str:
    opening = (
        '<div class="lanstage-error lanstage-error--warn" data-lanstage-offline>'
        if offline
        else '<div class="lanstage-error">'
    )
    return (
        f'{opening}<span class="lanstage-error__icon">{icon(ico)}</span>'
        f'<h1 class="lanstage-error__title">{esc(title)}</h1>'
        f'<p class="lanstage-error__text">{esc(text)}</p>'
        + (f'<p class="lanstage-error__next">{esc(next_step)}</p>' if next_step else "")
        + f'<div class="lanstage-cluster">{actions}</div></div>'
    )


def signed_out_view(say: Words, return_path: str | None) -> str:
    """A session that ended by itself (idle, its 24 hours, or removed by the owner)."""
    href = f"{SIGN_IN}?{urlencode({'next': return_path})}" if return_path else SIGN_IN
    return _error(
        "lock",
        say("signed_out.title"),
        say("signed_out.text"),
        "",
        _link(href, say("signed_out.again"), "lanstage-button lanstage-button--primary"),
    )


def offline_view(say: Words) -> str:
    """Served by sw.js when the device has no connection, a PC as well as a phone (#1698); amber,
    as nothing is wrong with the event, and shell.js reloads it once the device is back online."""
    again = (
        f'<a class="lanstage-button lanstage-button--primary" href="">{icon("refresh")}'
        f"{esc(say('offline.again'))}</a>"
    )
    return _error(
        "warn",
        say("offline.title"),
        say("offline.text"),
        say("offline.later"),
        again,
        offline=True,
    )
    return _error(
        "warn",
        "You're offline",
        "Your phone has no connection, so the page can't load. Nothing is wrong with the event.",
        "It loads by itself when you're back online.",
        again,
        offline=True,
    )
