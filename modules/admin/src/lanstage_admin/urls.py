"""The two URLs sign-in takes from outside: LANSTAGE_PUBLIC_URL and the path to come back to."""

from __future__ import annotations

from urllib.parse import urlsplit

DEFAULT_PORTS = {"http": 80, "https": 443}


def normalize_public_url(raw: str) -> str:
    """LANSTAGE_PUBLIC_URL as a browser spells its origin: lower-case scheme and host, no
    default port, no trailing slash. Raises ValueError for anything else than a plain URL.

    The origin check compares strings, so `HTTPS://Host:443` must not refuse every page POST.
    """
    parts = urlsplit(raw.strip())
    scheme = parts.scheme.lower()
    if scheme not in DEFAULT_PORTS:
        raise ValueError("it must start with http:// or https://")
    if not parts.hostname:
        raise ValueError("it has no host")
    if parts.username is not None or parts.query or parts.fragment:
        raise ValueError("it must not hold a user, a query or a fragment")
    try:
        port = parts.port
    except ValueError as exc:
        raise ValueError("its port is not a number from 0 to 65535") from exc
    host = parts.hostname  # urlsplit lower-cases it and drops IPv6 brackets
    netloc = f"[{host}]" if ":" in host else host
    if port is not None and port != DEFAULT_PORTS[scheme]:
        netloc += f":{port}"
    return f"{scheme}://{netloc}{parts.path.rstrip('/')}"


RETURN_PATH_MAX = 1024


def safe_return_path(raw: str | None) -> str | None:
    """`raw` if it is a path on this site, else None: never an open redirect.

    Only printable ASCII, so a tab or newline that browsers drop cannot turn `/<tab>/host` into
    `//host`; no backslash, which browsers read as `/`; and no scheme or host after parsing.
    """
    if not raw or len(raw) > RETURN_PATH_MAX or not raw.startswith("/"):
        return None
    if raw.startswith("//") or "\\" in raw or any(not "!" <= c <= "~" for c in raw):
        return None
    parts = urlsplit(raw)
    return raw if not parts.scheme and not parts.netloc else None
