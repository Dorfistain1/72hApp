import httpx
import pytest

from litcrawler.providers.base import ProviderBlockedError, RateLimiter
from litcrawler.providers.searxng import SearxngProvider, parse_results
from litcrawler.queries import provider_allowed


def test_parse_results_maps_url_title_snippet_and_skips_incomplete():
    items = parse_results({"results": [
        {"url": "https://www.hzscr.cz/a/", "title": "Připravte se", "content": "Evakuační zavazadlo"},
        {"url": "https://x.example/", "title": ""},
    ]})
    assert len(items) == 1
    assert items[0].identifier("url") == "https://hzscr.cz/a"
    assert items[0].abstract == "Evakuační zavazadlo"


def _provider(payload):
    client = httpx.AsyncClient(transport=httpx.MockTransport(lambda req: httpx.Response(200, json=payload)))
    return SearxngProvider(client, RateLimiter(0))


@pytest.mark.asyncio
async def test_pages_until_cap_and_blocks_when_all_engines_unresponsive():
    page = await _provider({"results": [{"url": "https://a.example/", "title": "A"}]}).search("q")
    assert page.has_more and page.next_cursor == "2"
    assert not (await _provider({"results": [{"url": "https://a.example/", "title": "A"}]}).search("q", "3")).has_more
    with pytest.raises(ProviderBlockedError):
        await _provider({"results": [], "unresponsive_engines": [["google", "CAPTCHA"]]}).search("q")


def test_searxng_takes_web_families_only():
    assert provider_allowed("web_cs", "searxng") and not provider_allowed("acad", "searxng")
