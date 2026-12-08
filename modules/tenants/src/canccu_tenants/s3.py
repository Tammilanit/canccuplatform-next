"""A small S3 client: SigV4 header signing for PUT, HEAD and DELETE, and a presigned GET.

Plan #949 Q5 A: four calls do not justify botocore in the container that holds every event's
secrets. The signer is HMAC-SHA256 over the strings AWS documents, pinned by AWS's published
examples (tests/test_s3.py). A response body is never logged or passed on: only a code
(`S3Error.code`) leaves this file, so a bucket cannot put its text in a page or a log.
"""

from __future__ import annotations

import hashlib
import hmac
import ipaddress
import re
from collections.abc import AsyncIterable
from dataclasses import dataclass, field
from datetime import datetime
from typing import Any
from urllib.parse import quote, urlsplit

import httpx

UNSIGNED = "UNSIGNED-PAYLOAD"
CODES = ("unreachable", "blocked", "denied", "no_bucket", "integrity", "failed")
_ERROR_CODE = re.compile(rb"<Code>([A-Za-z]{1,64})</Code>")


class S3Error(Exception):
    def __init__(self, code: str) -> None:
        assert code in CODES, code
        super().__init__(code)
        self.code = code


@dataclass(frozen=True)
class Target:
    endpoint: str
    region: str
    bucket: str
    prefix: str
    path_style: bool
    access_key_id: str
    secret: str = field(repr=False)


def object_key(target: Target, module: str, path: str) -> str:
    """`<prefix><module>/<path>` mirrors `/files/<tenant>/<module>/`, so a bucket can be copied
    back onto the volume as it is."""
    return f"{target.prefix}{module}/{path}"


def _host_and_path(target: Target, key: str) -> tuple[str, str, str]:
    """Scheme, Host (with a non-default port) and the URL path of an object."""
    url = urlsplit(target.endpoint)
    host = url.netloc
    path = "/" + quote(key, safe="/~")
    if target.path_style:
        path = f"/{target.bucket}{path}"
    else:
        host = f"{target.bucket}.{host}"
    return url.scheme, host, path


def _hmac(key: bytes, text: str) -> bytes:
    return hmac.new(key, text.encode(), hashlib.sha256).digest()


def _scope(target: Target, now: datetime) -> tuple[str, str, str]:
    stamp, day = now.strftime("%Y%m%dT%H%M%SZ"), now.strftime("%Y%m%d")
    return stamp, day, f"{day}/{target.region}/s3/aws4_request"


def _signature(target: Target, day: str, to_sign: str) -> str:
    key = _hmac(f"AWS4{target.secret}".encode(), day)
    for part in (target.region, "s3", "aws4_request"):
        key = _hmac(key, part)
    return hmac.new(key, to_sign.encode(), hashlib.sha256).hexdigest()


def _string_to_sign(stamp: str, scope: str, canonical: str) -> str:
    digest = hashlib.sha256(canonical.encode()).hexdigest()
    return f"AWS4-HMAC-SHA256\n{stamp}\n{scope}\n{digest}"


def sign_headers(
    target: Target,
    method: str,
    key: str,
    headers: dict[str, str],
    now: datetime,
    *,
    payload_hash: str = UNSIGNED,
) -> dict[str, str]:
    """The request's headers with `host`, `x-amz-date`, `x-amz-content-sha256` and
    `authorization`. Every header given is signed. UNSIGNED-PAYLOAD lets a large file stream
    without being hashed first; S3 and MinIO accept it, and the mover checks the ETag instead."""
    _, host, path = _host_and_path(target, key)
    stamp, day, scope = _scope(target, now)
    signed = {k.lower(): v.strip() for k, v in headers.items()}
    signed |= {"host": host, "x-amz-content-sha256": payload_hash, "x-amz-date": stamp}
    names = sorted(signed)
    canonical = "\n".join(
        [
            method,
            path,
            "",
            "".join(f"{n}:{signed[n]}\n" for n in names),
            ";".join(names),
            payload_hash,
        ]
    )
    signature = _signature(target, day, _string_to_sign(stamp, scope, canonical))
    signed["authorization"] = (
        f"AWS4-HMAC-SHA256 Credential={target.access_key_id}/{scope},"
        f"SignedHeaders={';'.join(names)},Signature={signature}"
    )
    return signed


def presign_get(target: Target, key: str, now: datetime, expires: int = 300) -> str:
    """A GET URL that works for `expires` seconds. It holds no secret, but it opens the object:
    callers keep it in memory only and never log it or hand it to a client."""
    scheme, host, path = _host_and_path(target, key)
    stamp, day, scope = _scope(target, now)
    query = {
        "X-Amz-Algorithm": "AWS4-HMAC-SHA256",
        "X-Amz-Credential": f"{target.access_key_id}/{scope}",
        "X-Amz-Date": stamp,
        "X-Amz-Expires": str(expires),
        "X-Amz-SignedHeaders": "host",
    }
    canonical_query = "&".join(
        f"{quote(k, safe='~')}={quote(v, safe='~')}" for k, v in sorted(query.items())
    )
    canonical = f"GET\n{path}\n{canonical_query}\nhost:{host}\n\nhost\n{UNSIGNED}"
    signature = _signature(target, day, _string_to_sign(stamp, scope, canonical))
    return f"{scheme}://{host}{path}?{canonical_query}&X-Amz-Signature={signature}"


def _request_url(target: Target, key: str, address: str | None) -> tuple[str, dict[str, Any]]:
    """The URL to send to and the httpx extensions. With `address` (the guard's checked one),
    the connection goes to that IP while `Host` and TLS SNI keep the bucket's name, so the
    certificate is still checked against the name and no second DNS lookup happens."""
    scheme, host, path = _host_and_path(target, key)
    if address is None:
        return f"{scheme}://{host}{path}", {}
    port = urlsplit(f"{scheme}://{host}").port
    ip = f"[{address}]" if ipaddress.ip_address(address).version == 6 else address
    netloc = f"{ip}:{port}" if port else ip
    return f"{scheme}://{netloc}{path}", {"sni_hostname": host.rsplit(":", 1)[0]}


def _error(response: httpx.Response, body: bytes = b"") -> S3Error:
    if response.status_code == 403:
        return S3Error("denied")
    found = _ERROR_CODE.search(body)
    if found and found.group(1) == b"NoSuchBucket":
        return S3Error("no_bucket")
    return S3Error("failed")


async def _send(
    client: httpx.AsyncClient,
    target: Target,
    method: str,
    key: str,
    now: datetime,
    *,
    address: str | None,
    headers: dict[str, str] | None = None,
    content: AsyncIterable[bytes] | None = None,
    wait: float = 30,
) -> httpx.Response:
    url, extensions = _request_url(target, key, address)
    request = client.build_request(
        method,
        url,
        headers=sign_headers(target, method, key, headers or {}, now),
        content=content,
        extensions=extensions,
        timeout=wait,
    )
    try:
        # follow_redirects=False: a bucket's redirect could point anywhere, the guard's
        # checked address included.
        response = await client.send(request, follow_redirects=False)
        body = await response.aread()
    except httpx.TransportError as e:
        raise S3Error("unreachable") from e
    if response.status_code >= 300 and not (method == "HEAD" and response.status_code == 404):
        raise _error(response, body[:4096])
    return response


async def put(
    client: httpx.AsyncClient,
    target: Target,
    key: str,
    stream: AsyncIterable[bytes],
    size: int,
    now: datetime,
    *,
    address: str | None = None,
    wait: float = 600,
) -> str:
    """Uploads `size` bytes; answers the ETag without its quotes (the MD5 of a single PUT)."""
    response = await _send(
        client,
        target,
        "PUT",
        key,
        now,
        address=address,
        headers={"content-length": str(size)},
        content=stream,
        wait=wait,
    )
    etag: str = response.headers.get("etag", "")
    return etag.strip('"')


async def head(
    client: httpx.AsyncClient,
    target: Target,
    key: str,
    now: datetime,
    *,
    address: str | None = None,
    wait: float = 30,
) -> int | None:
    """The object's size, or None when it is not there."""
    response = await _send(client, target, "HEAD", key, now, address=address, wait=wait)
    if response.status_code == 404:
        return None
    try:
        return int(response.headers["content-length"])
    except (KeyError, ValueError) as e:
        raise S3Error("failed") from e


async def delete(
    client: httpx.AsyncClient,
    target: Target,
    key: str,
    now: datetime,
    *,
    address: str | None = None,
    wait: float = 30,
) -> None:
    """Deleting an object that is not there succeeds, as S3 answers."""
    await _send(client, target, "DELETE", key, now, address=address, wait=wait)
