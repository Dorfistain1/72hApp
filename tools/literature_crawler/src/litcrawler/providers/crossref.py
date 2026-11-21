"""Crossref adapter: DOI/bibliographic normalization (plan 4.1.3).

Crossref exposes embedded backward references (item['reference']) but no
forward citation graph in the open API, so `citations` capability is off.
"""
from __future__ import annotations

from typing import Optional

from ..models import CandidateIdentifier, CandidateUrl, CandidateWork, SearchPage
from .base import BaseProvider, ProviderCapabilities

API_ROOT = "https://api.crossref.org/works"
PAGE_SIZE = 20


def _authors(item: dict) -> list[str]:
    out = []
    for a in item.get("author", []) or []:
        name = " ".join(p for p in [a.get("given"), a.get("family")] if p)
        if name:
            out.append(name)
    return out


def _year(item: dict) -> Optional[int]:
    parts = ((item.get("issued") or {}).get("date-parts") or [[None]])[0]
    return parts[0] if parts and parts[0] else None


def _to_candidate(item: dict) -> CandidateWork:
    doi = item.get("DOI")
    title = (item.get("title") or [""])[0]
    urls = []
    if item.get("URL"):
        urls.append(CandidateUrl(url=item["URL"], url_type="landing"))
    return CandidateWork(
        title=title,
        abstract=item.get("abstract"),
        authors=_authors(item),
        source_type=item.get("type"),
        year=_year(item),
        venue=(item.get("container-title") or [None])[0],
        doi=doi,
        identifiers=[CandidateIdentifier(scheme="doi", value=doi)] if doi else [],
        urls=urls,
        citation_count=item.get("is-referenced-by-count"),
        reference_count=item.get("references-count"),
        provider="crossref",
        provider_native_id=doi,
        raw=item,
    )


class CrossrefProvider(BaseProvider):
    name = "crossref"
    capabilities = ProviderCapabilities(search=True, get_work=True, references=True, citations=False)

    def __init__(self, http_client, rate_limiter, mailto: Optional[str] = None) -> None:
        super().__init__(http_client, rate_limiter)
        self.mailto = mailto

    def _params(self, **extra) -> dict:
        p = dict(extra)
        if self.mailto:
            p["mailto"] = self.mailto
        return p

    async def search(self, query: str, cursor: Optional[str] = None) -> SearchPage:
        params = self._params(query=query, rows=PAGE_SIZE, cursor=cursor or "*")
        resp = await self._get(API_ROOT, params=params)
        msg = resp.json().get("message", {})
        items = [_to_candidate(r) for r in msg.get("items", [])]
        next_cursor = msg.get("next-cursor")
        has_more = bool(next_cursor) and len(items) == PAGE_SIZE
        return SearchPage(items=items, next_cursor=next_cursor if has_more else None, has_more=has_more)

    async def get_work(self, external_id: str) -> Optional[CandidateWork]:
        resp = await self._get(f"{API_ROOT}/{external_id}", params=self._params())
        if resp.status_code == 404:
            return None
        return _to_candidate(resp.json().get("message", {}))

    async def get_references(self, external_id: str, cursor: Optional[str] = None) -> SearchPage:
        offset = int(cursor) if cursor else 0
        resp = await self._get(f"{API_ROOT}/{external_id}", params=self._params())
        item = resp.json().get("message", {})
        refs = item.get("reference") or []
        chunk = refs[offset : offset + PAGE_SIZE]
        items = []
        for ref in chunk:
            doi = ref.get("DOI")
            title = ref.get("article-title") or ref.get("unstructured") or ""
            if not title and not doi:
                continue
            items.append(
                CandidateWork(
                    title=title or "(untitled reference)",
                    year=int(ref["year"]) if ref.get("year", "").isdigit() else None,
                    doi=doi,
                    identifiers=[CandidateIdentifier(scheme="doi", value=doi)] if doi else [],
                    provider="crossref",
                    provider_native_id=doi,
                    raw=ref,
                )
            )
        next_offset = offset + PAGE_SIZE
        has_more = next_offset < len(refs)
        return SearchPage(items=items, next_cursor=str(next_offset) if has_more else None, has_more=has_more)
