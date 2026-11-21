"""DBLP adapter: strong CS/SE bibliographic normalization (plan 4.1.4).

DBLP has no public references/citations graph API, so this adapter is
search + lookup only.
"""
from __future__ import annotations

from typing import Optional

from ..models import CandidateIdentifier, CandidateUrl, CandidateWork, SearchPage
from .base import BaseProvider, ProviderCapabilities

SEARCH_URL = "https://dblp.org/search/publ/api"
PAGE_SIZE = 30


def _authors(info: dict) -> list[str]:
    authors = (info.get("authors") or {}).get("author")
    if not authors:
        return []
    if isinstance(authors, dict):
        authors = [authors]
    out = []
    for a in authors:
        if isinstance(a, dict):
            out.append(a.get("text", ""))
        else:
            out.append(str(a))
    return [a for a in out if a]


def _to_candidate(hit: dict) -> CandidateWork:
    info = hit.get("info", {})
    key = info.get("key")
    doi = info.get("doi")
    urls = []
    if info.get("ee"):
        urls.append(CandidateUrl(url=info["ee"], url_type="landing"))
    if info.get("url"):
        urls.append(CandidateUrl(url=info["url"], url_type="repository"))
    year = info.get("year")
    return CandidateWork(
        title=info.get("title", "").rstrip("."),
        authors=_authors(info),
        source_type=info.get("type"),
        year=int(year) if year and str(year).isdigit() else None,
        venue=info.get("venue"),
        doi=doi,
        identifiers=[
            CandidateIdentifier(scheme="dblp", value=key),
            *([CandidateIdentifier(scheme="doi", value=doi)] if doi else []),
        ]
        if key
        else ([CandidateIdentifier(scheme="doi", value=doi)] if doi else []),
        urls=urls,
        provider="dblp",
        provider_native_id=key,
        raw=info,
    )


class DblpProvider(BaseProvider):
    name = "dblp"
    capabilities = ProviderCapabilities(search=True, get_work=False, references=False, citations=False)

    async def search(self, query: str, cursor: Optional[str] = None) -> SearchPage:
        offset = int(cursor) if cursor else 0
        params = {"q": query, "format": "json", "h": PAGE_SIZE, "f": offset}
        resp = await self._get(SEARCH_URL, params=params)
        data = resp.json()
        result = data.get("result", {})
        hits_block = result.get("hits", {})
        total = int(hits_block.get("@total", 0))
        hits = hits_block.get("hit") or []
        if isinstance(hits, dict):
            hits = [hits]
        items = [_to_candidate(h) for h in hits]
        next_offset = offset + PAGE_SIZE
        has_more = next_offset < total and bool(items)
        return SearchPage(
            items=items,
            next_cursor=str(next_offset) if has_more else None,
            total_estimate=total,
            has_more=has_more,
        )

    async def get_work(self, external_id: str) -> Optional[CandidateWork]:
        return None
