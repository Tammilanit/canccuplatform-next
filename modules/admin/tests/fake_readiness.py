"""Each part's readiness answer for the control center's tests (lanstage_kit.readiness, #1599)."""

from __future__ import annotations


def check(
    id: str,
    name: str,
    *,
    ready: bool = True,
    severity: str = "minor",
    read: str = "",
    fix: str = "",
) -> dict[str, object]:
    """One readiness check as a part answers it (lanstage_kit.readiness, #1599)."""
    right = read or f"{id.split('.')[0]}.read"
    return {
        "id": id,
        "name": name,
        "severity": severity,
        "ready": ready,
        "text": f"{name.capitalize()} is not ready",
        "why": f"Why {name} matters.",
        "read_right": right,
        "fix": {"href": f"/fix/{id}", "label": f"Fix {name}", "right": fix or right},
    }


def ready_everywhere() -> dict[str, list[dict[str, object]]]:
    """Every part's checks, all ready, read and fixed with rights an event admin holds."""
    return {
        "screen": [check("screen.zones", "screens", read="screen.devices.read")],
        "agenda": [
            check("agenda.items", "run of show", read="agenda.items.write"),
            check("agenda.ends", "end times", read="agenda.crew.read"),
        ],
        "theming": [check("theming.published", "theme", read="theming.theme.write")],
        "bot": [
            check("bot.discord", "Discord", read="bot.connection.read"),
            check("bot.channels", "bot's channels", read="bot.connection.read"),
        ],
        "tenants": [
            check("tenants.wifi", "Wi-Fi", read="tenants.venue_info.write"),
            check("tenants.doors", "doors' time", read="tenants.event.write"),
        ],
        # #1602: Food, the tournament, Games and Moments.
        "pizza": [
            check("pizza.pizzerias", "pizzeria", read="pizza.menu.write"),
            check("pizza.menu", "food menu", read="pizza.menu.write"),
            check("pizza.crew", "food crew", read="pizza.order.manage"),
        ],
        "tournament": [
            check("tournament.games", "tournament games", read="tournament.crew.manage"),
            check("tournament.times", "tournament times", read="tournament.crew.manage"),
        ],
        "games": [check("games.reader", "who plays what", read="games.catalogue.moderate")],
        "moments": [check("moments.stories", "stories", read="moments.read")],
    }
