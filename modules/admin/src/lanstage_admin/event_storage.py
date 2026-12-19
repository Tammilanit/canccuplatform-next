"""The Event page's Storage section (#949 Task 8, Q1 B; the mockup
docs/plans/issue-949-storage.svg): where the event's files go, the platform or its own S3 bucket,
tested before it saves.

The secret key is write-only: its field is always empty, a refusal never draws it again and no
answer carries it, so it goes from the person's browser to tenants and nowhere else. The real
check of the right is tenants' (`tenants.event.write`), as for the Basics section.
"""

from __future__ import annotations

from collections.abc import Awaitable, Callable, Mapping
from typing import Any
from urllib.parse import urlsplit

from lanstage_kit import KitError
from lanstage_kit.rights import Session
from lanstage_kit.ui import esc, local_time, notice, status_chip
from starlette.requests import Request
from starlette.responses import JSONResponse, RedirectResponse, Response
from starlette.routing import Route

from .auth_routes import Need
from .event_owners import Refusal, TenantsApi
from .event_widgets import DEFAULT_CHIP, EventData, Retry, card, text_input, words
from .event_widgets import status as _status
from .event_widgets import typed as _typed
from .help_page import help_route
from .pages import BASE

TARGET = "/api/tenants/current/storage/target"
ACTION = f"{BASE}/event/storage"
HELP = f"{ACTION}/help"
NOT_SAVED = "Not saved"
READ_ONLY = "Only the event's admins can change this."
PASSED, FAILED = "Test passed", "Test failed"
PASSED_TEXT = "Wrote, read back and deleted a test file."
KINDS = (
    ("platform", "The platform", "Files stay on the platform's disk, within the event's space."),
    (
        "s3",
        "The event's own S3 bucket",
        "Uploads move to a bucket the event keeps with an S3-compatible provider.",
    ),
)
# One sentence per code and step, never the bucket's own text (contracts/tenants.md).
CODES = {
    "unreachable": "Couldn't reach {host}",
    "blocked": "{host} is not an address the platform may use (it must be public and https)",
    "denied": "The bucket refused the access key",
    "no_bucket": "{host} has no bucket named {bucket}",
    "integrity": "The file read back was not the file written",
    "failed": "The bucket answered with an error",
}
STEPS = {
    "put": " while writing a test file",
    "head": " while reading it back",
    "delete": " while deleting it",
}
REFUSALS = {
    "secret_required": "Type the secret key again: the endpoint, bucket, prefix or access key "
    "changed, and the saved key goes only where it was tested.",
    "rate_limited": "Too many tests: at most 10 tests in 10 minutes. Wait a few minutes and try "
    "again.",
    "version_conflict": "Someone changed this meanwhile. What you typed is kept here (the secret "
    "key too must be typed again): save again to use it.",
}
SCRIPT = f'<script src="{BASE}/static/storage.js" defer></script>'
Show = Callable[[Request, Session, Retry | None, int], Awaitable[Response]]


def size(n: int) -> str:
    for unit, step in (("GB", 1024**3), ("MB", 1024**2), ("KB", 1024)):
        if n >= step:
            value = n / step
            return (
                f"{value:.0f} {unit}"
                if value >= 10 or value == int(value)
                else f"{value:.1f} {unit}"
            )
    return f"{n} bytes"


def test_words(test: Mapping[str, Any], setting: Mapping[str, Any]) -> str:
    host = urlsplit(str(setting.get("endpoint", ""))).hostname or "the endpoint"
    code = str(test.get("code", "failed"))
    text = CODES.get(code, CODES["failed"]).format(host=host, bucket=setting.get("bucket", ""))
    return f"{text}{STEPS.get(str(test.get('step')), '')} ({code})."


def _when(iso: Any, zone: str) -> str:
    return local_time(str(iso), zone).strftime("%a %H:%M")


def _zone(data: EventData) -> str:
    return str((data.tenant or {}).get("time_zone") or "UTC")


def _usage(data: EventData) -> str:
    """The platform space, and while files wait or the bucket fails, how many and since when."""
    storage = data.storage
    if not storage:
        return "<p>Platform space didn't answer.</p>"
    used, quota = int(storage["used_bytes"]), int(storage["quota_bytes"])
    space = (
        f"<p>Platform space: {esc(size(used))} of {esc(size(quota))} used.</p>"
        f'<progress class="lanstage-meter" max="{quota}" value="{min(used, quota)}" '
        'aria-label="Platform space used"></progress>'
    )
    remote = storage.get("remote")
    if not remote:
        return space
    items, waiting = int(remote["pending_items"]), size(int(remote["pending_bytes"]))
    files = "1 file" if items == 1 else f"{items} files"
    if not remote.get("failing_since"):
        return f"<p>{esc(files)} waiting.</p>{space}"
    since, code = _when(remote["failing_since"], _zone(data)), remote.get("last_error") or "failed"
    what = "hasn't answered" if code == "unreachable" else "has refused files"
    text = (
        f"Your bucket {what} since {since} ({code}). {files} ({waiting}) wait on the platform "
        "and are tried again, at least every hour. Nothing is lost. If the platform space fills "
        "up, new uploads stop until the files can move."
    )
    return notice("warn", "Files are waiting", text) + space


def _chip(data: EventData, target: Mapping[str, Any]) -> str:
    zone, remote = _zone(data), (data.storage or {}).get("remote") or {}
    if remote.get("failing_since"):
        since = _when(remote["failing_since"], zone)
        return status_chip(
            "degraded", f"Can't reach · since {since}", "New files wait on the platform."
        )
    tested = f" · tested {_when(target['tested_at'], zone)}" if target.get("tested_at") else ""
    return status_chip("ok", f"Connected{tested}", "New files move to the event's bucket.")


def _read_only(data: EventData, head: str) -> str:
    # Back on the platform, `remote` stays (with no bucket) while files are still open (#1258).
    bucket = ((data.storage or {}).get("remote") or {}).get("bucket")
    rows: list[tuple[str, Any]] = [("Where files go", KINDS[1 if bucket else 0][1])]
    if bucket:
        rows.append(("Bucket", bucket))
    body = head + words(rows) + _usage(data) + f"<p>{esc(READ_ONLY)}</p>"
    return card("storage", "Storage", body)


def _radios(kind: str) -> str:
    rows = []
    for value, label, hint in KINDS:
        extra = DEFAULT_CHIP if value == "platform" else ""
        link = (
            f'<p class="lanstage-field__hint"><a href="{HELP}">How do I get a bucket?</a></p>'
            if value == "s3"
            else ""
        )
        rows.append(
            f'<div class="lanstage-field lanstage-field--check"><input class="lanstage-check" '
            f'type=radio name=storage_kind value="{value}"{" checked" if value == kind else ""} '
            f'id="ev-storage-{value}" data-lanstage-storage-kind><label '
            'class="lanstage-field__label" '
            f'for="ev-storage-{value}">{esc(label)}</label> {extra}'
            f'<p class="lanstage-field__hint">{esc(hint)}</p>{link}</div>'
        )
    return (
        '<fieldset class="lanstage-form lanstage-fieldset"><legend class="lanstage-field__label">'
        f"Where files go</legend>{''.join(rows)}</fieldset>"
    )


def _bucket_fields(target: Mapping[str, Any], typed: Mapping[str, str], zone: str) -> str:
    def value(key: str) -> str:
        return str(typed.get(key, target.get(key) or ""))

    path_style = "path_style" in typed if typed else bool(target.get("path_style", True))
    if target.get("secret_set"):
        tested = _when(target["tested_at"], zone) if target.get("tested_at") else "never"
        secret_hint = f"Set · last tested {tested}. Leave empty to keep it."
    else:
        secret_hint = (
            "Your provider shows it once. The platform keeps it sealed and never shows it."
        )
    return (
        '<div class="lanstage-form" data-lanstage-bucket>'
        + text_input(
            "endpoint",
            "Endpoint",
            value("endpoint"),
            maxlength=300,
            extra=' placeholder="https://…"',
        )
        + text_input(
            "region",
            "Region",
            value("region"),
            maxlength=32,
            hint="As your provider names it, for example eu-central-1; Cloudflare R2 uses auto.",
        )
        + text_input("bucket", "Bucket", value("bucket"), maxlength=63)
        + text_input(
            "prefix",
            "Folder in the bucket",
            value("prefix"),
            maxlength=200,
            hint="Optional, for example events/demo.",
        )
        + '<div class="lanstage-field lanstage-field--check"><input class="lanstage-switch" '
        f'type=checkbox role=switch id="ev-path_style" name="path_style" value="1"'
        f'{" checked" if path_style else ""}> <label class="lanstage-field__label" '
        'for="ev-path_style">Path-style addresses</label><p class="lanstage-field__hint">For MinIO '
        "and most S3-compatible services.</p></div>"
        + text_input("access_key_id", "Access key ID", value("access_key_id"), maxlength=128)
        # Never a value: the stored secret is not readable, and a typed one is never drawn again.
        + text_input(
            "secret",
            "Secret key",
            "",
            maxlength=256,
            hint=secret_hint,
            extra=" type=password autocomplete=new-password",
        ).replace(' value=""', "")
        + "</div>"
    )


def storage_section(session: Session, data: EventData, retry: Retry | None) -> str:
    mine = retry if retry is not None and retry.section == "storage" else None
    # A test's answer sits under the buttons, where the person pressed Test connection.
    answer = _status(data, "storage", mine) if mine and mine.title in (PASSED, FAILED) else ""
    head = "" if answer else _status(data, "storage", retry)
    target = data.storage_target
    read_only = mine is not None and mine.read_only
    if read_only or data.storage_target_status == 403 or not session.has("tenants.event.write"):
        return _read_only(data, head)
    if target is None:
        body = head + notice("warn", "The storage setting didn't answer.") + _usage(data)
        return card("storage", "Storage", body)
    typed = _typed("storage", retry)
    kind = typed.get("storage_kind", str(target.get("kind", "platform")))
    chip = f"<p>{_chip(data, target)}</p>" if target.get("kind") == "s3" else ""
    form = (
        f'<form method=post action="{ACTION}" class="lanstage-form" data-lanstage-storage>'
        + _radios(kind)
        + _bucket_fields(target, typed, _zone(data))
        + f'<input type=hidden name="version" value="{esc(target.get("version", 0))}">'
        '<div class="lanstage-cluster"><button class="lanstage-button lanstage-button--secondary" '
        f'type=submit formaction="{ACTION}/test" data-lanstage-storage-test>Test connection'
        "</button>"
        '<button class="lanstage-button lanstage-button--primary" type=submit '
        "data-lanstage-storage-save>"
        f"Save</button></div><div aria-live=polite data-lanstage-storage-answer>{answer}</div>"
        "</form>"
    )
    return card("storage", "Storage", head + chip + _usage(data) + form + SCRIPT)


def setting(typed: Mapping[str, str]) -> dict[str, Any]:
    """A `StorageSetting` from the form; an empty secret is left out, so tenants keeps the one
    it has (for the same endpoint, bucket, prefix and key only)."""
    if typed.get("storage_kind") != "s3":
        return {"kind": "platform"}
    prefix = typed.get("prefix", "").strip().strip("/")
    out: dict[str, Any] = {
        "kind": "s3",
        "endpoint": typed.get("endpoint", "").strip(),
        "region": typed.get("region", "").strip(),
        "bucket": typed.get("bucket", "").strip(),
        "prefix": f"{prefix}/" if prefix else "",
        "path_style": "path_style" in typed,
        "access_key_id": typed.get("access_key_id", "").strip(),
    }
    if typed.get("secret"):
        out["secret"] = typed["secret"]
    return out


def _refusal_words(exc: KitError, sent: Mapping[str, Any]) -> str | None:
    """Why tenants said no, in the section's words; None for what the page shows as an error."""
    if exc.code == "storage_test_failed" and isinstance(exc, Refusal):
        return f"{FAILED}: {test_words(exc.error.get('test') or {}, sent)}"
    if exc.code in REFUSALS:
        return REFUSALS[exc.code]
    if exc.status in (400, 422):
        return exc.message or "The owner refused it."
    return None


def storage_routes(need: Need, tenants: Callable[[], TenantsApi], show: Show) -> list[Route]:
    def form_text(form: Any) -> dict[str, str]:
        return {k: v for k, v in form.items() if isinstance(v, str)}

    def kept(typed: Mapping[str, str]) -> dict[str, str]:
        return {k: v for k, v in typed.items() if k != "secret"}

    async def refused(
        request: Request, session: Session, exc: KitError, typed: Mapping[str, str], title: str
    ) -> tuple[Retry, int]:
        if exc.code == "missing_right":
            retry = Retry("storage", {}, title, READ_ONLY)
            retry.read_only = True
            return retry, exc.status
        text = _refusal_words(exc, setting(typed))
        if text is None:
            raise exc
        return Retry("storage", kept(typed), title, text), exc.status

    async def test(request: Request) -> Response:
        session = await need(request, "admin.settings.read")
        typed = form_text(await request.form())
        sent = setting(typed)
        status = 200
        if sent["kind"] != "s3":
            retry = Retry(
                "storage", kept(typed), FAILED, "Choose the event's own S3 bucket to test it."
            )
        else:
            try:
                result = await tenants().call(request, "POST", sent, path=f"{TARGET}/test")
            except KitError as exc:
                retry, status = await refused(request, session, exc, typed, FAILED)
            else:
                ok = bool(result.get("ok"))
                text = PASSED_TEXT if ok else test_words(result, sent)
                retry = Retry(
                    "storage", kept(typed), PASSED if ok else FAILED, text, "ok" if ok else "warn"
                )
        if "application/json" in request.headers.get("accept", ""):
            html = notice(retry.kind, retry.title, retry.text)
            return JSONResponse({"ok": retry.title == PASSED, "html": html})
        return await show(request, session, retry, status)

    async def save(request: Request) -> Response:
        session = await need(request, "admin.settings.read")
        typed = form_text(await request.form())
        try:
            version = int(typed.get("version", ""))
        except ValueError as exc:
            raise KitError("version missing", status=400, code="invalid_request") from exc
        try:
            await tenants().call(request, "PUT", setting(typed) | {"version": version}, path=TARGET)
        except KitError as exc:
            retry, status = await refused(request, session, exc, typed, NOT_SAVED)
            return await show(request, session, retry, status)
        return RedirectResponse(f"{BASE}/event?saved=storage#storage", status_code=303)

    return [
        Route("/event/storage", save, methods=["POST"]),
        Route("/event/storage/test", test, methods=["POST"]),
        help_route(need),
    ]
