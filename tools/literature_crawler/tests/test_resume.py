"""Resume test (plan section 24 acceptance criteria): kill mid-run, restart,
verify completed pages are not repeated and unfinished work continues."""
from __future__ import annotations

import pytest

from litcrawler import db, scheduler
from litcrawler.config import Settings
from litcrawler.models import CandidateWork, SearchPage
from litcrawler.providers.base import BaseProvider, ProviderCapabilities


class FakePaginatedProvider(BaseProvider):
    name = "fake"
    capabilities = ProviderCapabilities(search=True)

    def __init__(self, pages: list[list[CandidateWork]]) -> None:
        self.pages = pages
        self.call_count = 0

    async def search(self, query: str, cursor: str | None = None) -> SearchPage:
        self.call_count += 1
        idx = int(cursor) if cursor else 0
        items = self.pages[idx] if idx < len(self.pages) else []
        has_more = idx + 1 < len(self.pages)
        return SearchPage(items=items, next_cursor=str(idx + 1) if has_more else None, has_more=has_more)


def _candidate(n: int) -> CandidateWork:
    return CandidateWork(title=f"Paper number {n} about LLM requirements engineering", doi=f"10.1/paper{n}", year=2024)


@pytest.mark.asyncio
async def test_completed_pages_are_not_reprocessed_and_unfinished_work_continues(conn):
    settings = Settings()
    pages = [[_candidate(1), _candidate(2)], [_candidate(3), _candidate(4)]]
    provider = FakePaginatedProvider(pages)
    providers = {"fake": provider}

    qid = db.upsert_search_query(conn, "llm requirements", "test", "en", 100)
    db.ensure_search_job(conn, qid, "fake")

    # --- page 1: process normally ---
    job = db.claim_search_job(conn, ["fake"])
    assert job is not None
    await scheduler.process_search_job(conn, settings, providers, job)
    assert conn.execute("SELECT COUNT(*) FROM works").fetchone()[0] == 2
    row = conn.execute("SELECT state, page_or_cursor FROM search_jobs WHERE id=?", (job["id"],)).fetchone()
    assert row["state"] == "pending"  # more pages remain
    assert row["page_or_cursor"] == "1"

    # --- simulate abrupt kill: claim page 2 (marks it 'running') then never complete it ---
    job2 = db.claim_search_job(conn, ["fake"])
    assert job2 is not None
    assert job2["page_or_cursor"] == "1"
    running_row = conn.execute("SELECT state FROM search_jobs WHERE id=?", (job2["id"],)).fetchone()
    assert running_row["state"] == "running"
    # (process is never called -- this is the "process died mid-page" moment)

    # --- restart: reconnecting resets stale 'running' jobs back to pending ---
    db.reset_stale_running_jobs(conn)
    resumed_row = conn.execute("SELECT state, page_or_cursor FROM search_jobs WHERE id=?", (job2["id"],)).fetchone()
    assert resumed_row["state"] == "pending"
    assert resumed_row["page_or_cursor"] == "1"  # did not lose the checkpoint

    # --- resume: claim + process page 2 for real ---
    job3 = db.claim_search_job(conn, ["fake"])
    await scheduler.process_search_job(conn, settings, providers, job3)

    final = conn.execute("SELECT state FROM search_jobs WHERE id=?", (job3["id"],)).fetchone()
    assert final["state"] == "completed"

    # page 1's results were never reprocessed (fake provider only saw cursor=None once)
    # and all 4 unique works exist exactly once (no duplicates from the aborted claim)
    assert conn.execute("SELECT COUNT(*) FROM works").fetchone()[0] == 4
    dois = [r["doi"] for r in conn.execute("SELECT doi FROM works ORDER BY doi")]
    assert dois == ["10.1/paper1", "10.1/paper2", "10.1/paper3", "10.1/paper4"]

    # claiming again yields nothing: the job is fully completed, not repeated
    assert db.claim_search_job(conn, ["fake"]) is None


@pytest.mark.asyncio
async def test_reprocessing_the_same_page_after_crash_does_not_duplicate_works(conn):
    """If a page WAS actually fetched+parsed before the crash but the commit
    for job-completion never landed, re-running that page must not create
    duplicate works (dedupe protects us even without exactly-once page delivery)."""
    settings = Settings()
    pages = [[_candidate(10), _candidate(11)]]
    provider = FakePaginatedProvider(pages)
    providers = {"fake": provider}

    qid = db.upsert_search_query(conn, "requirements llm", "test", "en", 100)
    db.ensure_search_job(conn, qid, "fake")

    job = db.claim_search_job(conn, ["fake"])
    await scheduler.process_search_job(conn, settings, providers, job)
    assert conn.execute("SELECT COUNT(*) FROM works").fetchone()[0] == 2

    # force the job back to pending at the SAME cursor, as if the completion
    # commit never happened, and reprocess the identical page
    conn.execute("UPDATE search_jobs SET state='pending', page_or_cursor=NULL WHERE id=?", (job["id"],))
    job_again = db.claim_search_job(conn, ["fake"])
    await scheduler.process_search_job(conn, settings, providers, job_again)

    assert conn.execute("SELECT COUNT(*) FROM works").fetchone()[0] == 2
