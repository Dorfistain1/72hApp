"""Parser fixture tests for the DuckDuckGo browser adapter (plan section 10).

These exercise only the pure parsing/detection functions against saved HTML
snapshots -- no Playwright, no network -- matching the plan's requirement to
add "parser fixture tests using saved HTML snapshots".
"""
from pathlib import Path

import pytest

from litcrawler import db, scheduler
from litcrawler.providers.base import ProviderBlockedError
from litcrawler.providers.browser_base import is_challenge_page
from litcrawler.providers.duckduckgo import _unwrap_redirect, parse_results_html

FIXTURES = Path(__file__).parent / "fixtures"


def test_parses_result_cards_and_unwraps_redirect_links():
    html = (FIXTURES / "duckduckgo_results.html").read_text(encoding="utf-8")
    items = parse_results_html(html)
    assert len(items) == 2
    assert items[0].title == "Large Language Models for Requirements Engineering: A Survey"
    assert items[0].urls[0].url == "https://example.org/paper1"
    assert items[0].urls[0].url_type == "pdf"
    assert items[0].identifier("url") == "https://example.org/paper1"
    assert "LLMs" in items[0].abstract
    assert items[1].title == "Bachelor thesis: extracting requirements with ChatGPT"


def test_detects_captcha_challenge_page():
    html = (FIXTURES / "duckduckgo_challenge.html").read_text(encoding="utf-8")
    assert is_challenge_page(html) is True


def test_detects_real_duckduckgo_anomaly_challenge():
    """Captured live from html.duckduckgo.com/html/ during manual testing --
    DDG serves an image CAPTCHA ('select all squares containing a duck') to
    fresh automated sessions immediately, wording our generic markers missed
    on the first pass."""
    html = (FIXTURES / "duckduckgo_anomaly_challenge.html").read_text(encoding="utf-8")
    assert is_challenge_page(html) is True


def test_normal_results_page_is_not_flagged_as_challenge():
    html = (FIXTURES / "duckduckgo_results.html").read_text(encoding="utf-8")
    assert is_challenge_page(html) is False


def test_unwrap_redirect_passes_through_plain_urls():
    assert _unwrap_redirect("https://example.org/x") == "https://example.org/x"


class _FakeChallengeSession:
    """Stand-in for BrowserSession that returns a saved challenge page."""

    def __init__(self, html: str) -> None:
        self._html = html

    async def goto_and_get_html(self, url: str):
        return self._html, b""


@pytest.mark.asyncio
async def test_provider_raises_blocked_error_on_challenge_page(tmp_path):
    from litcrawler.providers.duckduckgo import DuckDuckGoProvider

    html = (FIXTURES / "duckduckgo_challenge.html").read_text(encoding="utf-8")
    provider = DuckDuckGoProvider(_FakeChallengeSession(html), tmp_path)
    with pytest.raises(ProviderBlockedError):
        await provider.search("llm requirements engineering")


@pytest.mark.asyncio
async def test_scheduler_puts_provider_on_cooldown_after_blocked_error(conn, tmp_path):
    from litcrawler.config import Settings
    from litcrawler.providers.duckduckgo import DuckDuckGoProvider

    html = (FIXTURES / "duckduckgo_challenge.html").read_text(encoding="utf-8")
    provider = DuckDuckGoProvider(_FakeChallengeSession(html), tmp_path)
    settings = Settings()

    qid = db.upsert_search_query(conn, "llm requirements engineering", "seed", "en", 100)
    db.ensure_search_job(conn, qid, "duckduckgo")
    job = db.claim_search_job(conn, ["duckduckgo"])

    assert db.active_cooldown_providers(conn) == set()
    await scheduler.process_search_job(conn, settings, {"duckduckgo": provider}, job)
    assert "duckduckgo" in db.active_cooldown_providers(conn)

    job_row = conn.execute("SELECT state FROM search_jobs WHERE id=?", (job["id"],)).fetchone()
    assert job_row["state"] == "failed_retryable"


def test_canonical_url_strips_www_query_fragment_and_trailing_slash():
    from litcrawler.providers.duckduckgo import _canonical_url

    assert _canonical_url("HTTPS://www.Example.ORG/a/b/?x=1#f") == "https://example.org/a/b"


def _hit(title, url):
    from litcrawler.models import CandidateIdentifier, CandidateUrl, CandidateWork
    from litcrawler.providers.duckduckgo import _canonical_url

    return CandidateWork(
        title=title, urls=[CandidateUrl(url=url, url_type="pdf")],
        identifiers=[CandidateIdentifier(scheme="url", value=_canonical_url(url))],
        provider="duckduckgo",
    )


def test_search_url_uses_czech_region():
    from litcrawler.providers.duckduckgo import SEARCH_URL

    assert "kl=cz-cs" in SEARCH_URL and "us-en" not in SEARCH_URL


def test_same_url_twice_merges_into_one_work(conn):
    from litcrawler.dedupe import upsert_work

    a, created_a = upsert_work(conn, _hit("Uvod", "https://a.example/x"))
    a2, created_a2 = upsert_work(conn, _hit("Different title", "https://www.a.example/x/?utm=1"))
    assert created_a and a2 == a and not created_a2


def test_same_title_different_urls_stay_two_works(conn):
    from litcrawler.dedupe import upsert_work

    a, _ = upsert_work(conn, _hit("Uvod", "https://a.example/x"))
    b, created_b = upsert_work(conn, _hit("Uvod", "https://b.example/y"))
    assert created_b and a != b


def test_duckduckgo_error_getting_results_page_counts_as_blocked():
    from litcrawler.providers.browser_base import is_challenge_page

    html = '<html><body>If this persists, please <a href="mailto:x">email us</a>. error getting results</body></html>'
    assert is_challenge_page("Error getting results. " + html)
