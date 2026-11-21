"""arXiv adapter: preprints, recent LLM work (plan 4.1.5).

Uses the public Atom-feed export API. No citation graph is exposed.
"""
from __future__ import annotations

from typing import Optional

import defusedxml.ElementTree as ET

from ..models import CandidateIdentifier, CandidateUrl, CandidateWork, SearchPage
from .base import BaseProvider, ProviderCapabilities, ProviderError

API_ROOT = "http://export.arxiv.org/api/query"
PAGE_SIZE = 25

_NS = {"atom": "http://www.w3.org/2005/Atom", "arxiv": "http://arxiv.org/schemas/atom"}


def _text(el: Optional[ET.Element]) -> Optional[str]:
    if el is None or el.text is None:
        return None
    return " ".join(el.text.split())


def _parse_entry(entry: ET.Element) -> CandidateWork:
    raw_id = _text(entry.find("atom:id", _NS)) or ""
    arxiv_id = raw_id.rsplit("/", 1)[-1]
    title = _text(entry.find("atom:title", _NS)) or ""
    summary = _text(entry.find("atom:summary", _NS))
    authors = [
        _text(a.find("atom:name", _NS)) or ""
        for a in entry.findall("atom:author", _NS)
    ]
    published = _text(entry.find("atom:published", _NS))
    year = int(published[:4]) if published and published[:4].isdigit() else None
    doi = _text(entry.find("arxiv:doi", _NS))

    urls = [CandidateUrl(url=f"https://arxiv.org/abs/{arxiv_id}", url_type="landing")]
    pdf_link = entry.find("atom:link[@title='pdf']", _NS)
    if pdf_link is not None and pdf_link.get("href"):
        urls.append(CandidateUrl(url=pdf_link.get("href"), url_type="pdf"))
    else:
        urls.append(CandidateUrl(url=f"https://arxiv.org/pdf/{arxiv_id}", url_type="pdf"))

    identifiers = [CandidateIdentifier(scheme="arxiv", value=arxiv_id)]
    if doi:
        identifiers.append(CandidateIdentifier(scheme="doi", value=doi))

    return CandidateWork(
        title=title,
        abstract=summary,
        authors=[a for a in authors if a],
        source_type="preprint",
        year=year,
        published_date=published[:10] if published else None,
        doi=doi,
        identifiers=identifiers,
        urls=urls,
        provider="arxiv",
        provider_native_id=arxiv_id,
    )


class ArxivProvider(BaseProvider):
    name = "arxiv"
    capabilities = ProviderCapabilities(search=True, get_work=True, references=False, citations=False)

    async def search(self, query: str, cursor: Optional[str] = None) -> SearchPage:
        start = int(cursor) if cursor else 0
        params = {
            "search_query": f"all:{query}",
            "start": start,
            "max_results": PAGE_SIZE,
        }
        resp = await self._get(API_ROOT, params=params)
        try:
            root = ET.fromstring(resp.text)
        except ET.ParseError as exc:
            # export.arxiv.org occasionally returns an empty/truncated body
            # under load instead of a clean error status -- treat as retryable.
            raise ProviderError(f"arxiv returned unparseable response: {exc}") from exc
        total_el = root.find("{http://a9.com/-/spec/opensearch/1.1/}totalResults")
        total = int(total_el.text) if total_el is not None and total_el.text else 0
        entries = root.findall("atom:entry", _NS)
        items = [_parse_entry(e) for e in entries]
        next_start = start + PAGE_SIZE
        has_more = next_start < total and bool(items)
        return SearchPage(
            items=items,
            next_cursor=str(next_start) if has_more else None,
            total_estimate=total,
            has_more=has_more,
        )

    async def get_work(self, external_id: str) -> Optional[CandidateWork]:
        resp = await self._get(API_ROOT, params={"id_list": external_id})
        try:
            root = ET.fromstring(resp.text)
        except ET.ParseError as exc:
            raise ProviderError(f"arxiv returned unparseable response: {exc}") from exc
        entry = root.find("atom:entry", _NS)
        if entry is None:
            return None
        return _parse_entry(entry)
