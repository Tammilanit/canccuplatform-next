"""The bodies of the framework's private answers (interactions.py): a form as Discord's modal, and
a reply with its buttons, each component signed for its command (components.py)."""

from __future__ import annotations

from typing import Any

from lanstage_kit.access import TenantContext

from .deps import Deps
from .framework import BUTTON_STYLES, Command, Form, Reply
from .guard import guarded

EPHEMERAL = 64
MODAL = 9


def form(d: Deps, ctx: TenantContext, command: Command, opened: Form) -> dict[str, Any]:
    custom_id = d.components.make(  # type: ignore[union-attr]
        ctx["tenant_id"], command.component_key, opened.step, opened.args, d.now()
    )
    rows = [
        {
            "type": 1,
            "components": [
                {
                    "type": 4,
                    "custom_id": f.id,
                    "label": f.label,
                    "style": 2 if f.long else 1,
                    "value": f.value,
                    "max_length": f.max_length,
                    "required": f.required,
                }
                | ({"placeholder": f.placeholder[:100]} if f.placeholder else {})
            ],
        }
        for f in opened.fields
    ]
    return {
        "type": MODAL,
        "data": {"custom_id": custom_id, "title": opened.title, "components": rows},
    }


def message(
    d: Deps, ctx: TenantContext, command: Command, reply: Reply, color: int | None
) -> dict[str, Any]:
    embeds = [e if "color" in e or color is None else {**e, "color": color} for e in reply.embeds]
    buttons = []
    for b in reply.buttons:
        button: dict[str, Any] = {"type": 2, "label": b.label, "style": BUTTON_STYLES[b.style]}
        if b.url is not None:
            button |= {"style": BUTTON_STYLES["link"], "url": b.url}
        else:
            button["custom_id"] = d.components.make(  # type: ignore[union-attr]
                ctx["tenant_id"], command.component_key, b.step, b.args, d.now()
            )
        buttons.append(button)
    rows = [{"type": 1, "components": buttons[i : i + 5]} for i in range(0, len(buttons), 5)]
    return guarded(
        {"content": reply.content, "embeds": embeds, "components": rows, "flags": EPHEMERAL}
    )
