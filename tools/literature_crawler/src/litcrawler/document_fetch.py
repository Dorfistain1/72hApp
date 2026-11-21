"""Phase 5: download the best accessible document for a work (plan section 15).

Only ever fetches a URL the metadata itself already identified as a PDF/OA
location (an explicit `pdf_url` from OpenAlex/Semantic Scholar/arXiv, or a
`urls` row of type 'pdf'). This deliberately never attempts to scrape a
generic landing/publisher page looking for a download link -- that would
risk walking into paywalled content, which the plan explicitly forbids
("do not attempt to bypass ... paywalls"). If no such URL is known, the
work is simply left without a document; it can still be scored later from
title+abstract alone.
"""
from __future__ import annotations

import asyncio
import hashlib
import ipaddress
import mimetypes
import socket
import sqlite3
from pathlib import Path
from typing import Optional
from urllib.parse import urljoin, urlsplit

import httpx

from . import db
from .config import Settings

_ALLOWED_CONTENT_TYPES = {
    "application/pdf": ".pdf",
    "text/html": ".html",
    "application/xhtml+xml": ".html",
}


def _pick_document_url(work: sqlite3.Row, conn: sqlite3.Connection) -> Optional[str]:
    if work["pdf_url"]:
        return work["pdf_url"]
    row = conn.execute(
        "SELECT canonical_url, url FROM urls WHERE work_id=? AND url_type='pdf' "
        "ORDER BY first_seen_at LIMIT 1",
        (work["id"],),
    ).fetchone()
    if row:
        return row["canonical_url"] or row["url"]
    return None


def _extension_for(content_type: Optional[str], url: str) -> Optional[str]:
    if content_type:
        # Server sent an explicit content-type: trust it, don't let a
        # misleading URL (e.g. a redirect landing on an .pdf-looking path
        # that actually serves HTML) override a disallowed value.
        base = content_type.split(";")[0].strip().lower()
        return _ALLOWED_CONTENT_TYPES.get(base)
    guessed, _ = mimetypes.guess_type(url)
    return _ALLOWED_CONTENT_TYPES.get(guessed)


class DocumentFetchError(Exception):
    """Retryable: network/timeout/size-limit/unsupported-content-type."""


_MAX_REDIRECTS = 5


async def _resolve(host: str) -> list[str]:
    """All addresses for `host`; getaddrinfo blocks, so it runs in a thread."""
    infos = await asyncio.to_thread(socket.getaddrinfo, host, None)
    return [info[4][0] for info in infos]


async def _check_url_is_public(url: str) -> None:
    """SSRF guard (plan section 11): http/https only, and every address the host
    resolves to must be public. Residual risk: DNS rebinding between this check
    and the request, accepted for a single-user local tool."""
    parts = urlsplit(url)
    if parts.scheme not in ("http", "https"):
        raise DocumentFetchError(f"refusing non-http(s) URL scheme {parts.scheme!r}: {url}")
    host = parts.hostname
    if not host:
        raise DocumentFetchError(f"URL has no host: {url}")
    try:
        addresses = await _resolve(host)
    except OSError as exc:
        raise DocumentFetchError(f"cannot resolve {host}: {exc}") from exc
    if not addresses:
        raise DocumentFetchError(f"cannot resolve {host}")
    for addr in addresses:
        ip = ipaddress.ip_address(addr.split("%")[0])
        if (
            ip.is_loopback or ip.is_private or ip.is_link_local or ip.is_multicast
            or ip.is_reserved or ip.is_unspecified
        ):
            raise DocumentFetchError(f"refusing {host}: resolves to non-public address {addr}")


async def fetch_document(
    conn: sqlite3.Connection,
    settings: Settings,
    http_client: httpx.AsyncClient,
    work_id: str,
) -> Optional[str]:
    """Download the document for `work_id` if an accessible URL is known.

    Returns the document row id on success, None if there's simply no known
    accessible URL (not an error -- nothing to retry), or raises
    DocumentFetchError for anything retryable.
    """
    work = conn.execute("SELECT * FROM works WHERE id=?", (work_id,)).fetchone()
    if work is None:
        return None

    url = _pick_document_url(work, conn)
    doc_id = db.ensure_document(conn, work_id)
    status = db.get_document_by_work(conn, work_id)["text_extraction_status"] or ""
    if status == "done" or status.startswith("extract_failed"):
        return doc_id  # already extracted (raw file deleted on purpose) or failed: never refetch
    if url is None:
        db.mark_document_fetch_failed(conn, doc_id, "no accessible pdf/oa url on record")
        return doc_id

    max_bytes = int(settings.documents.max_file_size_mb * 1024 * 1024)
    docs_dir = settings.resolve("data/documents")
    docs_dir.mkdir(parents=True, exist_ok=True)

    try:
        current = url
        for _hop in range(_MAX_REDIRECTS + 1):
            await _check_url_is_public(current)
            async with http_client.stream(
                "GET", current, timeout=settings.documents.timeout_seconds, follow_redirects=False
            ) as resp:
                if resp.is_redirect:
                    location = resp.headers.get("location")
                    if not location:
                        raise DocumentFetchError(f"redirect without Location from {current}")
                    current = urljoin(current, location)
                    continue
                if resp.status_code >= 400:
                    raise DocumentFetchError(f"HTTP {resp.status_code} fetching {url}")
                content_type = resp.headers.get("content-type")
                ext = _extension_for(content_type, url)
                if ext is None:
                    raise DocumentFetchError(f"unsupported content-type {content_type!r} for {url}")

                content_length = resp.headers.get("content-length")
                if content_length and int(content_length) > max_bytes:
                    raise DocumentFetchError(
                        f"document too large ({content_length} bytes > {max_bytes} limit)"
                    )

                hasher = hashlib.sha256()
                chunks: list[bytes] = []
                total = 0
                async for chunk in resp.aiter_bytes():
                    total += len(chunk)
                    if total > max_bytes:
                        raise DocumentFetchError(f"document exceeded {max_bytes}-byte size limit mid-stream")
                    hasher.update(chunk)
                    chunks.append(chunk)
                break
        else:
            raise DocumentFetchError(f"more than {_MAX_REDIRECTS} redirects fetching {url}")
    except httpx.TransportError as exc:
        raise DocumentFetchError(f"network error fetching {url}: {exc}") from exc

    if total == 0:
        # Some publisher DOI-resolver redirects (e.g. IEEE Xplore) return a
        # 200 with an empty body to non-browser clients instead of a clean
        # error status -- treat as a failed fetch rather than "successfully"
        # saving a 0-byte file. Not a bypass attempt: we just stop here.
        raise DocumentFetchError(f"empty response body from {url} (likely bot-blocked or JS-rendered)")

    file_path = docs_dir / f"{work_id}{ext}"
    file_path.write_bytes(b"".join(chunks))

    db.mark_document_fetched(
        conn, doc_id,
        file_path=str(file_path.relative_to(settings.config_dir)) if _is_relative(file_path, settings.config_dir) else str(file_path),
        sha256=hasher.hexdigest(),
        mime_type=content_type.split(";")[0].strip() if content_type else ext.lstrip("."),
    )
    return doc_id


def _is_relative(path: Path, base: Path) -> bool:
    try:
        path.relative_to(base)
        return True
    except ValueError:
        return False
