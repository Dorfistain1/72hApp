"""DB-backed crawl scheduler (plan section 12).

Single-process, cooperative-async worker loop. Every unit of work is one
claimed job (search_job or crawl_job), executed, and committed before the
next claim -- so an interrupted process never loses more than the job it
was mid-way through, and that job simply gets re-claimed (search_jobs) or
was never marked complete (crawl_jobs) on the next `litcrawl run`.
"""
from __future__ import annotations

import asyncio
import signal
import sqlite3
import time
from datetime import datetime, timedelta, timezone
from typing import NamedTuple, Optional

import httpx

from . import db
from .config import Settings
from .dedupe import upsert_work
from .document_fetch import DocumentFetchError, fetch_document
from .llm_score import ScoringError, score_research_value, score_topic_fit
from .models import CandidateWork, utcnow_iso
from .providers.arxiv import ArxivProvider
from .providers.base import (
    BaseProvider,
    ProviderBlockedError,
    ProviderError,
    ProviderPermanentError,
    RateLimiter,
)
from .providers.browser_base import BrowserSession
from .providers.crossref import CrossrefProvider
from .providers.dblp import DblpProvider
from .providers.duckduckgo import DuckDuckGoProvider
from .providers.openalex import OpenAlexProvider
from .providers.searxng import SearxngProvider
from .providers.semantic_scholar import SemanticScholarProvider
from .relevance import score_candidate
from .text_extract import TextExtractionError, extract_text

ENRICH_PRIORITY = 80
SNOWBALL_ID_SCHEMES = ["openalex", "semantic_scholar", "dblp", "arxiv"]
DEFAULT_BLOCKED_COOLDOWN_HOURS = 6.0


def build_providers(settings: Settings, http_client: httpx.AsyncClient) -> dict[str, BaseProvider]:
    """API providers only. Browser providers are built separately in run()
    since they own a Playwright session with its own async lifecycle."""
    providers: dict[str, BaseProvider] = {}
    p = settings.provider("openalex")
    if p.enabled:
        providers["openalex"] = OpenAlexProvider(http_client, RateLimiter(p.requests_per_second), p.mailto())
    p = settings.provider("crossref")
    if p.enabled:
        providers["crossref"] = CrossrefProvider(http_client, RateLimiter(p.requests_per_second), p.mailto())
    p = settings.provider("dblp")
    if p.enabled:
        providers["dblp"] = DblpProvider(http_client, RateLimiter(p.requests_per_second))
    p = settings.provider("arxiv")
    if p.enabled:
        providers["arxiv"] = ArxivProvider(http_client, RateLimiter(p.requests_per_second))
    p = settings.provider("semantic_scholar")
    if p.enabled:
        providers["semantic_scholar"] = SemanticScholarProvider(
            http_client, RateLimiter(p.requests_per_second), p.api_key()
        )
    p = settings.provider("searxng")
    if p.enabled:
        providers["searxng"] = SearxngProvider(http_client, RateLimiter(p.requests_per_second), p.base_url)
    return providers


def build_browser_providers(
    settings: Settings, debug_dir, headed: bool = False
) -> tuple[dict[str, BaseProvider], list[BrowserSession]]:
    providers: dict[str, BaseProvider] = {}
    sessions: list[BrowserSession] = []

    p = settings.provider("duckduckgo")
    if p.enabled:
        session = BrowserSession(
            headless=not headed if headed else p.headless,
            min_delay_seconds=p.min_delay_seconds,
            max_delay_seconds=p.max_delay_seconds,
        )
        sessions.append(session)
        providers["duckduckgo"] = DuckDuckGoProvider(session, debug_dir)

    return providers, sessions


class ShutdownRequested(Exception):
    pass


class GracefulShutdown:
    def __init__(self) -> None:
        self.requested = False
        self._handlers_installed = False

    def install(self) -> None:
        if self._handlers_installed:
            return
        try:
            signal.signal(signal.SIGINT, self._handle)
            signal.signal(signal.SIGTERM, self._handle)
            if hasattr(signal, "SIGBREAK"):  # Windows: the launcher's Pause sends CTRL_BREAK
                signal.signal(signal.SIGBREAK, self._handle)
            self._handlers_installed = True
        except (ValueError, OSError):
            pass  # not in main thread / unsupported platform

    def _handle(self, signum, frame) -> None:
        if self.requested:
            # Second Ctrl+C: stop now. Nothing is lost: finished jobs are already committed
            # and the interrupted one is reset to pending on the next start.
            raise KeyboardInterrupt
        self.requested = True


class RunOutcome(NamedTuple):
    """Result of one bounded pass, so `run_auto` can tell 'ran out of time'
    from 'genuinely nothing left to do' and 'user hit Ctrl+C'."""

    processed: int
    exhausted: bool  # True only if the pass stopped because no eligible job remained
    interrupted: bool  # True if a shared GracefulShutdown fired mid-pass


def _retry_delay_seconds(settings: Settings, retry_count: int) -> int:
    schedule = settings.retry.schedule_seconds
    idx = min(retry_count, len(schedule) - 1)
    return schedule[idx]


def _available_after(seconds: int) -> str:
    dt = datetime.now(timezone.utc) + timedelta(seconds=seconds)
    return dt.strftime("%Y-%m-%dT%H:%M:%SZ")


def _record_candidate(
    conn: sqlite3.Connection,
    candidate: CandidateWork,
    *,
    discovery_method: str,
    provider: str,
    query_id: Optional[str],
    parent_work_id: Optional[str],
    depth: int,
    result_rank: Optional[int],
) -> tuple[str, bool]:
    work_id, created = upsert_work(conn, candidate)
    conn.execute(
        "INSERT INTO discoveries (id, work_id, discovery_method, provider, query_id, parent_work_id, "
        "depth, result_rank, discovered_at) VALUES (?,?,?,?,?,?,?,?,?)",
        (
            db.new_id(), work_id, discovery_method, provider, query_id, parent_work_id,
            depth, result_rank, utcnow_iso(),
        ),
    )
    score = score_candidate(
        candidate.title, candidate.abstract, candidate.source_type, candidate.year,
        url=candidate.urls[0].url if candidate.urls else None,
    )
    row = conn.execute("SELECT crawl_priority_score FROM works WHERE id=?", (work_id,)).fetchone()
    if row["crawl_priority_score"] is None or score > row["crawl_priority_score"]:
        conn.execute(
            "UPDATE works SET crawl_priority_score=?, updated_at=? WHERE id=?",
            (score, utcnow_iso(), work_id),
        )
    if created:
        db.ensure_crawl_job(conn, work_id, "enrich", None, priority=ENRICH_PRIORITY)
    return work_id, created


def _work_depth(conn: sqlite3.Connection, work_id: str) -> int:
    row = conn.execute("SELECT MIN(depth) AS d FROM discoveries WHERE work_id=?", (work_id,)).fetchone()
    return row["d"] if row and row["d"] is not None else 0


def pick_snowball_provider(
    providers: dict[str, BaseProvider], work: sqlite3.Row, capability: str
) -> Optional[tuple[BaseProvider, str]]:
    id_cols = {
        "openalex": work["openalex_id"],
        "semantic_scholar": work["semantic_scholar_id"],
        "dblp": work["dblp_id"],
        "arxiv": work["arxiv_id"],
    }
    for name in SNOWBALL_ID_SCHEMES:
        provider = providers.get(name)
        external_id = id_cols.get(name)
        if provider and external_id and getattr(provider.capabilities, capability, False):
            return provider, external_id
    return None


async def process_search_job(
    conn: sqlite3.Connection, settings: Settings, providers: dict[str, BaseProvider], job: dict
) -> None:
    provider = providers.get(job["provider"])
    if provider is None:
        db.fail_search_job(conn, job["id"], "provider not enabled", permanent=True, available_after=None)
        return
    try:
        page = await provider.search(job["query_text"], job["page_or_cursor"])
    except ProviderBlockedError as exc:
        db.set_provider_cooldown(conn, provider.name, DEFAULT_BLOCKED_COOLDOWN_HOURS, str(exc))
        delay = DEFAULT_BLOCKED_COOLDOWN_HOURS * 3600
        db.fail_search_job(
            conn, job["id"], str(exc), permanent=False, available_after=_available_after(int(delay))
        )
        db.log_event(
            conn, "warning", provider.name, "provider_blocked",
            f"challenge/CAPTCHA detected -> cooldown {DEFAULT_BLOCKED_COOLDOWN_HOURS}h",
            {"job_id": job["id"]},
        )
        return
    except ProviderPermanentError as exc:
        db.fail_search_job(conn, job["id"], str(exc), permanent=True, available_after=None)
        db.log_event(conn, "error", provider.name, "search_failed_permanent", str(exc), {"job_id": job["id"]})
        return
    except ProviderError as exc:
        delay = _retry_delay_seconds(settings, job["retry_count"])
        db.fail_search_job(
            conn, job["id"], str(exc), permanent=False, available_after=_available_after(delay)
        )
        db.log_event(conn, "warning", provider.name, "search_failed_retryable", str(exc), {"job_id": job["id"], "retry_in_s": delay})
        return

    added = 0
    max_results = settings.budget.max_search_results_per_query_provider
    already_seen = job["results_seen"]
    for rank, candidate in enumerate(page.items):
        if already_seen + rank >= max_results:
            break
        candidate.provider = candidate.provider or provider.name
        _, created = _record_candidate(
            conn, candidate,
            discovery_method="search", provider=provider.name,
            query_id=job["query_id"], parent_work_id=None, depth=0, result_rank=rank,
        )
        if created:
            added += 1

    has_more = page.has_more and (already_seen + len(page.items) < max_results)
    db.complete_search_job(
        conn, job["id"],
        results_seen_delta=len(page.items), results_added_delta=added,
        next_cursor=page.next_cursor, has_more=has_more,
    )
    db.log_event(
        conn, "info", provider.name, "search_page_done",
        f"query={job['query_text']!r} -> {len(page.items)} results, {added} new, {len(page.items) - added} merged",
        {"job_id": job["id"]},
    )


async def process_enrich_job(
    conn: sqlite3.Connection, settings: Settings, providers: dict[str, BaseProvider], job: dict
) -> None:
    work = conn.execute("SELECT * FROM works WHERE id=?", (job["work_id"],)).fetchone()
    if work is None:
        db.complete_crawl_job(conn, job["id"])
        return

    picked = pick_snowball_provider(providers, work, "get_work")
    if picked is not None:
        provider, external_id = picked
        try:
            candidate = await provider.get_work(external_id)
        except ProviderPermanentError:
            candidate = None
        except ProviderError as exc:
            delay = _retry_delay_seconds(settings, job["retry_count"])
            db.fail_crawl_job(conn, job["id"], str(exc), permanent=False, available_after=_available_after(delay))
            return
        if candidate is not None:
            candidate.provider = provider.name
            upsert_work(conn, candidate)

    now = utcnow_iso()
    conn.execute("UPDATE works SET last_enriched_at=?, status='enriched', updated_at=? WHERE id=?", (now, now, job["work_id"]))
    db.complete_crawl_job(conn, job["id"])

    work = conn.execute("SELECT * FROM works WHERE id=?", (job["work_id"],)).fetchone()
    if (
        settings.snowball.enabled
        and (work["crawl_priority_score"] or 0) >= settings.snowball.expand_only_if_priority_score_gte
        and _work_depth(conn, work["id"]) < settings.snowball.max_depth
    ):
        priority = int(work["crawl_priority_score"] or 0)
        if pick_snowball_provider(providers, work, "references") is not None:
            db.ensure_crawl_job(conn, work["id"], "backward", None, priority=priority)
        if pick_snowball_provider(providers, work, "citations") is not None:
            db.ensure_crawl_job(conn, work["id"], "forward", None, priority=priority)

    if (
        settings.documents.enabled
        and (work["crawl_priority_score"] or 0) >= settings.documents.fetch_only_if_priority_score_gte
        and db.count_fetched_documents(conn) < settings.documents.max_documents
    ):
        db.ensure_crawl_job(conn, work["id"], "fetch_document", None, priority=int(work["crawl_priority_score"] or 0))

    _maybe_create_score_job(conn, settings, work)


def _maybe_create_score_job(conn: sqlite3.Connection, settings: Settings, work: sqlite3.Row) -> None:
    """Queue a 'score' crawl_job (plan section 19 pre-filter). Created here
    like any other crawl job, but deliberately never claimed by run()'s main
    loop -- only `litcrawl score` processes this job_type, so a slow local
    LLM call never stalls fast API-driven discovery (see llm_score.py)."""
    cfg = settings.llm_scoring
    if not cfg.enabled:
        return
    priority_score = work["crawl_priority_score"] or 0
    if priority_score >= cfg.always_score_priority_gte:
        db.ensure_crawl_job(conn, work["id"], "score", None, priority=int(priority_score))
    elif priority_score >= cfg.maybe_score_priority_gte:
        if db.count_scored_works(conn, cfg.model, cfg.system_prompt_version) < cfg.max_scored_works:
            db.ensure_crawl_job(conn, work["id"], "score", None, priority=int(priority_score))


async def process_snowball_job(
    conn: sqlite3.Connection, settings: Settings, providers: dict[str, BaseProvider], job: dict, direction: str
) -> None:
    work = conn.execute("SELECT * FROM works WHERE id=?", (job["work_id"],)).fetchone()
    if work is None:
        db.complete_crawl_job(conn, job["id"])
        return
    capability = "references" if direction == "backward" else "citations"
    picked = pick_snowball_provider(providers, work, capability)
    if picked is None:
        db.complete_crawl_job(conn, job["id"])
        return
    provider, external_id = picked

    edge_col = "citing_work_id" if direction == "backward" else "cited_work_id"
    existing_edges = conn.execute(
        f"SELECT COUNT(*) FROM citation_edges WHERE {edge_col}=?", (work["id"],)
    ).fetchone()[0]
    per_paper_limit = (
        settings.snowball.max_backward_per_paper if direction == "backward"
        else settings.snowball.max_forward_per_paper
    )
    if existing_edges >= per_paper_limit:
        db.complete_crawl_job(conn, job["id"])
        return

    try:
        fetch = provider.get_references if direction == "backward" else provider.get_citations
        page = await fetch(external_id, job["cursor"])
    except ProviderPermanentError as exc:
        db.fail_crawl_job(conn, job["id"], str(exc), permanent=True, available_after=None)
        return
    except ProviderError as exc:
        delay = _retry_delay_seconds(settings, job["retry_count"])
        db.fail_crawl_job(conn, job["id"], str(exc), permanent=False, available_after=_available_after(delay))
        return

    depth = _work_depth(conn, work["id"]) + 1
    remaining = per_paper_limit - existing_edges
    method = "backward_snowball" if direction == "backward" else "forward_snowball"

    for candidate in page.items[:remaining]:
        candidate.provider = candidate.provider or provider.name
        neighbor_id, _ = _record_candidate(
            conn, candidate,
            discovery_method=method, provider=provider.name,
            query_id=None, parent_work_id=work["id"], depth=depth, result_rank=None,
        )
        citing_id, cited_id = (neighbor_id, work["id"]) if direction == "backward" else (work["id"], neighbor_id)
        conn.execute(
            "INSERT OR IGNORE INTO citation_edges (citing_work_id, cited_work_id, provider, first_seen_at) "
            "VALUES (?,?,?,?)",
            (citing_id, cited_id, provider.name, utcnow_iso()),
        )

    has_more = page.has_more and (existing_edges + len(page.items) < per_paper_limit)
    if has_more:
        conn.execute(
            "UPDATE crawl_jobs SET cursor=?, updated_at=? WHERE id=?",
            (page.next_cursor, utcnow_iso(), job["id"]),
        )
    else:
        db.complete_crawl_job(conn, job["id"])

    db.log_event(
        conn, "info", provider.name, f"{direction}_snowball_page",
        f"work={work['id']} -> {len(page.items)} results",
        {"job_id": job["id"]},
    )


async def process_fetch_document_job(
    conn: sqlite3.Connection, settings: Settings, http_client: httpx.AsyncClient, job: dict
) -> None:
    try:
        doc_id = await fetch_document(conn, settings, http_client, job["work_id"])
    except DocumentFetchError as exc:
        delay = _retry_delay_seconds(settings, job["retry_count"])
        db.fail_crawl_job(conn, job["id"], str(exc), permanent=False, available_after=_available_after(delay))
        db.log_event(conn, "warning", "document_fetch", "fetch_failed_retryable", str(exc), {"job_id": job["id"]})
        return

    db.complete_crawl_job(conn, job["id"])
    if doc_id is None:
        return
    doc = conn.execute("SELECT file_path FROM documents WHERE id=?", (doc_id,)).fetchone()
    if doc and doc["file_path"]:
        work = conn.execute("SELECT crawl_priority_score FROM works WHERE id=?", (job["work_id"],)).fetchone()
        priority = int(work["crawl_priority_score"] or 0) if work else 0
        db.ensure_crawl_job(conn, job["work_id"], "extract_text", None, priority=priority)
        db.log_event(conn, "info", "document_fetch", "fetched", f"work={job['work_id']} -> {doc['file_path']}", {"job_id": job["id"]})
    else:
        db.log_event(conn, "info", "document_fetch", "no_accessible_url", f"work={job['work_id']}", {"job_id": job["id"]})


async def process_extract_text_job(conn: sqlite3.Connection, settings: Settings, job: dict) -> None:
    doc = db.get_document_by_work(conn, job["work_id"])
    if doc is None:
        db.complete_crawl_job(conn, job["id"])
        return
    try:
        await extract_text(conn, settings, doc["id"])
    except TextExtractionError as exc:
        db.mark_document_extraction_failed(conn, doc["id"], str(exc))
        db.log_event(conn, "warning", "text_extract", "extract_failed", str(exc), {"job_id": job["id"]})
    else:
        db.log_event(conn, "info", "text_extract", "extracted", f"work={job['work_id']}", {"job_id": job["id"]})
    db.complete_crawl_job(conn, job["id"])


async def process_score_job(
    conn: sqlite3.Connection, settings: Settings, http_client: httpx.AsyncClient, job: dict
) -> None:
    """Tier 1 (topic_fit) -- the mandatory axis, created automatically
    during enrich for every eligible work (see _maybe_create_score_job)."""
    cfg = settings.llm_scoring
    if db.count_scored_works(conn, cfg.model, cfg.system_prompt_version, axis="topic_fit") >= cfg.max_scored_works:
        db.complete_crawl_job(conn, job["id"])
        return
    try:
        result = await score_topic_fit(conn, settings, http_client, job["work_id"])
    except ScoringError as exc:
        delay = _retry_delay_seconds(settings, job["retry_count"])
        db.fail_crawl_job(conn, job["id"], str(exc), permanent=False, available_after=_available_after(delay))
        db.log_event(conn, "warning", "llm_score", "score_failed_retryable", str(exc), {"job_id": job["id"]})
        return

    db.complete_crawl_job(conn, job["id"])
    if result is not None:
        db.log_event(
            conn, "info", "llm_score", "scored",
            f"work={job['work_id']} -> {result.score} ({result.classification})",
            {"job_id": job["id"]},
        )


async def process_score_deep_job(
    conn: sqlite3.Connection, settings: Settings, http_client: httpx.AsyncClient, job: dict
) -> None:
    """Tier 2 (research_value) -- never auto-created. Only
    `litcrawl score --tier2` creates these jobs, and only for the current
    top-N works by topic_fit (see db.top_works_missing_axis)."""
    try:
        result = await score_research_value(conn, settings, http_client, job["work_id"])
    except ScoringError as exc:
        delay = _retry_delay_seconds(settings, job["retry_count"])
        db.fail_crawl_job(conn, job["id"], str(exc), permanent=False, available_after=_available_after(delay))
        db.log_event(conn, "warning", "llm_score", "score_deep_failed_retryable", str(exc), {"job_id": job["id"]})
        return

    db.complete_crawl_job(conn, job["id"])
    if result is not None:
        db.log_event(
            conn, "info", "llm_score", "scored_deep",
            f"work={job['work_id']} -> research_value={result.research_value}",
            {"job_id": job["id"]},
        )


async def run_score_pass(
    settings: Settings,
    conn: sqlite3.Connection,
    max_minutes: Optional[float] = None,
    shutdown: Optional[GracefulShutdown] = None,
) -> RunOutcome:
    """Standalone batch pass for `litcrawl score` -- deliberately separate
    from run()'s discovery loop (see _maybe_create_score_job).

    `shutdown` lets `run_auto` share one Ctrl+C handler across both the
    discovery and scoring passes of a cycle; standalone `litcrawl score`
    installs its own if none is given.
    """
    if shutdown is None:
        shutdown = GracefulShutdown()
        shutdown.install()

    deadline = time.monotonic() + max_minutes * 60 if max_minutes is not None else None
    processed = 0
    exhausted = False
    async with httpx.AsyncClient(headers={"User-Agent": "litcrawler/0.1 (72hApp source discovery)"}) as http_client:
        while True:
            if shutdown.requested:
                break
            if deadline is not None and time.monotonic() >= deadline:
                break
            job = db.claim_crawl_job(conn, ["score"])
            if job is None:
                if db.requeue_retryable_crawl_jobs(conn) == 0:
                    exhausted = True
                    break
                continue
            try:
                await process_score_job(conn, settings, http_client, job)
            except Exception as exc:  # a backend/parsing bug must not kill the whole batch
                db.log_event(conn, "error", "llm_score", "job_crashed", str(exc), {"job": dict(job)})
                db.fail_crawl_job(conn, job["id"], str(exc), permanent=False, available_after=_available_after(300))
            processed += 1
    return RunOutcome(processed=processed, exhausted=exhausted, interrupted=shutdown.requested)


async def run_score_deep_pass(
    settings: Settings,
    conn: sqlite3.Connection,
    max_minutes: Optional[float] = None,
    top_n: Optional[int] = None,
    shutdown: Optional[GracefulShutdown] = None,
) -> RunOutcome:
    """Tier 2 batch pass for `litcrawl score --tier2`. Selects the current
    top-N works by topic_fit that don't yet have a research_value score at
    this (model, prompt_version), queues jobs for exactly those, and
    processes them. Never invoked automatically -- see the "Two-tier LLM
    scoring" README section for why this stays a deliberate, manual step
    rather than folded into `run_score_pass`/`run_auto`.
    """
    if shutdown is None:
        shutdown = GracefulShutdown()
        shutdown.install()

    cfg = settings.llm_scoring
    n = top_n if top_n is not None else cfg.tier2_top_n
    candidates = db.top_works_missing_axis(
        conn, axis="research_value", model_name=cfg.model, system_prompt_version=cfg.system_prompt_version, limit=n
    )
    queued = 0
    for work in candidates:
        db.ensure_crawl_job(conn, work["id"], "score_deep", None, priority=int(work["llm_relevance_score"] or 0))
        queued += 1
    db.log_event(
        conn, "info", "llm_score", "tier2_queued",
        f"queued {queued} research_value jobs for the current top {n} by topic_fit",
    )

    deadline = time.monotonic() + max_minutes * 60 if max_minutes is not None else None
    processed = 0
    exhausted = False
    async with httpx.AsyncClient(headers={"User-Agent": "litcrawler/0.1 (72hApp source discovery)"}) as http_client:
        while True:
            if shutdown.requested:
                break
            if deadline is not None and time.monotonic() >= deadline:
                break
            job = db.claim_crawl_job(conn, ["score_deep"])
            if job is None:
                if db.requeue_retryable_crawl_jobs(conn) == 0:
                    exhausted = True
                    break
                continue
            try:
                await process_score_deep_job(conn, settings, http_client, job)
            except Exception as exc:  # a backend/parsing bug must not kill the whole batch
                db.log_event(conn, "error", "llm_score", "job_crashed", str(exc), {"job": dict(job)})
                db.fail_crawl_job(conn, job["id"], str(exc), permanent=False, available_after=_available_after(300))
            processed += 1
    return RunOutcome(processed=processed, exhausted=exhausted, interrupted=shutdown.requested)


async def run(
    settings: Settings,
    conn: sqlite3.Connection,
    max_minutes: Optional[float] = None,
    headed: bool = False,
    shutdown: Optional[GracefulShutdown] = None,
) -> RunOutcome:
    """`shutdown` lets `run_auto` share one Ctrl+C handler across both the
    discovery and scoring passes of a cycle; standalone `litcrawl run`
    installs its own if none is given."""
    if shutdown is None:
        shutdown = GracefulShutdown()
        shutdown.install()

    deadline = None
    if max_minutes is not None:
        deadline = time.monotonic() + max_minutes * 60
    elif settings.budget.max_runtime_hours:
        deadline = time.monotonic() + settings.budget.max_runtime_hours * 3600

    debug_dir = settings.resolve("data/browser_debug")
    browser_providers, browser_sessions = build_browser_providers(settings, debug_dir, headed=headed)

    async with httpx.AsyncClient(timeout=30.0, headers={"User-Agent": "litcrawler/0.1 (72hApp source discovery)"}) as http_client:
        providers = build_providers(settings, http_client)
        providers.update(browser_providers)
        db.log_event(conn, "info", "scheduler", "run_start", f"providers={list(providers)}")

        try:
            return await _run_loop(conn, settings, providers, http_client, shutdown, deadline)
        finally:
            for session in browser_sessions:
                await session.close()


async def _run_loop(
    conn: sqlite3.Connection,
    settings: Settings,
    providers: dict[str, BaseProvider],
    http_client: httpx.AsyncClient,
    shutdown: GracefulShutdown,
    deadline: Optional[float],
) -> RunOutcome:
    processed = 0
    exhausted = False
    while True:
        if shutdown.requested:
            db.log_event(conn, "info", "scheduler", "shutdown", "graceful shutdown requested")
            break
        if deadline is not None and time.monotonic() >= deadline:
            db.log_event(conn, "info", "scheduler", "deadline", "max runtime reached")
            break

        total_works = conn.execute("SELECT COUNT(*) FROM works").fetchone()[0]
        if total_works >= settings.budget.max_total_works:
            db.log_event(conn, "info", "scheduler", "budget", "max_total_works reached")
            break

        blocked = db.active_cooldown_providers(conn)
        search_providers = [
            name for name, p in providers.items() if p.capabilities.search and name not in blocked
        ]

        job = db.claim_crawl_job(conn, ["enrich"])
        kind = "enrich"
        if job is None:
            job = db.claim_search_job(conn, search_providers)
            kind = "search"
        if job is None:
            job = db.claim_crawl_job(conn, ["backward", "forward"])
            kind = job["job_type"] if job else None
        if job is None:
            job = db.claim_crawl_job(conn, ["fetch_document", "extract_text"])
            kind = job["job_type"] if job else None

        if job is None:
            requeued = db.requeue_retryable_search_jobs(conn) + db.requeue_retryable_crawl_jobs(conn)
            if requeued == 0:
                db.log_event(conn, "info", "scheduler", "run_complete", "no eligible jobs remain")
                exhausted = True
                break
            continue

        try:
            if kind == "search":
                await process_search_job(conn, settings, providers, job)
            elif kind == "enrich":
                await process_enrich_job(conn, settings, providers, job)
            elif kind in ("backward", "forward"):
                await process_snowball_job(conn, settings, providers, job, kind)
            elif kind == "fetch_document":
                await process_fetch_document_job(conn, settings, http_client, job)
            elif kind == "extract_text":
                await process_extract_text_job(conn, settings, job)
        except Exception as exc:  # provider bugs must not crash the whole run
            db.log_event(conn, "error", "scheduler", "job_crashed", f"{kind}: {exc}", {"job": dict(job)})
            if kind == "search":
                db.fail_search_job(conn, job["id"], str(exc), permanent=False, available_after=_available_after(300))
            else:
                db.fail_crawl_job(conn, job["id"], str(exc), permanent=False, available_after=_available_after(300))

        processed += 1
        if processed % 20 == 0:
            db.log_event(conn, "info", "scheduler", "checkpoint", f"{processed} jobs processed this run")

    db.log_event(conn, "info", "scheduler", "run_summary", f"{processed} jobs processed this run")
    return RunOutcome(processed=processed, exhausted=exhausted, interrupted=shutdown.requested)


async def run_auto(
    settings: Settings,
    conn: sqlite3.Connection,
    *,
    discovery_minutes: float = 20.0,
    scoring_minutes: float = 20.0,
    max_hours: Optional[float] = None,
    headed: bool = False,
) -> None:
    """`litcrawl auto`: alternate discovery and scoring passes, unattended,
    until both are genuinely out of work (or the user hits Ctrl+C, or
    max_hours elapses). Each pass is still time-boxed -- if either one is
    still busy when its slice runs out, the next cycle just picks up where
    the job queue left off (nothing here re-does finished work).

    Deliberately still two separate passes per cycle, not one merged loop:
    a slow Ollama call must never be mid-flight while the fast discovery
    loop is also trying to claim jobs, and vice versa (see run()/
    run_score_pass() docstrings)."""
    shutdown = GracefulShutdown()
    shutdown.install()
    overall_deadline = time.monotonic() + max_hours * 3600 if max_hours is not None else None

    cycle = 0
    while True:
        cycle += 1
        if shutdown.requested:
            db.log_event(conn, "info", "auto", "stopped", "graceful shutdown requested")
            break
        if overall_deadline is not None and time.monotonic() >= overall_deadline:
            db.log_event(conn, "info", "auto", "stopped", "max_hours reached")
            break

        db.log_event(conn, "info", "auto", "cycle_start", f"cycle {cycle}: discovery pass")
        discovery = await run(settings, conn, max_minutes=discovery_minutes, headed=headed, shutdown=shutdown)
        if shutdown.requested:
            db.log_event(conn, "info", "auto", "stopped", "graceful shutdown requested mid-cycle")
            break

        db.log_event(conn, "info", "auto", "cycle_scoring", f"cycle {cycle}: scoring pass")
        scoring = await run_score_pass(settings, conn, max_minutes=scoring_minutes, shutdown=shutdown)
        if shutdown.requested:
            db.log_event(conn, "info", "auto", "stopped", "graceful shutdown requested mid-cycle")
            break

        db.log_event(
            conn, "info", "auto", "cycle_done",
            f"cycle {cycle}: discovery processed={discovery.processed} exhausted={discovery.exhausted}, "
            f"scoring processed={scoring.processed} exhausted={scoring.exhausted}",
        )

        if discovery.exhausted and scoring.exhausted:
            db.log_event(conn, "info", "auto", "idle", "nothing left to discover or score -- stopping")
            break

    db.log_event(conn, "info", "auto", "auto_summary", f"stopped after {cycle} cycle(s)")
