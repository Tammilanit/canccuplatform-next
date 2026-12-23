"""Who may see and change a module's settings (#746; contracts/admin.md, Settings).

Organisers hold `admin.settings.read` and `admin.settings.write`, which cover every module. A
module's lead holds `<module>.settings.write`, which changes that module's settings and no other's.
Whoever holds any other right of the module is its crew and sees its settings read-only. Admin's
own settings (the event's time zone, language and alerts) are the organisers' alone: the on-duty
preset's `admin.*` rights are no crew of the event's basics. Admin's settings API checks this rule;
kit-ts's settings-rights.ts is the same rule for the modules' own Settings tabs.
"""

from __future__ import annotations

from collections.abc import Collection

ORGANISER_READ = "admin.settings.read"
ORGANISER_WRITE = "admin.settings.write"
ADMIN = "admin"


def settings_write_right(module: str) -> str:
    return f"{module}.settings.write"


def may_write_settings(rights: Collection[str], module: str) -> bool:
    if ORGANISER_WRITE in rights:
        return True
    return module != ADMIN and settings_write_right(module) in rights


def may_read_settings(rights: Collection[str], module: str) -> bool:
    if ORGANISER_READ in rights or may_write_settings(rights, module):
        return True
    return module != ADMIN and any(r.startswith(f"{module}.") for r in rights)
