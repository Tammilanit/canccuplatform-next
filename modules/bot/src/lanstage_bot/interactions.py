"""Running a command (contracts/bot.md, The command framework; E5 of the step 6 plan).

The router hands an interaction here only for a guild bound for this client's application and an
event that is not archived, inside the event's tenant. Every answer is private. A command, or a
component that does not open a form, is deferred at once, so Discord's 3-second limit never
decides; the handler then has 10 seconds, after which the person reads "did not answer in time.
Nothing was sent" and the handler is stopped. Every module call carries the interaction id and
its number within the interaction as its idempotency key, so two calls of one interaction never
share a stored answer. An answer that goes before the first callback (a form, "not on here")
reads only the kept look, never tenants or theming, which could miss Discord's 3 seconds. The flag
is checked again here: a command registered before its flag went off says it is not on, and does
nothing."""

from __future__ import annotations

import asyncio
import itertools
import logging
from collections.abc import Awaitable, Callable
from typing import Any

from lanstage_kit import current_tenant
from lanstage_kit.access import TenantContext

from . import attachments, finals_provider, photos, providers, replies, speech
from .components import Component
from .deps import Deps
from .framework import (
    Button,
    Command,
    Context,
    Form,
    FormOpener,
    NeedsSignIn,
    NoRight,
    Refused,
    Reply,
    Unreachable,
)
from .guard import guarded
from .notes import Notes
from .payloads import caller_of, command_options, form_values, target_of
from .texts import pick, text

log = logging.getLogger("lanstage_bot.interactions")

COMMAND, COMPONENT, MODAL_SUBMIT = 2, 3, 5
MESSAGE, DEFERRED_MESSAGE, DEFERRED_UPDATE = 4, 5, 6
EPHEMERAL = replies.EPHEMERAL
DEADLINE_S = 10.0
EXPIRY_MAX_S = 15 * 60
"""Discord lets the bot edit a private answer for 15 minutes: a later expiry cannot be shown."""


async def _opened(form: Form | Reply | Awaitable[Form | Reply]) -> Form | Reply:
    return form if isinstance(form, Form | Reply) else await form


class Interactions:
    def __init__(
        self,
        d: Deps,
        application_id: str,
        context: Callable[[str], Awaitable[TenantContext | None]],
        rest: Callable[[], Any],
        *,
        deadline_s: float = DEADLINE_S,
        sleep: Callable[[float], Awaitable[None]] = asyncio.sleep,
    ) -> None:
        self._d = d
        self._application_id = application_id
        self._context = context
        self._rest = rest
        self._deadline = deadline_s
        self._sleep = sleep
        self._commands: dict[str, Command] = {c.name: c for c in d.commands}
        self._by_key: dict[str, Command] = {c.component_key: c for c in d.commands}
        self._expiring: set[asyncio.Task[None]] = set()
        self._running: set[asyncio.Task[None]] = set()

    async def __call__(self, event: str, data: dict[str, Any]) -> None:
        """Starts the interaction as its own task and returns at once: the gateway's receive loop
        must read the next interaction while this one's handler runs, or a slow command would make
        every other one on the shard miss Discord's 3-second deferral. The task copies the
        router's tenant scope (contextvars) when it is created."""
        if current_tenant() is None:
            return
        task = asyncio.create_task(self._handle(data))
        self._running.add(task)
        task.add_done_callback(self._finished)

    def _finished(self, task: asyncio.Task[None]) -> None:
        self._running.discard(task)
        if not task.cancelled() and task.exception() is not None:
            log.error("an interaction failed", exc_info=task.exception())

    async def settled(self) -> None:
        while self._running:
            await asyncio.wait(set(self._running))

    async def _handle(self, data: dict[str, Any]) -> None:
        tenant = current_tenant()  # the router's: the guild's route, never a field of Discord's
        if tenant is None:
            return
        ctx = await self._context(tenant)
        if ctx is None:
            return
        kind = data.get("type")
        if kind == COMMAND:
            await self._command(ctx, data)
        elif kind in (COMPONENT, MODAL_SUBMIT):
            await self._component(ctx, data)

    async def _callback(self, ctx: TenantContext, data: dict[str, Any], body: Any) -> None:
        path = f"/interactions/{data['id']}/{data['token']}/callback"
        await self._rest().request("POST", path, tenant=ctx["tenant_id"], json=body)

    async def _say(self, ctx: TenantContext, data: dict[str, Any], content: str) -> None:
        message = guarded({"content": content, "flags": EPHEMERAL})
        await self._callback(ctx, data, {"type": MESSAGE, "data": message})

    async def _event_name(
        self, ctx: TenantContext, lang: str, *, kept_only: bool = False
    ) -> tuple[str, int | None]:
        if self._d.look is None:
            look = None
        elif kept_only:
            look = self._d.look.cached(ctx["tenant_id"])
        else:
            look = await self._d.look.of(ctx)
        name = look.name if look is not None and look.name else text("answer.this_event", lang)
        return name, None if look is None else look.color

    def _kept_lang(self, ctx: TenantContext, data: dict[str, Any], c: Command | None) -> str:
        if c is not None and c.english:
            return "en"
        return speech.kept(self._d, ctx["tenant_id"], caller_of(data).user_id)

    def _usable(self, ctx: TenantContext, command: Command | None) -> Command | None:
        if command is None or command.flag is None:
            return command
        return command if ctx["flags"].get(command.flag, False) else None

    async def _command(self, ctx: TenantContext, data: dict[str, Any]) -> None:
        name = str((data.get("data") or {}).get("name") or "")
        known = self._commands.get(name)
        command = self._usable(ctx, known)
        lang = self._kept_lang(ctx, data, known)
        if command is None:
            event, _ = await self._event_name(ctx, lang, kept_only=True)
            shown = known.shown if known is not None else f"/{name}"
            await self._say(ctx, data, text("answer.feature_off", lang, command=shown, event=event))
            return
        if command.form is not None:  # a form opens at once: Discord takes none after a deferral
            await self._open(ctx, data, command, command.form, None)
            return
        run = command.run
        if run is None:
            return
        await self._callback(ctx, data, {"type": DEFERRED_MESSAGE, "data": {"flags": EPHEMERAL}})
        sub, options = command_options(data)
        await self._run(ctx, data, command, sub, options, run)

    async def _component(self, ctx: TenantContext, data: dict[str, Any]) -> None:
        custom_id = str((data.get("data") or {}).get("custom_id") or "")
        found = None
        if self._d.components is not None:
            keys, now = self._d.components, self._d.now()
            found = keys.read(custom_id, ctx["tenant_id"], now, max_age=None)
            owner = None if found is None else self._by_key.get(found.command)
            lasting = owner is not None and owner.lasting
            if not lasting and keys.read(custom_id, ctx["tenant_id"], now) is None:
                found = None
        known = None if found is None else self._by_key.get(found.command)
        lang = self._kept_lang(ctx, data, known)
        if found is None or known is None or known.on_component is None:
            await self._say(ctx, data, text("answer.old_component", lang))
            return
        command = self._usable(ctx, known)
        if command is None or command.on_component is None:
            event, _ = await self._event_name(ctx, lang, kept_only=True)
            said = text("answer.feature_off", lang, command=known.shown, event=event)
            await self._say(ctx, data, said)
            return
        handle = command.on_component
        opener = command.forms.get(found.step) if data.get("type") == COMPONENT else None
        if opener is not None:  # a form opens at once: Discord takes no modal after a deferral
            await self._open(ctx, data, command, opener, found)
            return
        if command.lasting or (data.get("type") == MODAL_SUBMIT and "message" not in data):
            # A lasting message is everyone's: the answer is the person's own, never an edit
            # of it. A form opened by a slash command has no message to update either.
            await self._callback(
                ctx, data, {"type": DEFERRED_MESSAGE, "data": {"flags": EPHEMERAL}}
            )
        else:
            await self._callback(ctx, data, {"type": DEFERRED_UPDATE})
        values = form_values(data)
        await self._run(ctx, data, command, None, {}, lambda c: handle(c, found, values))

    async def _open(
        self,
        ctx: TenantContext,
        data: dict[str, Any],
        command: Command,
        opener: FormOpener,
        found: Component | None,
    ) -> None:
        context = await self._context_for(ctx, data, command, None, {}, kept_only=True)
        try:
            opened = await _opened(opener(context, found))
        except Exception:  # still an answer within Discord's 3 seconds, as a handler's would be
            log.exception("the form of /%s could not be opened", command.name)
            opened = Reply(text("answer.failed", context.lang))
        if isinstance(opened, Form):
            await self._callback(ctx, data, replies.form(self._d, ctx, command, opened))
            return
        message = replies.message(self._d, ctx, command, opened, None)
        await self._callback(ctx, data, {"type": MESSAGE, "data": message})

    async def _context_for(
        self,
        ctx: TenantContext,
        data: dict[str, Any],
        command: Command,
        sub: str | None,
        options: dict[str, Any],
        *,
        kept_only: bool = False,
    ) -> Context:
        d, tenant, caller = self._d, ctx["tenant_id"], caller_of(data)
        if command.english or kept_only:
            lang = self._kept_lang(ctx, data, command)
        else:
            lang = await speech.person(d, ctx, caller.user_id)
        event, _ = await self._event_name(ctx, lang, kept_only=kept_only)
        calls = itertools.count(1)

        async def act(module: str, method: str, path: str, json: Any) -> Any:
            if d.acting is None:
                raise Unreachable()
            return await d.acting.call(
                tenant=tenant,
                host=ctx["primary_hostname"],
                discord_user_id=caller.user_id,
                module=module,
                method=method,
                path=path,
                json=json,
                idempotency_key=f"{data['id']}-{next(calls)}",
            )

        async def provider(name: str, method: str, url: str, json: Any) -> Any:
            if d.http is None:
                raise Unreachable()
            return await providers.call(d, d.http, tenant, name, method, url, json)

        def component(step: str, args: str) -> str:
            if d.components is None:
                raise RuntimeError("components need the bot's component key")
            return d.components.make(tenant, command.component_key, step, args, d.now())

        host = ctx["primary_hostname"]

        def page(path: str) -> str | None:
            return None if host is None else d.hosts.event_url(host, path)

        async def finals() -> finals_provider.FinalsProvider | None:
            return await finals_provider.of(d, tenant)

        async def download(attachment: dict[str, Any]) -> bytes:
            if d.http is None:
                raise Unreachable()
            return await attachments.download(d.http, attachment)

        return Context(
            caller=caller,
            tenant=tenant,
            event_name=event,
            interaction_id=str(data["id"]),
            subcommand=sub,
            options=options,
            act=act,
            provider=provider,
            component=component,
            page=page,
            hosts=() if host is None else (host,),
            time_zone=ctx["time_zone"],
            target=target_of(data) if command.menu else None,
            notes=Notes(d.keys, tenant),
            download=download,
            unmark=lambda channel, message: photos.mark(self._rest(), tenant, channel, message),
            now=d.now,
            finals=finals,
            lang=lang,
        )

    async def _run(
        self,
        ctx: TenantContext,
        data: dict[str, Any],
        command: Command,
        sub: str | None,
        options: dict[str, Any],
        handler: Callable[[Context], Awaitable[Reply]],
    ) -> None:
        context = await self._context_for(ctx, data, command, sub, options)
        lang = context.lang
        try:
            reply = await asyncio.wait_for(handler(context), self._deadline)
        except TimeoutError:
            reply = Reply(text("answer.too_slow", lang, event=context.event_name))
        except NeedsSignIn:
            reply = self._sign_in(ctx, command, context)
        except NoRight as exc:
            named = command.right_names.get(exc.right)
            reply = Reply(
                text("answer.no_right", lang, right=pick(named, lang), command=command.shown)
                if named
                else text("answer.no_right_unnamed", lang, command=command.shown)
            )
        except Unreachable:
            reply = Reply(text("answer.unreachable", lang, event=context.event_name))
        except Refused as exc:
            said = command.errors.get(exc.code)
            reply = Reply(pick(said, lang) if said else text("answer.failed", lang))
        except Exception:
            log.exception("command /%s failed", command.name)
            reply = Reply(text("answer.failed", lang))
        await self._edit(ctx, data, command, reply, lang)

    def _sign_in(self, ctx: TenantContext, command: Command, context: Context) -> Reply:
        lang = context.lang
        said = text("answer.sign_in", lang, event=context.event_name, command=command.shown)
        host = ctx["primary_hostname"]
        if host is None:
            return Reply(said)
        url = self._d.hosts.event_url(host, "/admin/sign-in")
        return Reply(
            said, buttons=[Button(text("answer.sign_in_button", lang), url=url, style="link")]
        )

    async def _edit(
        self, ctx: TenantContext, data: dict[str, Any], command: Command, reply: Reply, lang: str
    ) -> None:
        _, color = await self._event_name(ctx, lang)
        path = f"/webhooks/{self._application_id}/{data['token']}/messages/@original"
        tenant = ctx["tenant_id"]
        try:
            message = replies.message(self._d, ctx, command, reply, color)
        except ValueError:  # a component the reply names cannot be made (components.make)
            log.exception("the answer of /%s could not be built", command.name)
            reply = Reply(text("answer.failed", lang))
            message = replies.message(self._d, ctx, command, reply, color)
        try:
            await self._rest().request("PATCH", path, tenant=tenant, json=message)
        except Exception:
            log.warning("answering /%s failed", command.name, exc_info=True)
            return
        if reply.expires_at is not None:
            task = asyncio.create_task(self._expire(ctx, data, command, reply, lang))
            self._expiring.add(task)
            task.add_done_callback(self._expiring.discard)

    async def _expire(
        self, ctx: TenantContext, data: dict[str, Any], command: Command, reply: Reply, lang: str
    ) -> None:
        """The provider's link has run out: the answer says to run the command again."""
        assert reply.expires_at is not None
        left = (reply.expires_at - self._d.now()).total_seconds()
        if left >= EXPIRY_MAX_S:
            return
        await self._sleep(max(left, 0.0))
        said = text("answer.link_expired", lang, command=command.shown)
        path = f"/webhooks/{self._application_id}/{data['token']}/messages/@original"
        body = guarded({"content": said, "embeds": [], "components": [], "flags": EPHEMERAL})
        try:
            await self._rest().request("PATCH", path, tenant=ctx["tenant_id"], json=body)
        except Exception:
            log.warning("expiring /%s's link failed", command.name, exc_info=True)

    def close(self) -> None:
        for task in (*self._expiring, *self._running):
            task.cancel()
