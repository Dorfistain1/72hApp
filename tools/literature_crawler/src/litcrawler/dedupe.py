"""Canonicalization + deduplication.

Resolution order (per spec section 8):
1. DOI exact match after normalization
2. provider IDs already mapped to a work
3. arXiv ID exact match
4. normalized title + year + first author fingerprint
5. (fuzzy title similarity is deliberately NOT auto-merged; ambiguous
   candidates are left as separate works for later manual reconciliation)
"""
from __future__ import annotations

import re
import sqlite3
import unicodedata
from typing import Optional
from urllib.parse import urlsplit, urlunsplit, parse_qsl, urlencode

from .db import new_id
from .models import CandidateWork, utcnow_iso

_DOI_PREFIXES = re.compile(r"^(https?://)?(dx\.)?doi\.org/|^doi:\s*", re.IGNORECASE)
_TRACKING_PARAMS = {
    "utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content",
    "gclid", "fbclid", "ref", "referrer",
}


def normalize_doi(doi: Optional[str]) -> Optional[str]:
    if not doi:
        return None
    d = _DOI_PREFIXES.sub("", doi.strip())
    d = d.strip().strip(".").lower()
    return d or None


def normalize_title(title: Optional[str]) -> str:
    if not title:
        return ""
    t = unicodedata.normalize("NFKD", title)
    t = "".join(c for c in t if not unicodedata.combining(c))
    t = t.lower()
    t = re.sub(r"[^a-z0-9\s]", " ", t)
    t = re.sub(r"\s+", " ", t).strip()
    return t


def title_fingerprint(title: Optional[str], year: Optional[int], first_author: Optional[str]) -> str:
    norm_title = normalize_title(title)
    norm_author = normalize_title(first_author) if first_author else ""
    year_part = str(year) if year else ""
    return f"{norm_title}|{year_part}|{norm_author}"


def canonicalize_url(url: str) -> str:
    try:
        parts = urlsplit(url)
        query = [(k, v) for k, v in parse_qsl(parts.query, keep_blank_values=True) if k.lower() not in _TRACKING_PARAMS]
        return urlunsplit((parts.scheme.lower(), parts.netloc.lower(), parts.path.rstrip("/") or "/", urlencode(query), ""))
    except ValueError:
        return url


def _find_by_identifier(conn: sqlite3.Connection, scheme: str, value: str) -> Optional[str]:
    row = conn.execute(
        "SELECT work_id FROM identifiers WHERE scheme=? AND value=?", (scheme, value)
    ).fetchone()
    return row["work_id"] if row else None


def resolve_existing_work_id(conn: sqlite3.Connection, candidate: CandidateWork) -> Optional[str]:
    norm_doi = normalize_doi(candidate.doi)
    if norm_doi:
        wid = _find_by_identifier(conn, "doi", norm_doi)
        if wid:
            return wid

    for ident in candidate.identifiers:
        wid = _find_by_identifier(conn, ident.scheme, ident.value)
        if wid:
            return wid

    arxiv_id = candidate.identifier("arxiv")
    if arxiv_id:
        wid = _find_by_identifier(conn, "arxiv", arxiv_id)
        if wid:
            return wid

    # Web hits (DuckDuckGo) carry a canonical URL and no year/author: the title alone
    # ("Úvod") would merge distinct pages, so the URL is their only identity.
    if candidate.identifier("url"):
        return None

    first_author = candidate.authors[0] if candidate.authors else None
    fp = title_fingerprint(candidate.title, candidate.year, first_author)
    if fp.strip("|"):
        wid = _find_by_identifier(conn, "fingerprint", fp)
        if wid:
            return wid
    return None


def _insert_identifier(conn: sqlite3.Connection, work_id: str, scheme: str, value: str) -> None:
    if not value:
        return
    existing = conn.execute(
        "SELECT work_id FROM identifiers WHERE scheme=? AND value=?", (scheme, value)
    ).fetchone()
    if existing:
        return
    conn.execute(
        "INSERT INTO identifiers (id, work_id, scheme, value, created_at) VALUES (?,?,?,?,?)",
        (new_id(), work_id, scheme, value, utcnow_iso()),
    )


def _insert_url(conn: sqlite3.Connection, work_id: str, url: str, url_type: str, provider: str) -> None:
    canon = canonicalize_url(url)
    now = utcnow_iso()
    conn.execute(
        "INSERT INTO urls (id, work_id, url, canonical_url, url_type, provider, first_seen_at) "
        "VALUES (?,?,?,?,?,?,?) "
        "ON CONFLICT(work_id, canonical_url, url_type) DO NOTHING",
        (new_id(), work_id, url, canon, url_type, provider, now),
    )


def _upsert_authors(conn: sqlite3.Connection, work_id: str, author_names: list[str]) -> None:
    for order, name in enumerate(author_names):
        norm = normalize_title(name)
        if not norm:
            continue
        row = conn.execute(
            "SELECT id FROM authors WHERE normalized_name=?", (norm,)
        ).fetchone()
        if row:
            author_id = row["id"]
        else:
            author_id = new_id()
            conn.execute(
                "INSERT INTO authors (id, full_name, normalized_name, created_at) VALUES (?,?,?,?)",
                (author_id, name, norm, utcnow_iso()),
            )
        conn.execute(
            "INSERT OR IGNORE INTO work_authors (work_id, author_id, author_order) VALUES (?,?,?)",
            (work_id, author_id, order),
        )


def upsert_work(conn: sqlite3.Connection, candidate: CandidateWork) -> tuple[str, bool]:
    """Merge a normalized candidate into the works table.

    Returns (work_id, created) where created=True if a new work row was inserted.
    """
    existing_id = resolve_existing_work_id(conn, candidate)
    now = utcnow_iso()
    norm_doi = normalize_doi(candidate.doi)
    arxiv_id = candidate.identifier("arxiv")
    first_author = candidate.authors[0] if candidate.authors else None
    fp = title_fingerprint(candidate.title, candidate.year, first_author)

    if existing_id is None:
        work_id = new_id()
        canonical_key = norm_doi or arxiv_id or candidate.identifier("url") or fp or work_id
        conn.execute(
            """
            INSERT INTO works (
                id, canonical_key, source_type, canonical_title, original_title, abstract,
                year, published_date, language, venue, doi, arxiv_id,
                openalex_id, semantic_scholar_id, dblp_id, landing_url, pdf_url,
                is_open_access, citation_count, reference_count, status,
                first_discovered_at, created_at, updated_at
            ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
            """,
            (
                work_id, canonical_key, candidate.source_type,
                candidate.title or None, candidate.title, candidate.abstract,
                candidate.year, candidate.published_date, candidate.language, candidate.venue,
                norm_doi, arxiv_id,
                candidate.identifier("openalex"), candidate.identifier("semantic_scholar"),
                candidate.identifier("dblp"),
                next((u.url for u in candidate.urls if u.url_type == "landing"), None),
                next((u.url for u in candidate.urls if u.url_type == "pdf"), None),
                1 if candidate.is_open_access else (0 if candidate.is_open_access is False else None),
                candidate.citation_count, candidate.reference_count, "new",
                now, now, now,
            ),
        )
        created = True
    else:
        work_id = existing_id
        created = False
        row = conn.execute("SELECT * FROM works WHERE id=?", (work_id,)).fetchone()
        updates: dict[str, object] = {}
        if not row["abstract"] and candidate.abstract:
            updates["abstract"] = candidate.abstract
        if not row["year"] and candidate.year:
            updates["year"] = candidate.year
        if not row["venue"] and candidate.venue:
            updates["venue"] = candidate.venue
        if not row["doi"] and norm_doi:
            updates["doi"] = norm_doi
        if not row["arxiv_id"] and arxiv_id:
            updates["arxiv_id"] = arxiv_id
        for scheme, col in (
            ("openalex", "openalex_id"),
            ("semantic_scholar", "semantic_scholar_id"),
            ("dblp", "dblp_id"),
        ):
            val = candidate.identifier(scheme)
            if val and not row[col]:
                updates[col] = val
        if candidate.citation_count is not None and (
            row["citation_count"] is None or candidate.citation_count > row["citation_count"]
        ):
            updates["citation_count"] = candidate.citation_count
        if candidate.reference_count is not None and row["reference_count"] is None:
            updates["reference_count"] = candidate.reference_count
        if updates:
            updates["updated_at"] = now
            set_clause = ", ".join(f"{k}=?" for k in updates)
            conn.execute(f"UPDATE works SET {set_clause} WHERE id=?", (*updates.values(), work_id))

    if norm_doi:
        _insert_identifier(conn, work_id, "doi", norm_doi)
    if arxiv_id:
        _insert_identifier(conn, work_id, "arxiv", arxiv_id)
    for ident in candidate.identifiers:
        _insert_identifier(conn, work_id, ident.scheme, ident.value)
    if fp.strip("|") and not candidate.identifier("url"):
        _insert_identifier(conn, work_id, "fingerprint", fp)

    for u in candidate.urls:
        _insert_url(conn, work_id, u.url, u.url_type, candidate.provider)

    if candidate.authors:
        _upsert_authors(conn, work_id, candidate.authors)

    return work_id, created
