"""Stop and resume: the user must be able to stop a run at any time (Ctrl+C) and
start it again without losing finished work or creating duplicates."""
from __future__ import annotations

import httpx
import pytest

from litcrawler import db, scheduler
from litcrawler.config import Settings
from litcrawler.dedupe import upsert_work
from litcrawler.models import CandidateWork, SearchPage
from litcrawler.providers.base import BaseProvider, ProviderCapabilities


def test_first_signal_asks_politely_second_signal_stops_now():
    shutdown = scheduler.GracefulShutdown()
    shutdown._handle(2, None)
    assert shutdown.requested is True
    with pytest.raises(KeyboardInterrupt):
        shutdown._handle(2, None)


class CountingProvider(BaseProvider):
    name = "fake"
    capabilities = ProviderCapabilities(search=True)

    def __init__(self, shutdown, stop_after: int | None) -> None:
        self.shutdown = shutdown
        self.stop_after = stop_after
        self.calls = 0

    async def search(self, query: str, cursor: str | None = None) -> SearchPage:
        self.calls += 1
        if self.stop_after is not None and self.calls == self.stop_after:
            self.shutdown.requested = True  # Ctrl+C arrives while this search is running
        return SearchPage(
            items=[CandidateWork(title=f"Result for {query}", provider="fake",
                                 urls=[])],
            next_cursor=None, has_more=False,
        )


def _settings() -> Settings:
    s = Settings()
    s.snowball.enabled = False
    s.documents.enabled = False
    s.llm_scoring.enabled = False
    return s


@pytest.mark.asyncio
async def test_search_run_can_be_stopped_and_resumed_without_loss_or_duplicates(conn):
    settings = _settings()
    for i in range(6):
        qid = db.upsert_search_query(conn, f"query {i}", "test", "cs", 100)
        db.ensure_search_job(conn, qid, "fake")

    async with httpx.AsyncClient() as http:
        # first run: stop requested during the 3rd search
        shutdown1 = scheduler.GracefulShutdown()
        p1 = CountingProvider(shutdown1, stop_after=3)
        out1 = await scheduler._run_loop(conn, settings, {"fake": p1}, http, shutdown1, None)
        assert out1.interrupted is True and out1.exhausted is False
        done = conn.execute("SELECT COUNT(*) FROM search_jobs WHERE state='completed'").fetchone()[0]
        assert done == 3  # the search that was running finished; nothing after it started
        assert conn.execute("SELECT COUNT(*) FROM works").fetchone()[0] == 3

        # second run: finishes the rest, never repeats the 3 completed queries
        shutdown2 = scheduler.GracefulShutdown()
        p2 = CountingProvider(shutdown2, stop_after=None)
        out2 = await scheduler._run_loop(conn, settings, {"fake": p2}, http, shutdown2, None)
        assert out2.exhausted is True and out2.interrupted is False
        assert p2.calls == 3

    assert conn.execute("SELECT COUNT(*) FROM search_jobs WHERE state='completed'").fetchone()[0] == 6
    assert conn.execute("SELECT COUNT(*) FROM works").fetchone()[0] == 6


@pytest.mark.asyncio
async def test_score_pass_can_be_stopped_and_resumed_without_rescoring(conn, monkeypatch):
    settings = _settings()
    work_ids = []
    for i in range(4):
        wid, _ = upsert_work(conn, CandidateWork(title=f"Paper {i}", provider="test"))
        work_ids.append(wid)
        db.ensure_crawl_job(conn, wid, "score", None, priority=50)

    scored: list[str] = []
    shutdown1 = scheduler.GracefulShutdown()

    class FakeResult:
        score = 50
        classification = "relevant"

    async def fake_score(conn_, settings_, http_, work_id):
        scored.append(work_id)
        if len(scored) == 2:
            shutdown1.requested = True  # Ctrl+C while the 2nd Qwen call runs
        return FakeResult()

    monkeypatch.setattr(scheduler, "score_topic_fit", fake_score)

    out1 = await scheduler.run_score_pass(settings, conn, shutdown=shutdown1)
    assert out1.interrupted is True and out1.processed == 2
    assert conn.execute("SELECT COUNT(*) FROM crawl_jobs WHERE state='completed'").fetchone()[0] == 2

    out2 = await scheduler.run_score_pass(settings, conn, shutdown=scheduler.GracefulShutdown())
    assert out2.exhausted is True and out2.processed == 2
    assert sorted(scored) == sorted(work_ids)  # every work scored exactly once


def test_job_left_running_by_a_killed_process_is_picked_up_again(conn):
    wid, _ = upsert_work(conn, CandidateWork(title="Killed mid-score", provider="test"))
    db.ensure_crawl_job(conn, wid, "score", None, priority=50)
    job = db.claim_crawl_job(conn, ["score"])  # now 'running'; the process dies here
    assert job is not None
    assert db.claim_crawl_job(conn, ["score"]) is None

    db.reset_stale_running_jobs(conn)  # what db.connect() does on the next start
    again = db.claim_crawl_job(conn, ["score"])
    assert again is not None and again["id"] == job["id"]


def test_score_waits_until_the_documents_of_that_work_are_read(conn):
    wid, _ = upsert_work(conn, CandidateWork(title="Has a document", provider="test"))
    db.ensure_crawl_job(conn, wid, "fetch_document", None, priority=50)
    db.ensure_crawl_job(conn, wid, "score", None, priority=50)

    assert db.claim_crawl_job(conn, ["score"]) is None  # fetch still pending: do not score from the snippet
    fetch = db.claim_crawl_job(conn, ["fetch_document"])
    assert db.claim_crawl_job(conn, ["score"]) is None  # still running
    db.complete_crawl_job(conn, fetch["id"])
    assert db.claim_crawl_job(conn, ["score"]) is not None
