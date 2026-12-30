"""Entry point: `python -m lanstage_bot.main` serves on port 8080 and runs the client pool in the
same container (one container for the API and the gateway, O2 of the step 6 plan)."""

from __future__ import annotations

import asyncio
import logging
import os
import secrets
import socket
from typing import Any
from urllib.parse import urlsplit

import httpx
import uvicorn
from lanstage_kit import (
    AdminClient,
    Bus,
    ConfigError,
    Event,
    Health,
    IpMode,
    Outbox,
    RightsChecker,
    SecretBox,
    ServiceIdentity,
    SettingsClient,
    TenantResolver,
    UnknownHost,
    ValkeyStreamStore,
    bot_admin_key_from_env,
    create_logger,
    load_config,
    postgres_check,
    service_key_from_env,
    valkey_check,
)

from . import (
    alert_posts,
    commands,
    finals_reader,
    food,
    footage_pickup,
    lifecycle,
    posts,
    run_of_show,
    store,
)
from .access import SeriesReader, TenantsAudit, UsersReader
from .acting import ActingClient, module_url
from .alert_admin import AlertAdmin
from .alert_sender import AlertSender
from .app import create_app
from .board import AgendaNow
from .catalogue import GamesReader
from .checks import discord_checks
from .client import DiscordClient
from .components import ComponentKeys
from .config import DiscordConfig, Hosts, discord_config
from .db import Db
from .deps import Deps
from .discord_api import DiscordApi
from .dms import Dms
from .feeds import Feeds
from .finals_app import FinalsApp
from .finals_feed import Feed
from .footage_pickup import FootagePosts, TournamentFootage
from .interactions import Interactions
from .lease import ValkeyKeys
from .living import Editor
from .look import EventLook
from .match_voice import MatchVoice
from .photo_reactions import PhotoReactions
from .platform_guild import PlatformGuild
from .pool import Pool
from .room_watch import RoomWatch
from .router import FEEDS, INTENTS, Directory, Router
from .status import ClientEvents, StatusBoard
from .transport import connect_gateway

log = logging.getLogger("lanstage_bot.main")


def settings() -> tuple[Any, DiscordConfig, ServiceIdentity, SecretBox, bytes, bytes | None]:
    config = load_config()
    create_logger(config.module)
    missing = [
        n for n in ("LANSTAGE_DATABASE_URL", "LANSTAGE_TENANTS_URL") if not os.environ.get(n)
    ]
    if missing:
        raise SystemExit(f"missing environment variable(s): {', '.join(missing)}")
    try:
        key = service_key_from_env()
        return (
            config,
            discord_config(os.environ),
            ServiceIdentity(config.module, key),
            SecretBox.from_env(),
            key,
            bot_admin_key_from_env(),
        )
    except ConfigError as exc:
        raise SystemExit(str(exc)) from exc


async def serve() -> None:
    config, discord, identity, box, service_key, bot_admin_key = settings()
    if bot_admin_key is None:
        log.warning("LANSTAGE_BOT_ADMIN_KEY is not set: commands cannot act for anyone")
    # The stack logs in as a plain role and migrates as the migration role (0013 item 5).
    db = await Db.connect(
        os.environ["LANSTAGE_DATABASE_URL"],
        migrate_url=os.environ.get("LANSTAGE_MIGRATE_DATABASE_URL") or None,
    )
    streams = ValkeyStreamStore.from_url(config.valkey_url)
    bus = Bus(streams, config.module)
    keys = ValkeyKeys.from_url(config.valkey_url)
    board = StatusBoard(keys)
    rights = RightsChecker(AdminClient(config.admin_url))
    hosts = Hosts(
        signin=os.environ.get("LANSTAGE_SIGNIN_HOSTNAME") or None,
        superadmin=os.environ.get("LANSTAGE_SUPERADMIN_HOSTNAME") or None,
        public_url=os.environ.get("LANSTAGE_PUBLIC_URL") or None,
    )
    ip_mode = config.version == "dev" and os.environ.get("LANSTAGE_IP_MODE") == "demo"
    tenants_url = os.environ["LANSTAGE_TENANTS_URL"]
    outside = httpx.AsyncClient(timeout=8.0)
    resolver = TenantResolver(
        tenants_url,
        platform_hosts=[h for h in (hosts.signin, hosts.superadmin) if h],
        ip_mode=IpMode(config.version) if ip_mode else None,
        service=identity,
    )
    d = Deps(
        db=db,
        rights=rights,
        board=board,
        shared=discord.shared,
        secrets=box,
        discord=DiscordApi(httpx.AsyncClient(timeout=15.0), discord.api_url),
        outbox=Outbox(bus, db),
        keys=keys,
        tenants=resolver,
        users=UsersReader(tenants_url, identity),
        audit=TenantsAudit(tenants_url, identity),
        hosts=hosts,
        series=SeriesReader(tenants_url),
        gateway=connect_gateway,
        commands=commands.COMMANDS,
        components=ComponentKeys.from_service_key(service_key),
        # 8 s a request, and a command's call is two in a row (admin's acting token, then the
        # module): up to 16 s, past the framework's 10 s, which stops the handler with its "too
        # slow" sentence; the timeout only keeps a call from hanging on after that.
        acting=ActingClient(config.admin_url, identity, bot_admin_key, outside),
        look=EventLook(tenants_url, module_url("theming"), identity, outside),
        http=outside,
        settings=SettingsClient(AdminClient(config.admin_url), config.module, service=identity),
        # Admin's own settings hold the event's language, the one module's settings another reads.
        event_settings=SettingsClient(AdminClient(config.admin_url), "admin", service=identity),
        agenda=AgendaNow(module_url("agenda"), identity, outside),
        # Discord's list and the event's entries, the last good copy kept while games is down.
        catalogue=GamesReader(module_url("games"), identity, outside),
        dev=config.version == "dev",
        footage=TournamentFootage(module_url("tournament"), identity, outside),
    )
    d.finals = finals_app(d, resolver, hosts, config.version)
    directory = Directory(d)

    # Alerts in Discord (#1303): admin's claims and the platform guild's paths.
    alert_admin = AlertAdmin(config.admin_url, identity, bot_admin_key, outside)

    async def on_admin(event: Event) -> None:
        await rights.handle_event(event)
        await alert_posts.record(d, event)  # the platform's incidents

    async def on_event_admin(event: Event) -> None:
        await d.settings.handle_event(event)
        await d.event_settings.handle_event(event)
        await food.on_language(d, event)  # the living messages follow the event's language
        await alert_posts.record(d, event)  # the event's incidents

    async def on_platform(event: Event) -> None:
        resolver.handle_event(event)
        await lifecycle.on_platform(d, event)

    async def on_tenant(event: Event) -> None:
        resolver.handle_event(event)  # a status change (archived) reaches the next request
        await lifecycle.on_tenant(d, directory, event)

    async def on_bot(event: Event) -> None:
        await lifecycle.on_bot(directory, event)

    async def on_moments(event: Event) -> None:
        await posts.on_moments(d, event)

    bus.subscribe(["admin"], on_admin)
    bus.subscribe(["tenants"], on_platform)
    bus.subscribe_tenants(["tenants"], on_tenant)
    bus.subscribe_tenants(["bot"], on_bot)
    bus.subscribe_tenants(["admin"], on_event_admin)
    bus.subscribe_tenants(["moments"], on_moments)
    dms = Dms(d)

    async def on_agenda(event: Event) -> None:
        await run_of_show.on_agenda(d, event)

    async def on_pizza(event: Event) -> None:
        await food.on_pizza(d, event)

    # One subscription each, so a slow one never holds the others' events.
    bus.subscribe_tenants(["agenda"], on_agenda)
    bus.subscribe_tenants(["pizza"], on_pizza)
    bus.subscribe_tenants(["notify"], dms.on_notify)
    watch = RoomWatch(d)
    match_voice = MatchVoice(d, watch)
    bus.subscribe_tenants(["matches"], match_voice.on_matches)

    async def on_tournament(event: Event) -> None:
        await footage_pickup.on_tournament(d, event)

    bus.subscribe_tenants(["tournament"], on_tournament)

    events = ClientEvents(bus, lambda app_id: store.tenants_served(db, app_id))
    reports: set[asyncio.Task[None]] = set()

    async def report(client: DiscordClient) -> None:
        try:
            await board.publish(client.application_id, client.status, client.bot_user)
            await events.changed(client.application_id, client.status)
        except Exception:
            log.exception("reporting the status of application %s failed", client.application_id)

    def on_status(client: DiscordClient) -> None:
        task = asyncio.create_task(report(client))
        reports.add(task)
        task.add_done_callback(reports.discard)

    closing: set[asyncio.Task[None]] = set()

    async def open_client(application_id: str, token: str) -> DiscordClient:
        holder: list[DiscordClient] = []
        interactions = Interactions(d, application_id, directory.context, lambda: holder[0].rest)
        # The feeds and the guild's channels, routed and gated by their flags (router.py).
        feeds = Feeds(d, application_id, directory)
        editor = Editor(d, application_id, directory)
        alerts = AlertSender(d, application_id, directory, alert_admin)
        handlers: dict[str, Any] = {key: feeds.on for key in (*set(FEEDS.values()), "guild")}
        handlers["interaction"] = interactions
        handlers["photos"] = PhotoReactions(
            d, directory.context, lambda: holder[0].rest, directory.photos_channel
        )
        handlers["match_voice"] = watch.on
        footage = handlers["footage"] = FootagePosts(d, directory.context, lambda: holder[0].rest)
        handlers["platform"] = PlatformGuild(d, alert_admin, lambda: holder[0].rest)
        router = Router(d, application_id, directory, handlers=handlers)

        backstop: list[asyncio.Task[None]] = []

        def stop() -> None:
            router.close()
            interactions.close()
            footage.close()
            watch.forget()
            for task in backstop:
                task.cancel()
            for task in (
                asyncio.create_task(feeds.close()),
                asyncio.create_task(editor.close()),
                asyncio.create_task(alerts.close()),
            ):
                closing.add(task)
                task.add_done_callback(closing.discard)

        async def dispatch(event: str, data: dict[str, Any]) -> None:
            await router.dispatch(event, data)
            try:
                await editor.on_gateway(event, data)
            except Exception:
                log.exception("checking the living messages after %s failed", event)

        client = DiscordClient(
            application_id,
            token,
            http=httpx.AsyncClient(timeout=15.0),
            api_url=discord.api_url,
            connector=connect_gateway,
            intents=INTENTS,
            on_status=on_status,
            on_dispatch=dispatch,
            on_stop=stop,
        )
        holder.append(client)
        router.rest = client.rest
        feeds.rest = client.rest
        feeds.request_members = client.request_members
        feeds.in_guild = router.guilds.__contains__
        feeds.ready = lambda: client.gateway_ready
        feeds.start()
        editor.rest = client.rest
        editor.ready = lambda: client.status["status"] == "ready"
        editor.start()
        alerts.rest = client.rest
        alerts.ready = editor.ready
        alerts.start()
        backstop.append(asyncio.create_task(match_voice.run(application_id)))
        return client

    async def wanted() -> dict[str, str]:
        tokens = await store.own_applications(db, box)
        if discord.shared is not None:  # the contract refuses it as an own application anyway
            tokens[discord.shared.application_id] = discord.shared.token
        return tokens

    pool = Pool(
        holder=f"{socket.gethostname()}-{secrets.token_hex(4)}",
        keys=keys,
        board=board,
        wanted=wanted,
        open_client=open_client,
    )
    d.held = pool.client
    running = asyncio.create_task(pool.run())
    sending = asyncio.create_task(d.outbox.run())  # what a write's own flush left
    registering = asyncio.create_task(commands.register_all(d))
    reading_finals = asyncio.create_task(finals_reader.run(d))

    async def ping() -> None:
        async with db.platform() as conn:
            await conn.fetchval("SELECT 1")

    shared_id = None if discord.shared is None else discord.shared.application_id
    checks = discord_checks(board, shared_id, lambda: store.own_application_ids(db))
    health = Health(
        config.module,
        config.version,
        {"postgres": postgres_check(ping), "valkey": valkey_check(streams), **checks},
    )
    app = create_app(
        d,
        health,
        resolver,
        identity,
        dev_tools=config.version == "dev",
        match_voice=match_voice,
    )
    trusted = os.environ.get("LANSTAGE_TRUSTED_PROXIES", "127.0.0.1")
    server = uvicorn.Server(
        uvicorn.Config(
            app,
            host="0.0.0.0",
            port=8080,
            log_config=None,
            proxy_headers=True,
            forwarded_allow_ips=trusted,
        )
    )
    try:
        await server.serve()
    finally:
        await pool.close()  # hands the leases over at once instead of after 30 s
        await asyncio.gather(*closing, return_exceptions=True)  # the feeds' last write behind
        await dms.close()
        # The tick in flight ends by itself: a client it still opens is closed and its lease
        # released (pool.py), which a cancel in the middle of opening would skip.
        await asyncio.wait({running}, timeout=15)
        running.cancel()
        sending.cancel()
        registering.cancel()
        reading_finals.cancel()
        await events.close()
        await keys.close()


def finals_app(d: Deps, resolver: TenantResolver, hosts: Hosts, version: str) -> FinalsApp:
    """The mini tourney's client: its own HTTP client, which never follows a redirect, and the
    demo feed in place of an app on a dev version that names one."""

    async def own_host(host: str) -> bool:
        if (
            host in {hosts.signin, hosts.superadmin}
            or host == urlsplit(hosts.public_url or "").hostname
        ):
            return True
        try:
            await resolver.resolve(host)
        except UnknownHost:
            return False
        return True

    path = os.environ.get("LANSTAGE_BOT_FINALS_FEED") or None
    feed = Feed.load(path, d.now) if path and version == "dev" else None
    http = httpx.AsyncClient(follow_redirects=False)
    return FinalsApp(http, own_host=own_host, feed=feed)


def main() -> None:
    asyncio.run(serve())


if __name__ == "__main__":
    main()
