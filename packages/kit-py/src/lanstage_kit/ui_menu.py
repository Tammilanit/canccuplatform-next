"""The Event menu of the organiser shell: the copy kit-py draws of packages/ui/src/menu.json, which
tests/test_ui.py holds to that file (its `$comment` says what each field means)."""

from __future__ import annotations

from typing import Any

MENU: dict[str, Any] = {
    "groups": [
        # Unlabelled, at the top (sheets 02 and 03): the organisers' control center, and the crew
        # desk, which anyone with a role opens (#744).
        {
            "label": "",
            "items": [
                {
                    "id": "home",
                    "label": "Control center",
                    "href": "/admin/",
                    "icon": "home",
                    "rights": ["admin.settings.read"],
                },
                {
                    "id": "desk",
                    "label": "Crew desk",
                    "href": "/admin/desk",
                    "icon": "check-circle",
                    "rights": ["*"],
                },
            ],
        },
        {
            "label": "Run the event",
            "items": [
                {
                    "id": "agenda",
                    "label": "Run of show",
                    "href": "/agenda/",
                    "icon": "calendar",
                    "rights": ["agenda.items.write", "agenda.crew.read"],
                },
                {
                    "id": "notify",
                    "label": "Notifications",
                    "href": "/notify/admin/topics",
                    "icon": "bell",
                    "rights": ["notify.topics.write", "notify.stats.read"],
                    "module": "notify",
                },
                {
                    "id": "announce",
                    "label": "Announcements",
                    "href": "/moments/announce",
                    "icon": "megaphone",
                    "rights": ["moments.announce"],
                    "module": "moments",
                },
                {
                    "id": "food",
                    "label": "Food",
                    "href": "/pizza/crew",
                    "icon": "food",
                    "rights": ["pizza.order.manage", "pizza.menu.write", "pizza.record.read"],
                    "module": "pizza",
                },
                {
                    "id": "games",
                    "label": "Games",
                    "href": "/games/crew",
                    "icon": "gamepad",
                    "rights": [
                        "games.catalogue.moderate",
                        "games.ignore.write",
                        "games.notes.write",
                        "admin.settings.read",
                    ],
                    "module": "games",
                },
                {
                    "id": "tournament",
                    "label": "Tournament",
                    "href": "/tournament/crew",
                    "icon": "flag",
                    "rights": ["tournament.crew.manage", "tournament.settings.write"],
                    "module": "tournament",
                },
            ],
        },
        {
            "label": "Screens and look",
            "items": [
                {
                    "id": "screen",
                    "label": "Screen studio",
                    "href": "/admin/screen/",
                    "icon": "monitor",
                    "rights": [
                        "screen.devices.read",
                        "screen.zones.write",
                        "screen.ticker.write",
                        "screen.content.read",
                        "screen.bundle.write",
                    ],
                    "module": "screen",
                },
                {
                    "id": "theme",
                    "label": "Theme studio",
                    "href": "/theming/studio/",
                    "icon": "palette",
                    "rights": ["theming.theme.write"],
                },
            ],
        },
        {
            "label": "Admin",
            "items": [
                {
                    "id": "settings",
                    "label": "Settings",
                    "href": "/admin/settings",
                    "icon": "sliders",
                    # Organisers, and whoever may see some module's settings (#746).
                    "rights": [
                        "admin.settings.read",
                        "agenda.crew.read",
                        "agenda.items.write",
                        "agenda.settings.write",
                        "bot.connection.read",
                        "bot.presence.read",
                        "bot.settings.write",
                        "games.catalogue.moderate",
                        "games.ignore.write",
                        "games.notes.write",
                        "games.settings.write",
                        "notify.checkin.display",
                        "notify.settings.write",
                        "notify.stats.read",
                        "notify.topics.write",
                        "pizza.menu.write",
                        "pizza.order.manage",
                        "pizza.order.open",
                        "pizza.record.read",
                        "pizza.settings.write",
                        "screen.bundle.write",
                        "screen.content.read",
                        "screen.content.write",
                        "screen.devices.pair",
                        "screen.devices.read",
                        "screen.devices.write",
                        "screen.photos.write",
                        "screen.push.write",
                        "screen.settings.read",
                        "screen.settings.write",
                        "screen.ticker.write",
                        "screen.zones.write",
                    ],
                },
                {
                    "id": "health",
                    "label": "Health",
                    "href": "/admin/health-view",
                    "icon": "pulse",
                    "rights": ["admin.health.read"],
                },
                {
                    "id": "profile",
                    "label": "Event profile",
                    "href": "/admin/profile",
                    "icon": "box",
                    "rights": ["admin.profile.read"],
                },
                {
                    "id": "people",
                    "label": "People",
                    "href": "/admin/people",
                    "icon": "users",
                    "rights": ["admin.rights.write"],
                },
                {
                    "id": "discord",
                    "label": "Discord",
                    "href": "/bot/",
                    "icon": "chat",
                    "rights": ["bot.connection.read"],
                    "module": "bot",
                },
                {
                    "id": "integrations",
                    "label": "Integrations",
                    "href": "/pizza/integrations",
                    "icon": "lock",
                    "rights": ["admin.integrations.write"],
                    "module": "pizza",
                },
            ],
        },
    ],
    "quick_add": {
        "label": "Quick add",
        "href": "/agenda/add",
        "icon": "plus",
        "rights": ["agenda.items.write"],
    },
    "bar": [
        {"id": "agenda", "label": "Run of show", "narrow": "Show"},
        {"id": "notify", "label": "Notifications"},
        {"id": "quick_add"},
        {"id": "screen", "label": "Screens"},
    ],
    "sign_out": "/admin/sign-out",
    "account": "/admin/account",
}
