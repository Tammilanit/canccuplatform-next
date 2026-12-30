"""What the handlers share."""

from __future__ import annotations

import asyncio
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field
from datetime import UTC, datetime
from typing import Any

from lanstage_kit import Outbox, SecretBox

from .catalogue import Catalogue, no_games
from .components import ComponentKeys
from .config import Hosts, SharedApp
from .db import Db
from .discord_api import DiscordApi
from .gateway import Connector
from .lease import KeyStore
from .status import StatusBoard


@dataclass
class Deps:
    db: Db
    rights: Any
    """The kit's RightsChecker, or a test's fake."""
    board: StatusBoard
    shared: SharedApp | None
    secrets: SecretBox
    discord: DiscordApi
    outbox: Outbox
    keys: KeyStore
    """Valkey: the bind's single-use states besides the pool's keys."""
    tenants: Any
    """The kit's TenantResolver: another event by its id (`by_id`)."""
    users: Any
    """access.UsersReader, or a test's fake."""
    audit: Any
    """access.TenantsAudit, or a test's fake."""
    hosts: Hosts
    series: Any
    """access.SeriesReader, or a test's fake."""
    gateway: Connector
    """The gateway's transport (transport.connect_gateway): the one-token check's probe."""
    now: Callable[[], datetime] = field(default=lambda: datetime.now(UTC))
    commands: tuple[Any, ...] = ()
    """The framework's commands (framework.Command), each under its feature flag."""
    components: ComponentKeys | None = None
    acting: Any = None
    """acting.ActingClient: a command acting in a module as its person."""
    look: Any = None
    """look.EventLook: the event's name and colour."""
    http: Any = None
    """An httpx.AsyncClient for outside providers (providers.py)."""
    settings: Any = None
    """The kit's SettingsClient for the bot's own settings (`announce_role`), or a test's fake."""
    event_settings: Any = None
    """The kit's SettingsClient for admin's own settings: the event's `language` (speech.py);
    None speaks English."""
    agenda: Any = None
    """board.AgendaNow: the run of show's now and next for the board, or a test's fake."""
    footage: Any = None
    """footage_pickup.TournamentFootage: the tournament's crew queue of clips and photos."""
    footage_gate: asyncio.Semaphore = field(default_factory=lambda: asyncio.Semaphore(1))
    """One clip downloaded and handed over at a time in this container: each may be 200 MB, so a
    burst never holds many in memory at once (#1258; footage_pickup.py)."""
    held: Callable[[str], Any] = lambda application_id: None
    """The client this container holds for an application (pool.Pool.client), or None: the
    run-of-show posts and the DMs go through its queue."""
    catalogue: Callable[[str], Awaitable[Catalogue]] = no_games
    """catalogue.GamesReader: Discord's list and the event's entries, for every count and read."""
    finals: Any = None
    """finals_app.FinalsApp: the calls to the event's mini tourney."""
    dev: bool = False
    """A dev host (`LANSTAGE_VERSION` `dev`): DMs only to the event's dev allowlist (dev_dms.py)."""
