"""Semantic Scholar adapter: cross-check citation graph (plan 4.1.2)."""
from __future__ import annotations

from typing import Optional

from ..models import CandidateIdentifier, CandidateUrl, CandidateWork, SearchPage
from .base import BaseProvider, ProviderCapabilities

API_ROOT = "https://api.semanticscholar.org/graph/v1/paper"
FIELDS = "title,abstract,year,publicationDate,venue,externalIds,openAccessPdf,citationCount,referenceCount,publicationTypes"
PAGE_SIZE = 25


def _to_candidate(item: dict) -> CandidateWork:
    ext = item.get("externalIds") or {}
    doi = ext.get("DOI")
    s2_id = item.get("paperId")
    identifiers = [CandidateIdentifier(scheme="semantic_scholar", value=s2_id)] if s2_id else []
    if ext.get("ArXiv"):
        identifiers.append(CandidateIdentifier(scheme="arxiv", value=ext["ArXiv"]))
    if ext.get("DBLP"):
        identifiers.append(CandidateIdentifier(scheme="dblp", value=ext["DBLP"]))

    urls = []
    oa_pdf = item.get("openAccessPdf") or {}
    if oa_pdf.get("url"):
        urls.append(CandidateUrl(url=oa_pdf["url"], url_type="pdf"))
    if item.get("url"):
        urls.append(CandidateUrl(url=item["url"], url_type="landing"))

    authors = [a.get("name", "") for a in item.get("authors", []) if a.get("name")]
    pub_types = item.get("publicationTypes") or []

    return CandidateWork(
        title=item.get("title") or "",
        abstract=item.get("abstract"),
        authors=authors,
        source_type=(pub_types[0].lower() if pub_types else None),
        year=item.get("year"),
        published_date=item.get("publicationDate"),
        venue=item.get("venue"),
        doi=doi,
        identifiers=identifiers,
        urls=urls,
        is_open_access=bool(oa_pdf.get("url")),
        citation_count=item.get("citationCount"),
        reference_count=item.get("referenceCount"),
        provider="semantic_scholar",
        provider_native_id=s2_id,
        raw=item,
    )


class SemanticScholarProvider(BaseProvider):
    name = "semantic_scholar"
    capabilities = ProviderCapabilities(search=True, get_work=True, references=True, citations=True)

    def __init__(self, http_client, rate_limiter, api_key: Optional[str] = None) -> None:
        super().__init__(http_client, rate_limiter)
        self.api_key = api_key

    def _headers(self) -> dict:
        return {"x-api-key": self.api_key} if self.api_key else {}

    async def search(self, query: str, cursor: Optional[str] = None) -> SearchPage:
        offset = int(cursor) if cursor else 0
        params = {"query": query, "offset": offset, "limit": PAGE_SIZE, "fields": FIELDS}
        resp = await self._get(f"{API_ROOT}/search", params=params, headers=self._headers())
        data = resp.json()
        items = [_to_candidate(r) for r in data.get("data") or []]
        total = data.get("total", 0)
        next_offset = offset + PAGE_SIZE
        has_more = next_offset < total and bool(items)
        return SearchPage(
            items=items,
            next_cursor=str(next_offset) if has_more else None,
            total_estimate=total,
            has_more=has_more,
        )

    async def get_work(self, external_id: str) -> Optional[CandidateWork]:
        resp = await self._get(
            f"{API_ROOT}/{external_id}", params={"fields": FIELDS}, headers=self._headers()
        )
        if resp.status_code == 404:
            return None
        return _to_candidate(resp.json())

    async def get_references(self, external_id: str, cursor: Optional[str] = None) -> SearchPage:
        offset = int(cursor) if cursor else 0
        params = {"offset": offset, "limit": PAGE_SIZE, "fields": "citedPaper.paperId,citedPaper.title,citedPaper.abstract,citedPaper.year,citedPaper.publicationDate,citedPaper.venue,citedPaper.externalIds,citedPaper.openAccessPdf,citedPaper.citationCount,citedPaper.referenceCount,citedPaper.publicationTypes"}
        resp = await self._get(
            f"{API_ROOT}/{external_id}/references", params=params, headers=self._headers()
        )
        data = resp.json()
        items = [_to_candidate(r["citedPaper"]) for r in data.get("data") or [] if r.get("citedPaper")]
        next_data = data.get("next")
        has_more = next_data is not None and bool(items)
        return SearchPage(
            items=items, next_cursor=str(next_data) if has_more else None, has_more=has_more
        )

    async def get_citations(self, external_id: str, cursor: Optional[str] = None) -> SearchPage:
        offset = int(cursor) if cursor else 0
        params = {"offset": offset, "limit": PAGE_SIZE, "fields": "citingPaper.paperId,citingPaper.title,citingPaper.abstract,citingPaper.year,citingPaper.publicationDate,citingPaper.venue,citingPaper.externalIds,citingPaper.openAccessPdf,citingPaper.citationCount,citingPaper.referenceCount,citingPaper.publicationTypes"}
        resp = await self._get(
            f"{API_ROOT}/{external_id}/citations", params=params, headers=self._headers()
        )
        data = resp.json()
        items = [_to_candidate(r["citingPaper"]) for r in data.get("data") or [] if r.get("citingPaper")]
        next_data = data.get("next")
        has_more = next_data is not None and bool(items)
        return SearchPage(
            items=items, next_cursor=str(next_data) if has_more else None, has_more=has_more
        )
