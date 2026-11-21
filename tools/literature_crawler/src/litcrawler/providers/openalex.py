"""OpenAlex adapter: broad scholarly metadata + citation graph (plan 4.1.1)."""
from __future__ import annotations

from typing import Optional
from urllib.parse import urlencode

from ..models import CandidateIdentifier, CandidateUrl, CandidateWork, SearchPage
from .base import BaseProvider, ProviderCapabilities

API_ROOT = "https://api.openalex.org/works"
PAGE_SIZE = 25


def _reconstruct_abstract(inverted_index: Optional[dict]) -> Optional[str]:
    if not inverted_index:
        return None
    positions: dict[int, str] = {}
    max_pos = 0
    for word, idxs in inverted_index.items():
        for i in idxs:
            positions[i] = word
            max_pos = max(max_pos, i)
    return " ".join(positions.get(i, "") for i in range(max_pos + 1)).strip() or None


def _short_id(openalex_id: str) -> str:
    return openalex_id.rsplit("/", 1)[-1]


def _to_candidate(item: dict) -> CandidateWork:
    oa_id = _short_id(item.get("id", ""))
    doi = item.get("doi")
    if doi:
        doi = doi.replace("https://doi.org/", "")
    primary = item.get("primary_location") or {}
    oa = item.get("open_access") or {}
    authors = [
        (a.get("author") or {}).get("display_name", "")
        for a in item.get("authorships", [])
        if (a.get("author") or {}).get("display_name")
    ]
    urls = []
    landing = primary.get("landing_page_url")
    if landing:
        urls.append(CandidateUrl(url=landing, url_type="landing"))
    pdf = primary.get("pdf_url") or oa.get("oa_url")
    if pdf:
        urls.append(CandidateUrl(url=pdf, url_type="pdf"))

    identifiers = [CandidateIdentifier(scheme="openalex", value=oa_id)]
    ids_block = item.get("ids") or {}
    if ids_block.get("mag"):
        identifiers.append(CandidateIdentifier(scheme="mag", value=str(ids_block["mag"])))

    return CandidateWork(
        title=item.get("display_name") or item.get("title") or "",
        abstract=_reconstruct_abstract(item.get("abstract_inverted_index")),
        authors=authors,
        source_type=item.get("type"),
        year=item.get("publication_year"),
        published_date=item.get("publication_date"),
        language=item.get("language"),
        venue=((item.get("primary_location") or {}).get("source") or {}).get("display_name"),
        doi=doi,
        identifiers=identifiers,
        urls=urls,
        is_open_access=oa.get("is_oa"),
        citation_count=item.get("cited_by_count"),
        reference_count=len(item.get("referenced_works") or []),
        provider="openalex",
        provider_native_id=oa_id,
        raw=item,
    )


class OpenAlexProvider(BaseProvider):
    name = "openalex"
    capabilities = ProviderCapabilities(search=True, get_work=True, references=True, citations=True)

    def __init__(self, http_client, rate_limiter, mailto: Optional[str] = None) -> None:
        super().__init__(http_client, rate_limiter)
        self.mailto = mailto

    def _params(self, **extra) -> dict:
        p = dict(extra)
        if self.mailto:
            p["mailto"] = self.mailto
        return p

    async def search(self, query: str, cursor: Optional[str] = None) -> SearchPage:
        params = self._params(search=query, per_page=PAGE_SIZE, cursor=cursor or "*")
        resp = await self._get(API_ROOT, params=params)
        data = resp.json()
        items = [_to_candidate(r) for r in data.get("results", [])]
        next_cursor = (data.get("meta") or {}).get("next_cursor")
        # shortcut: page 1 only, OpenAlex now requires an API key for cursor paging past it; lift when a key is configured
        return SearchPage(items=items, next_cursor=next_cursor, has_more=False)

    async def get_work(self, external_id: str) -> Optional[CandidateWork]:
        resp = await self._get(f"{API_ROOT}/{external_id}", params=self._params())
        if resp.status_code == 404:
            return None
        return _to_candidate(resp.json())

    async def _referenced_ids(self, external_id: str) -> list[str]:
        resp = await self._get(f"{API_ROOT}/{external_id}", params=self._params())
        data = resp.json()
        return [_short_id(w) for w in data.get("referenced_works") or []]

    async def get_references(self, external_id: str, cursor: Optional[str] = None) -> SearchPage:
        offset = int(cursor) if cursor else 0
        all_ids = await self._referenced_ids(external_id)
        chunk = all_ids[offset : offset + PAGE_SIZE]
        if not chunk:
            return SearchPage(items=[], next_cursor=None, has_more=False)
        filter_val = "openalex_id:" + "|".join(chunk)
        resp = await self._get(API_ROOT, params=self._params(filter=filter_val, per_page=PAGE_SIZE))
        data = resp.json()
        items = [_to_candidate(r) for r in data.get("results", [])]
        next_offset = offset + PAGE_SIZE
        has_more = next_offset < len(all_ids)
        return SearchPage(items=items, next_cursor=str(next_offset) if has_more else None, has_more=has_more)

    async def get_citations(self, external_id: str, cursor: Optional[str] = None) -> SearchPage:
        params = self._params(filter=f"cites:{external_id}", per_page=PAGE_SIZE, cursor=cursor or "*")
        resp = await self._get(API_ROOT, params=params)
        data = resp.json()
        items = [_to_candidate(r) for r in data.get("results", [])]
        next_cursor = (data.get("meta") or {}).get("next_cursor")
        return SearchPage(items=items, next_cursor=next_cursor, has_more=bool(next_cursor and items))
