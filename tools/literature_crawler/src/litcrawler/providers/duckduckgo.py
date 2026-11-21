"""DuckDuckGo browser adapter (plan section 4.2).

A search-engine/browser discovery source, not a canonical metadata provider:
no abstract/DOI/citation graph, just a landing URL + title + snippet. Chosen
as the first browser adapter because its HTML-only endpoint is the most
automation-tolerant of the four search engines named in the plan; Google/Bing
adapters can reuse BrowserSession + the challenge-detection/snapshot/cooldown
plumbing built here.
"""
from __future__ import annotations

from pathlib import Path
from typing import Optional
from urllib.parse import parse_qs, quote_plus, urlparse

from bs4 import BeautifulSoup

from ..models import CandidateIdentifier, CandidateUrl, CandidateWork, SearchPage
from .base import ProviderBlockedError, ProviderCapabilities, ProviderError
from .browser_base import BrowserSession, is_challenge_page, save_snapshot

SEARCH_URL = "https://html.duckduckgo.com/html/?q={query}&kl=cz-cs&s={offset}"
PAGE_SIZE = 25


def _unwrap_redirect(href: str) -> str:
    """DDG's html endpoint wraps result links in /l/?uddg=<encoded target>."""
    if href.startswith("//"):
        href = "https:" + href
    parsed = urlparse(href)
    if "duckduckgo.com" in parsed.netloc and parsed.path == "/l/":
        target = parse_qs(parsed.query).get("uddg")
        if target:
            return target[0]
    return href


def _canonical_url(url: str) -> str:
    """Lowercase host, no www., no query/fragment, no trailing slash: the dedupe key."""
    parts = urlparse(url)
    host = (parts.netloc or "").lower()
    host = host[4:] if host.startswith("www.") else host
    return f"{parts.scheme.lower()}://{host}{parts.path.rstrip('/')}"


def parse_results_html(html: str) -> list[CandidateWork]:
    """Pure parsing function -- exercised directly in tests against saved
    HTML fixtures, independent of Playwright/network (plan section 10)."""
    soup = BeautifulSoup(html, "html.parser")
    items: list[CandidateWork] = []
    for result in soup.select("div.result"):
        link = result.select_one("a.result__a")
        if link is None or not link.get("href"):
            continue
        title = link.get_text(strip=True)
        url = _unwrap_redirect(link["href"])
        snippet_el = result.select_one("a.result__snippet") or result.select_one(".result__snippet")
        snippet = snippet_el.get_text(strip=True) if snippet_el else None
        if not title or not url:
            continue
        items.append(
            CandidateWork(
                title=title,
                abstract=snippet,
                # shortcut: "document candidate"; the priority gate, content-type allow-list and size limit bound what is fetched
                urls=[CandidateUrl(url=url, url_type="pdf")],
                identifiers=[CandidateIdentifier(scheme="url", value=_canonical_url(url))],
                provider="duckduckgo",
                provider_native_id=url,
            )
        )
    return items


class DuckDuckGoProvider:
    name = "duckduckgo"
    capabilities = ProviderCapabilities(search=True)

    def __init__(self, session: BrowserSession, debug_dir: Path) -> None:
        self.session = session
        self.debug_dir = debug_dir

    async def search(self, query: str, cursor: Optional[str] = None) -> SearchPage:
        offset = int(cursor) if cursor else 0
        url = SEARCH_URL.format(query=quote_plus(query), offset=offset)
        try:
            html, screenshot = await self.session.goto_and_get_html(url)
        except Exception as exc:  # Playwright navigation/timeout errors
            raise ProviderError(f"duckduckgo navigation failed: {exc}") from exc

        if is_challenge_page(html):
            save_snapshot(self.debug_dir, self.name, html, screenshot)
            raise ProviderBlockedError("duckduckgo returned a challenge/CAPTCHA page")

        items = parse_results_html(html)
        if not items:
            # Never treat parser failure as silent 0 results (plan section 10):
            # snapshot it so a human can tell "selectors broke" from "genuinely
            # no hits" -- but still complete the job rather than retry forever.
            save_snapshot(self.debug_dir, self.name, html, screenshot)

        has_more = len(items) >= PAGE_SIZE
        next_offset = offset + PAGE_SIZE
        return SearchPage(
            items=items,
            next_cursor=str(next_offset) if has_more else None,
            has_more=has_more,
        )

    async def get_work(self, external_id: str):
        raise NotImplementedError

    async def get_references(self, external_id: str, cursor: Optional[str] = None):
        raise NotImplementedError

    async def get_citations(self, external_id: str, cursor: Optional[str] = None):
        raise NotImplementedError
