"""The Discord page (#765; mockups 02, 13 and 15 of the step 6 brief): the guided setup while no
server is bound, the Overview's six cards and what happened once one is, the edge states in words,
the tabs (a tab bar on a desktop, one tab menu on a phone) and who sees which action. Caddy serves
the page under /bot/ and strips the prefix, so the paths here are the module's own."""

from __future__ import annotations

import html
import json
from typing import Any

from conftest import SHARED_ID, Env
from fakes import FakeSettings
from lanstage_kit.page_check import page_problems
from test_guild import bound

from lanstage_bot.guild import unbind

OWN = "100000000000000077"


async def page(env: Env, path: str, headers: dict[str, str] | None = None) -> Any:
    async with env.client() as c:
        return await c.get(path, headers=headers or env.admin())


def words(r: Any) -> str:
    """The page's text as read: the markup escapes an apostrophe."""
    return str(html.unescape(r.text))


async def ready(env: Env, app_id: str = SHARED_ID, **status: Any) -> None:
    value = {"status": "ready", "error_code": None, "since": "2026-11-27T09:00:00Z", **status}
    await env.deps.board.publish(app_id, value, {"id": "100000000000000004", "name": "Demo Bot"})


async def test_a_page_needs_a_session_and_sends_the_browser_to_sign_in(env: Env) -> None:
    async with env.client() as c:
        r = await c.get("/channels?setup=1")
    assert r.status_code == 303
    assert r.headers["location"] == "/admin/sign-in?next=%2Fbot%2Fchannels%3Fsetup%3D1"


async def test_a_page_needs_the_read_right_and_says_so_in_words(env: Env) -> None:
    r = await page(env, "/", env.rights.sign_in("u_x", "agenda.items.write"))
    assert r.status_code == 403
    assert "<main" in r.text and "missing_right" not in r.text


async def test_the_api_keeps_its_json_errors(env: Env) -> None:
    async with env.client() as c:
        r = await c.get("/api/bot/connection")
    assert (r.status_code, r.json()["error"]["code"]) == (401, "not_signed_in")


async def test_an_unbound_event_shows_the_guided_setup(env: Env) -> None:
    r = await page(env, "/")
    assert r.status_code == 200
    assert r.headers["content-security-policy"].startswith("default-src")
    assert page_problems(r.text) == []
    text = r.text
    for step in ("Choose the bot", "Add it to your server", "Channels and roles", "Check"):
        assert step in text
    assert "The platform's bot" in words(r) and "Your own Discord application" in text
    # Each write goes through the contract's API, the one place its rights and audit live.
    assert 'data-bot-api="/api/bot/guild/bind"' in text
    assert 'data-bot-api="/api/bot/connection"' in text
    assert 'href="/bot/static/discord.js"' not in text and 'src="/bot/static/discord.js"' in text
    assert "Roles and rights" not in text and "rights" not in text.split("<main", 1)[1].lower()


async def test_the_menu_opens_discord_under_admin_for_the_read_right(env: Env) -> None:
    """C8 of docs/plans/issue-121.md: the shell's Discord item, marked as the page open."""
    r = await page(env, "/", env.reader())
    item = r.text.split('href="/bot/"', 1)[1].split("</a>", 1)[0]
    assert "Discord" in item and 'aria-current="page"' in item


async def test_a_reader_sees_the_state_but_no_action(env: Env) -> None:
    r = await page(env, "/", env.reader())
    assert r.status_code == 200
    assert "Ask an event admin to connect it" in r.text
    assert "data-bot-api" not in r.text


async def test_a_refused_bind_says_why_in_words(env: Env) -> None:
    r = await page(env, "/?bind=manage_server_required")
    assert "You need Manage Server there" in r.text
    r = await page(env, "/?bind=%3Cscript%3E")
    assert "<script>" not in r.text and "Discord said no" in r.text


async def test_a_bind_that_worked_leads_on_to_channels(env: Env) -> None:
    await bound(env)
    r = await page(env, "/?bind=ok")
    assert "Added to Demo Community" in r.text
    assert 'href="/bot/channels?setup=1"' in r.text


async def test_the_shared_bot_missing_leaves_only_an_own_application(env: Env) -> None:
    env.deps.shared = None
    r = await page(env, "/")
    assert r.status_code == 200
    assert "This platform has no bot of its own" in r.text
    assert 'name="application_id"' in r.text


async def test_a_bound_event_shows_six_cards_and_five_tabs(env: Env) -> None:
    await bound(env)
    await ready(env)
    r = await page(env, "/")
    assert r.status_code == 200
    assert page_problems(r.text) == []
    for card in ("Bot", "Server", "Commands", "Activity", "Posts and DMs", "Check"):
        assert f'<p class="lanstage-overline">{card}</p>' in r.text
    assert "The platform's bot · Ready" in words(r) and "Demo Community" in r.text
    tabs = r.text.split('class="lanstage-tabs"', 1)[1].split("</nav>", 1)[0]
    names = ("Overview", "Channels", "Commands", "Check", "Finals")
    assert [t in tabs for t in names] == [True] * 5
    assert "Roles" not in tabs  # rights from roles wait for #763
    assert 'class="bot-tabmenu' in r.text and "1 of 5" in r.text
    assert "What happened" in r.text


async def test_what_happened_names_no_discord_id_and_no_token(env: Env) -> None:
    guild = await bound(env)
    await ready(env)
    r = await page(env, "/")
    history = r.text.split("What happened", 1)[1]
    assert "Demo Community connected" in history
    assert guild.id not in r.text and SHARED_ID not in r.text
    assert env.discord.applications[SHARED_ID].token not in r.text
    never = r.text.split("Never shown", 1)[1].split("</p>", 1)[0]
    assert never == " on this page: names, tokens, Discord ids or who set off a rate limit."


async def test_the_activity_card_shows_the_last_count(env: Env) -> None:
    await bound(env)
    env.contexts["ev-a"]["flags"] = {"bot.presence": True}
    await env.sql(
        "ev-a",
        "INSERT INTO bot_counts_minute (minute, members, online, idle, dnd, in_voice)"
        " VALUES ('2026-11-27T09:58:00Z', 40, 18, 2, 1, 3)",
    )
    r = await page(env, "/")
    assert "Counting · 18 online" in r.text and "Last count 09:58" in r.text
    env.contexts["ev-a"]["flags"] = {"bot.presence": False}
    assert "Who plays what is off" in (await page(env, "/")).text


async def test_a_refused_token_says_what_to_do(env: Env) -> None:
    box = env.deps.secrets
    await env.sql(
        "ev-a",
        "INSERT INTO bot_connections (mode, application_id, bot_token, client_secret,"
        " key_version, updated_at, updated_by, revision)"
        " VALUES ('own', $1, $2, $3, 1, '2026-11-27T09:00:00Z', 'u_org', 3)",
        OWN,
        box.seal("t", f"bot:token:ev-a:{OWN}"),
        box.seal("s", f"bot:secret:ev-a:{OWN}"),
    )
    await env.deps.board.publish(
        OWN, {"status": "failed", "error_code": "token_invalid", "since": "x"}, None
    )
    r = await page(env, "/")
    assert "The bot stopped: Discord refused its token" in r.text
    assert 'href="/bot/setup#own"' in r.text


async def test_a_server_that_removed_the_bot_says_so(env: Env) -> None:
    await bound(env)
    assert await unbind(env.deps, "ev-a", "bot_removed", None)
    r = await page(env, "/")
    assert "Demo Community removed the bot at 10:00" in r.text
    assert "Add it again" in r.text
    assert json.loads(await env.keys.get("bot:ended:ev-a") or "{}")["reason"] == "bot_removed"


async def test_an_archived_event_says_the_bot_reads_nothing_more(env: Env) -> None:
    await bound(env)
    env.contexts["ev-a"]["status"] = "archived"
    r = await page(env, "/")
    assert "is archived" in r.text and "The bot reads nothing more" in r.text
    # Unbinding still works on an archived event (contracts/bot.md, Archived events).
    assert 'data-bot-method="DELETE"' in r.text
    assert "/api/bot/guild/commands/sync" not in r.text


async def test_an_archived_event_with_a_server_draws_no_tabs_that_bounce(env: Env) -> None:
    """Its tabs would all send the browser back to the start (#888)."""
    await bound(env)
    env.contexts["ev-a"]["status"] = "archived"
    text = (await page(env, "/")).text
    for tab in ("/bot/channels", "/bot/check", "/bot/commands"):
        assert f'href="{tab}"' not in text


async def test_a_tenancy_error_on_a_page_is_a_page(env: Env) -> None:
    async with env.client("unknown.example.test") as c:
        r = await c.get("/", headers=env.admin())
    assert r.status_code == 404
    assert r.headers["content-type"].startswith("text/html") and "<main" in r.text
    async with env.client("unknown.example.test") as c:
        api = await c.get("/api/bot/connection", headers=env.admin())
    assert api.json()["error"]["code"] == "not_found"  # the API keeps its JSON


async def test_an_archived_event_with_no_server_offers_no_setup(env: Env) -> None:
    env.contexts["ev-a"]["status"] = "archived"
    r = await page(env, "/")
    assert "takes no new server" in r.text and "Which bot speaks for" not in r.text


async def test_an_archived_event_leads_on_to_the_next_event(env: Env) -> None:
    """O8 of the step 6 book, beside mockup 15: no setup words, Clone into the next event, and
    what still works."""
    env.contexts["ev-a"]["status"] = "archived"
    for setup in (False, True):
        if setup:
            await bound(env)
        text = words(await page(env, "/"))
        assert "Connect your event's Discord server" not in text
        assert (
            '<a class="lanstage-button lanstage-button--primary" href="/admin/event#series">'
            in text
        )
        assert "Clone into the next event" in text
        assert "Disconnecting and clearing the bot still work." in text
    assert "Demo Community · connected" in text


async def test_the_overview_on_a_phone_leads_with_what_needs_doing(env: Env) -> None:
    """O7: the cards that need a look first, the rest folded into one line (a phone hides the
    fine cards, bot.css), and What happened a plain timed list."""
    await bound(env)
    await ready(env)
    r = await page(env, "/")
    text = words(r)
    fine = text.split('class="bot-fine"', 1)[1].split("</p>", 1)[0]
    # The commands are being registered and no check has run: those two need a look. Activity
    # is off, which needs nothing either.
    assert "<b>4 more need nothing now:</b> Bot · Server · Activity · Posts and DMs" in fine
    looks = text.split("bot-card bot-card--degraded")[1:]
    assert ["Being registered." in looks[0], "Not run yet" in looks[1]] == [True, True]
    assert text.index("bot-card--degraded") < text.index('class="bot-fine"')
    # A plain timed list (ui.css's history): no box per line (bot.css draws none).
    assert 'class="lanstage-history bot-history"' in text
    css = (await page(env, "/static/bot.css")).text
    assert ".bot-history li" not in css


async def test_a_time_on_another_day_names_its_day(env: Env) -> None:
    await bound(env)
    await env.sql(
        "ev-a",
        "UPDATE bot_bindings SET commands_status = 'registered',"
        " commands_registered_at = '2026-11-26T15:11:00Z'",
    )
    assert "at Thu 15:11" in (await page(env, "/commands")).text


async def test_discord_down_and_a_missing_intent_are_named(env: Env) -> None:
    await bound(env)
    await ready(env, status="connecting", error_code="discord_unavailable")
    assert "Discord has not answered since" in (await page(env, "/")).text
    await ready(env, error_code="intents_missing")
    assert "Who plays what is off" in (await page(env, "/")).text


async def test_the_words_after_a_change_come_from_the_page_never_the_query(env: Env) -> None:
    r = await page(env, "/?error=token_invalid")
    assert "Discord refused that token" in r.text
    r = await page(env, "/?error=%3Cb%3Ehi")
    assert "<b>hi" not in r.text and "The platform refused the change" in r.text


async def test_the_static_files_are_served_and_nothing_else(env: Env) -> None:
    async with env.client() as c:
        css = await c.get("/static/bot.css")
        js = await c.get("/static/discord.js")
        other = await c.get("/static/../app.py")
    assert css.status_code == 200 and css.headers["content-type"].startswith("text/css")
    assert js.status_code == 200 and "text/javascript" in js.headers["content-type"]
    assert other.status_code == 404


async def test_discord_down_is_named_after_an_unbind_too(env: Env) -> None:
    await bound(env)
    assert await unbind(env.deps, "ev-a", "unbound", "u_org")
    await ready(env, status="connecting", error_code="discord_unavailable")
    assert "Discord has not answered since" in (await page(env, "/")).text


async def test_credentials_changed_on_another_day_name_the_day(env: Env) -> None:
    box = env.deps.secrets
    await env.sql(
        "ev-a",
        "INSERT INTO bot_connections (mode, application_id, bot_token, client_secret,"
        " key_version, updated_at, updated_by, revision)"
        " VALUES ('own', $1, $2, $3, 1, '2026-11-26T15:11:00Z', 'u_org', 3)",
        OWN,
        box.seal("t", f"bot:token:ev-a:{OWN}"),
        box.seal("s", f"bot:secret:ev-a:{OWN}"),
    )
    assert "changed Thu 15:11" in (await page(env, "/setup")).text


async def test_the_overview_starts_the_statistics_from_now(env: Env) -> None:
    """#917: the event admin's reset, which waits 10 s with Undo (#1603: nothing is deleted, so
    it asks nothing), and what the screens count from."""
    await bound(env)
    await ready(env)
    env.deps.settings = FakeSettings({"stats_window_hours": 72})
    r = await page(env, "/")
    assert page_problems(r.text) == []
    stats = words(r).split("Statistics on the screens", 1)[1]
    assert "player-hours over the last 72 hours, from the bot's first count" in stats
    form = r.text.split('data-bot-api="/api/bot/stats/since"', 1)[1].split("</form>", 1)[0]
    assert 'data-bot-method="POST"' in form
    assert 'data-bot-undo="Statistics counted from now"' in form
    assert "data-lanstage-ask" not in form
    assert "Start the statistics from now" in form
    assert "Count from the first count again" not in r.text
    env.deps.settings.values["stats_since"] = "2026-11-27T08:30:00Z"
    r = await page(env, "/")
    assert "counted from 08:30" in words(r)
    assert 'data-bot-method="DELETE"' in r.text and "Count from the first count again" in r.text


async def test_a_reader_sees_where_the_statistics_count_from_but_no_reset(env: Env) -> None:
    await bound(env)
    await ready(env)
    env.deps.settings = FakeSettings({"stats_since": "2026-11-27T08:30:00Z"})
    r = await page(env, "/", env.reader())
    assert "counted from 08:30" in words(r)
    assert "/api/bot/stats/since" not in r.text


async def test_the_overview_stands_while_admin_does_not_answer(env: Env) -> None:
    await bound(env)
    await ready(env)
    env.deps.settings = FakeSettings(down=True)
    r = await page(env, "/")
    assert r.status_code == 200 and "Statistics on the screens" not in r.text


async def test_unbinding_and_the_platform_bot_ask_on_the_page(env: Env) -> None:
    """#1603: what can't be brought back asks on the page (the shell's undo.js), never with the
    browser's confirm: the title, what follows, the loss, and the buttons that say what they do."""
    await bound(env)
    await ready(env)
    r = await page(env, "/")
    unbind = r.text.split('class="bot-unbind"', 1)[1].split("</form>", 1)[0]
    assert "data-lanstage-ask" in unbind and "data-bot-confirm" not in unbind
    assert "This can&#x27;t be undone." in unbind and 'data-ask-keep="Keep it"' in unbind
    assert 'data-ask-title="Disconnect ' in unbind and 'data-ask-act="Disconnect ' in unbind


async def test_a_hostname_no_event_claims_gets_its_page_files_and_no_event_look(env: Env) -> None:
    # The Discord page's 404 there still draws with bot's own files, and links no event tokens,
    # which answer 404 on such a hostname (contracts/theming.md, The current tokens, #1713).
    async with env.client("nowhere.example.test") as c:
        page = await c.get("/")
        names = ("bot.css", "channels.css", "finals.css", "discord.js")
        files = [await c.get(f"/static/{name}") for name in names]
        unknown = await c.get("/static/nope.css")
    assert page.status_code == 404 and unknown.status_code == 404
    assert "/theming/current/" not in page.text and 'src="/bot/static/discord.js"' in page.text
    assert [f.status_code for f in files] == [200] * 4
