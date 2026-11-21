"""SearXNG adapter: web search through a self-hosted metasearch instance (JSON API).

Like the DuckDuckGo adapter this is a discovery source: landing URL + title +
snippet, no DOI/citations. Needs an instance with `search.formats: [html, json]`.
"""
from __future__ import annotations

from typing import Optional

import httpx

from ..models import CandidateIdentifier, CandidateUrl, CandidateWork, SearchPage
from .base import BaseProvider, ProviderBlockedError, ProviderCapabilities, RateLimiter
from .duckduckgo import _canonical_url

DEFAULT_BASE_URL = "http://localhost:8080"
MAX_PAGES = 3  # shortcut: ~30-60 hits/query is plenty for source discovery; lift if recall is thin


def parse_results(data: dict) -> list[CandidateWork]:
    items: list[CandidateWork] = []
    for r in data.get("results", []):
        url, title = r.get("url"), (r.get("title") or "").strip()
        if not url or not title:
            continue
        items.append(
            CandidateWork(
                title=title,
                abstract=(r.get("content") or "").strip() or None,
                # shortcut: "document candidate"; the priority gate, content-type allow-list and size limit bound what is fetched
                urls=[CandidateUrl(url=url, url_type="pdf")],
                identifiers=[CandidateIdentifier(scheme="url", value=_canonical_url(url))],
                provider="searxng",
                provider_native_id=url,
            )
        )
    return items


class SearxngProvider(BaseProvider):
    name = "searxng"
    capabilities = ProviderCapabilities(search=True)

    def __init__(self, http_client: httpx.AsyncClient, rate_limiter: RateLimiter, base_url: Optional[str] = None) -> None:
        super().__init__(http_client, rate_limiter)
        self.base_url = (base_url or DEFAULT_BASE_URL).rstrip("/")

    async def search(self, query: str, cursor: Optional[str] = None) -> SearchPage:
        page = int(cursor) if cursor else 1
        resp = await self._get(
            f"{self.base_url}/search",
            params={"q": query, "format": "json", "language": "cs-CZ", "pageno": page},
        )
        data = resp.json()
        items = parse_results(data)
        if not items and data.get("unresponsive_engines"):
            # Every engine refused/timed out: cool the whole provider down instead of recording "0 results".
            raise ProviderBlockedError(f"searxng engines unresponsive: {data['unresponsive_engines'][:3]}")
        has_more = bool(items) and page < MAX_PAGES
        return SearchPage(items=items, next_cursor=str(page + 1) if has_more else None, has_more=has_more)
