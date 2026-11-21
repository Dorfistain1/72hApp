"""Command-line interface (plan section 22)."""
from __future__ import annotations

import asyncio
import sqlite3
from typing import Optional

import typer
from rich.console import Console
from rich.table import Table

from . import db, scheduler
from .config import Settings, load_settings
from .dedupe import normalize_doi, upsert_work
from .logging import setup_logging
from .models import CandidateIdentifier, CandidateUrl, CandidateWork, utcnow_iso
from .queries import generate_queries, provider_allowed
from . import exporters

app = typer.Typer(add_completion=False, help="Resumable source discovery crawler for 72hApp (Czech civil-protection sources).")
console = Console()

CONFIG_OPTION = typer.Option("config.yaml", "--config", "-c", help="Path to config.yaml")


def _run_async(coro):
    """asyncio.run, but a forced stop (second Ctrl+C) ends with a clear message.
    Nothing is lost: finished jobs are committed and the interrupted one restarts."""
    try:
        return asyncio.run(coro)
    except KeyboardInterrupt:
        console.print("[yellow]Stopped. Progress is saved; run the same command again to resume.[/]")
        raise typer.Exit(130)


def _open(config_path: str) -> tuple[Settings, sqlite3.Connection]:
    settings = load_settings(config_path)
    setup_logging(settings.resolve("logs"))
    conn = db.connect(settings.resolve(settings.db_path))
    return settings, conn


@app.command()
def init(config: str = CONFIG_OPTION) -> None:
    """Initialize DB (apply migrations) and load the seed query set."""
    settings, conn = _open(config)
    generated = generate_queries()
    search_enabled = [name for name, p in settings.providers.items() if p.enabled and name in {
        "openalex", "crossref", "dblp", "arxiv", "semantic_scholar", "duckduckgo", "searxng",
    }]
    n_queries = 0
    n_jobs = 0
    for gq in generated:
        if gq.language not in settings.search.languages:
            continue
        qid = db.upsert_search_query(conn, gq.text, gq.family, gq.language, gq.priority)
        n_queries += 1
        for provider_name in search_enabled:
            if not provider_allowed(gq.family, provider_name):
                continue
            db.ensure_search_job(conn, qid, provider_name)
            n_jobs += 1
    db.log_event(conn, "info", "cli", "init", f"{n_queries} queries, {n_jobs} search jobs queued")
    conn.close()
    console.print(f"[green]Initialized.[/] {n_queries} queries loaded, {n_jobs} search jobs queued "
                  f"across providers: {', '.join(search_enabled) or '(none enabled)'}")


@app.command()
def status(config: str = CONFIG_OPTION) -> None:
    """Show current database state."""
    settings, conn = _open(config)
    s = db.stats(conn)
    conn.close()

    console.print(f"[bold]works total:[/] {s['works_total']}")
    t = Table(title="by source type")
    t.add_column("type"); t.add_column("count", justify="right")
    for k, v in sorted(s["works_by_source_type"].items(), key=lambda kv: -kv[1]):
        t.add_row(str(k), str(v))
    console.print(t)

    console.print(f"works with DOI: {s['works_with_doi']}  |  with abstract: {s['works_with_abstract']}  |  open access: {s['works_open_access']}")

    for label, key in [("search jobs", "search_jobs_by_state"), ("crawl jobs", "crawl_jobs_by_state")]:
        t = Table(title=label)
        t.add_column("state"); t.add_column("count", justify="right")
        for k, v in s[key].items():
            t.add_row(k, str(v))
        console.print(t)

    console.print(f"citation edges: {s['citation_edges']}")
    console.print(f"snowball depth distribution: {s['discoveries_by_depth']}")

    t = Table(title="top providers by discoveries")
    t.add_column("provider"); t.add_column("count", justify="right")
    for row in s["top_providers_by_discoveries"]:
        t.add_row(row["provider"], str(row["n"]))
    console.print(t)

    console.print(f"last activity: {s['last_event_at']}")


@app.command()
def run(
    config: str = CONFIG_OPTION,
    max_minutes: Optional[float] = typer.Option(None, "--max-minutes", help="Stop after this many minutes."),
    provider: Optional[str] = typer.Option(None, "--provider", help="Restrict to a single provider (browser debugging)."),
    headed: bool = typer.Option(False, "--headed", help="Run browser adapters with a visible window (debugging)."),
) -> None:
    """Run/resume all discovery, enrichment, and snowball work."""
    settings, conn = _open(config)
    if provider:
        for name in list(settings.providers):
            if name != provider:
                settings.providers[name].enabled = False
    try:
        _run_async(scheduler.run(settings, conn, max_minutes=max_minutes, headed=headed))
    finally:
        conn.close()
    console.print("[green]Run finished (or paused). State is saved; `litcrawl run` again to resume.[/]")


@app.command()
def auto(
    config: str = CONFIG_OPTION,
    discovery_minutes: float = typer.Option(20.0, "--discovery-minutes", help="Time slice per discovery pass."),
    scoring_minutes: float = typer.Option(20.0, "--scoring-minutes", help="Time slice per scoring pass."),
    max_hours: Optional[float] = typer.Option(None, "--max-hours", help="Stop after this many hours total (default: run until exhausted)."),
    headed: bool = typer.Option(False, "--headed", help="Show the browser window (debugging)."),
) -> None:
    """Unattended mode: alternate discovery (`run`) and scoring (`score`)
    passes, cycle after cycle, until both are genuinely out of work -- or
    you hit Ctrl+C, or --max-hours elapses. This is the "start it and walk
    away" command; `run` and `score` stay available separately for manual
    control.

    Kept as two alternating passes rather than one merged loop on purpose:
    a slow local-LLM call must never be in flight while the fast API
    discovery loop is also trying to claim jobs. Progress is committed
    continuously either way, so Ctrl+C mid-cycle is always safe to resume
    from with `litcrawl auto` again.
    """
    settings, conn = _open(config)
    try:
        _run_async(
            scheduler.run_auto(
                settings, conn,
                discovery_minutes=discovery_minutes,
                scoring_minutes=scoring_minutes,
                max_hours=max_hours,
                headed=headed,
            )
        )
    finally:
        conn.close()
    console.print("[green]Auto run finished (or paused).[/] Check `litcrawl status` / the log for what got done.")


@app.command()
def seed(
    config: str = CONFIG_OPTION,
    doi: Optional[str] = typer.Option(None, "--doi"),
    url: Optional[str] = typer.Option(None, "--url"),
    title: Optional[str] = typer.Option(None, "--title", help="Required when seeding by --url without a DOI."),
) -> None:
    """Manually add a seed paper by DOI or URL."""
    if not doi and not url:
        console.print("[red]Provide --doi or --url[/]")
        raise typer.Exit(1)
    settings, conn = _open(config)
    candidate = CandidateWork(
        title=title or (doi or url or "manual seed"),
        doi=doi,
        identifiers=[CandidateIdentifier(scheme="doi", value=normalize_doi(doi))] if doi else [],
        urls=[CandidateUrl(url=url, url_type="landing")] if url else [],
        provider="manual",
    )
    work_id, created = upsert_work(conn, candidate)
    conn.execute(
        "INSERT INTO discoveries (id, work_id, discovery_method, provider, depth, discovered_at) "
        "VALUES (?,?,?,?,?,?)",
        (db.new_id(), work_id, "manual", "manual", 0, utcnow_iso()),
    )
    db.ensure_crawl_job(conn, work_id, "enrich", None, priority=100)
    conn.close()
    console.print(f"[green]{'Added' if created else 'Matched existing'} work:[/] {work_id}")


@app.command()
def snowball(config: str = CONFIG_OPTION, max_minutes: Optional[float] = None) -> None:
    """Only run backward/forward citation expansion (no new search queries)."""
    settings, conn = _open(config)
    try:
        _run_async(_run_snowball_only(settings, conn, max_minutes))
    finally:
        conn.close()


async def _run_snowball_only(settings: Settings, conn: sqlite3.Connection, max_minutes: Optional[float]) -> None:
    import httpx
    async with httpx.AsyncClient(timeout=30.0, headers={"User-Agent": "litcrawler/0.1"}) as http_client:
        providers = scheduler.build_providers(settings, http_client)
        eligible = conn.execute(
            "SELECT id FROM works WHERE crawl_priority_score >= ?",
            (settings.snowball.expand_only_if_priority_score_gte,),
        ).fetchall()
        for row in eligible:
            work = conn.execute("SELECT * FROM works WHERE id=?", (row["id"],)).fetchone()
            if scheduler.pick_snowball_provider(providers, work, "references") is not None:
                db.ensure_crawl_job(conn, work["id"], "backward", None, priority=int(work["crawl_priority_score"] or 0))
            if scheduler.pick_snowball_provider(providers, work, "citations") is not None:
                db.ensure_crawl_job(conn, work["id"], "forward", None, priority=int(work["crawl_priority_score"] or 0))

        import time
        deadline = time.monotonic() + max_minutes * 60 if max_minutes else None
        processed = 0
        while True:
            if deadline and time.monotonic() >= deadline:
                break
            job = db.claim_crawl_job(conn, ["backward", "forward"])
            if job is None:
                break
            await scheduler.process_snowball_job(conn, settings, providers, job, job["job_type"])
            processed += 1
        console.print(f"[green]Snowball pass complete.[/] {processed} jobs processed.")


@app.command()
def enrich(config: str = CONFIG_OPTION, refresh: bool = typer.Option(False, "--refresh", help="Re-enrich works already marked enriched.")) -> None:
    """Refresh metadata without re-running discovery search."""
    settings, conn = _open(config)
    if refresh:
        rows = conn.execute("SELECT id FROM works").fetchall()
        for r in rows:
            db.ensure_crawl_job(conn, r["id"], "enrich", None, priority=scheduler.ENRICH_PRIORITY)
        n_reset = db.reset_crawl_jobs_to_pending(conn, "enrich")
        console.print(f"[green]Requeued {n_reset} enrich jobs for refresh.[/]")
    try:
        _run_async(_run_enrich_only(settings, conn))
    finally:
        conn.close()


async def _run_enrich_only(settings: Settings, conn: sqlite3.Connection) -> None:
    import httpx
    async with httpx.AsyncClient(timeout=30.0, headers={"User-Agent": "litcrawler/0.1"}) as http_client:
        providers = scheduler.build_providers(settings, http_client)
        processed = 0
        while True:
            job = db.claim_crawl_job(conn, ["enrich"])
            if job is None:
                break
            await scheduler.process_enrich_job(conn, settings, providers, job)
            processed += 1
        console.print(f"[green]Enrich pass complete.[/] {processed} jobs processed.")


@app.command()
def score(
    config: str = CONFIG_OPTION,
    max_minutes: Optional[float] = typer.Option(None, "--max-minutes", help="Stop after this many minutes."),
    rescan: bool = typer.Option(
        False, "--rescan", help="Queue tier-1 topic_fit jobs for eligible works that don't have one yet (normally created automatically during enrich)."
    ),
    tier2: bool = typer.Option(
        False, "--tier2",
        help="Deep pass: score research_value (authority + currency + verifiability) for the current top-N works by topic_fit. "
             "Deliberately manual/on-demand, not run automatically by `run`/`auto` -- see README 'Two-tier LLM scoring'.",
    ),
    top_n: Optional[int] = typer.Option(None, "--top-n", help="Override llm_scoring.tier2_top_n for this --tier2 run."),
    renormalize: bool = typer.Option(
        False, "--renormalize",
        help="Recompute llm_scores.normalized_score and works.llm_relevance_score for every existing "
             "row from its own (model, version, axis). Safe to rerun any time; only needed after a "
             "rubric-max change (see llm_score.py's TOPIC_FIT_MAX docstring) -- not a routine command.",
    ),
) -> None:
    """Phase 6: two-tier local-LLM scoring (via Ollama). Runs as its own
    batch pass, separate from `litcrawl run`'s fast discovery loop, since
    local-model calls are much slower than API calls.

    Tier 1 (topic_fit, the default) is mandatory and runs on every eligible
    work -- it's what all ~4.6k sources get sorted by. Tier 2 (--tier2,
    research_value = authority + currency + verifiability) only ever scores
    the current top-N by topic_fit; running four axes over the whole corpus would take far too
    long, so the deep pass stays a small, deliberate, manual step."""
    settings, conn = _open(config)

    if renormalize:
        n = db.backfill_normalized_scores(conn)
        conn.close()
        console.print(f"[green]Renormalized {n} llm_scores rows[/] and refreshed works.llm_relevance_score.")
        return

    if tier2:
        try:
            outcome = _run_async(scheduler.run_score_deep_pass(settings, conn, max_minutes=max_minutes, top_n=top_n))
        finally:
            conn.close()
        console.print(f"[green]Tier-2 (research_value) pass complete.[/] {outcome.processed} jobs processed.")
        return

    if rescan:
        cfg = settings.llm_scoring
        result = db.queue_score_rescan(
            conn,
            model_name=cfg.model,
            system_prompt_version=cfg.system_prompt_version,
            always_score_priority_gte=cfg.always_score_priority_gte,
            maybe_score_priority_gte=cfg.maybe_score_priority_gte,
            max_scored_works=cfg.max_scored_works,
        )
        console.print(
            f"[green]{result.new_jobs_queued} new score jobs queued.[/] "
            f"({result.eligible_total} works eligible total, {result.already_scored} already scored at "
            f"{cfg.model}@{cfg.system_prompt_version})."
        )
    try:
        outcome = _run_async(scheduler.run_score_pass(settings, conn, max_minutes=max_minutes))
    finally:
        conn.close()
    console.print(f"[green]Scoring pass complete.[/] {outcome.processed} jobs processed.")


@app.command()
def prune(config: str = CONFIG_OPTION) -> None:
    """Delete extracted text files that scoring no longer needs (manual only).

    For every work with its current-version pass-1 (topic_fit) score that is
    outside the current top `tier2_top_n` or already has its pass-2
    (research_value) score, the text file is deleted and the document's
    extracted_text_path cleared. URL, title, snippet and scores stay. Run it
    only when the rubric is final: re-scoring afterwards sees only title and
    snippet. Safe to repeat."""
    settings, conn = _open(config)
    cfg = settings.llm_scoring
    rows = db.prunable_documents(
        conn, model_name=cfg.model, system_prompt_version=cfg.system_prompt_version, top_n=cfg.tier2_top_n
    )
    freed = 0
    for row in rows:
        path = settings.resolve(row["extracted_text_path"])
        try:
            freed += path.stat().st_size
            path.unlink()
        except FileNotFoundError:
            pass
        db.clear_extracted_text(conn, row["document_id"])
    db.log_event(conn, "info", "cli", "prune", f"{len(rows)} text files pruned, {freed} bytes freed")
    conn.close()
    console.print(f"[green]Pruned {len(rows)} text files, {freed} bytes freed.[/]")


@app.command(name="export")
def export_cmd(
    config: str = CONFIG_OPTION,
    format: str = typer.Option("all", "--format", help="jsonl | json | csv | all"),
) -> None:
    """Export collected candidates to JSONL/JSON/CSV."""
    settings, conn = _open(config)
    fmt = format.lower()
    if fmt in ("jsonl", "all"):
        n = exporters.export_jsonl(conn, settings.resolve(settings.export.jsonl))
        console.print(f"[green]{n}[/] rows -> {settings.export.jsonl}")
    if fmt in ("json", "all"):
        n = exporters.export_json(conn, settings.resolve(settings.export.json_path))
        console.print(f"[green]{n}[/] rows -> {settings.export.json_path}")
    if fmt in ("csv", "all"):
        n = exporters.export_csv(conn, settings.resolve(settings.export.csv))
        console.print(f"[green]{n}[/] rows -> {settings.export.csv}")
    conn.close()


@app.command()
def failures(config: str = CONFIG_OPTION, limit: int = 50) -> None:
    """Inspect failed search/crawl jobs."""
    settings, conn = _open(config)
    t = Table(title="failed search_jobs")
    t.add_column("id"); t.add_column("provider"); t.add_column("state"); t.add_column("retries"); t.add_column("error")
    for r in conn.execute(
        "SELECT id, provider, state, retry_count, last_error FROM search_jobs "
        "WHERE state IN ('failed_retryable','failed_permanent') LIMIT ?", (limit,)
    ):
        t.add_row(r["id"][:10], r["provider"], r["state"], str(r["retry_count"]), (r["last_error"] or "")[:80])
    console.print(t)

    t = Table(title="failed crawl_jobs")
    t.add_column("id"); t.add_column("job_type"); t.add_column("state"); t.add_column("retries"); t.add_column("error")
    for r in conn.execute(
        "SELECT id, job_type, state, retry_count, last_error FROM crawl_jobs "
        "WHERE state IN ('failed_retryable','failed_permanent') LIMIT ?", (limit,)
    ):
        t.add_row(r["id"][:10], r["job_type"], r["state"], str(r["retry_count"]), (r["last_error"] or "")[:80])
    console.print(t)
    conn.close()


@app.command()
def retry(config: str = CONFIG_OPTION) -> None:
    """Requeue eligible failed_retryable jobs immediately."""
    settings, conn = _open(config)
    now = utcnow_iso()
    n1 = conn.execute(
        "UPDATE search_jobs SET state='pending', available_after=NULL, updated_at=? WHERE state='failed_retryable'",
        (now,),
    ).rowcount
    n2 = conn.execute(
        "UPDATE crawl_jobs SET state='pending', available_after=NULL, updated_at=? WHERE state='failed_retryable'",
        (now,),
    ).rowcount
    conn.close()
    console.print(f"[green]Requeued[/] {n1} search jobs, {n2} crawl jobs.")


@app.command()
def stats(config: str = CONFIG_OPTION) -> None:
    """Database statistics (alias of `status`)."""
    status(config)


@app.command()
def web(
    config: str = CONFIG_OPTION,
    host: str = typer.Option("127.0.0.1", help="Bind address. Keep this on localhost -- there is no auth."),
    port: int = typer.Option(8765, help="Port to serve on."),
) -> None:
    """Browse discovered sources in a local web viewer (filter/sort/search,
    inspect LLM scores + provenance, mark include/maybe/exclude). Safe to
    run alongside `litcrawl run` -- reads the live DB, only ever writes
    works.manual_decision."""
    try:
        import uvicorn
    except ImportError:
        console.print(
            "[red]The web viewer needs the 'web' extra:[/] pip install -e \".[web]\""
        )
        raise typer.Exit(1)
    from .webapp import create_app

    settings = load_settings(config)
    setup_logging(settings.resolve("logs"))
    app_instance = create_app(settings)
    console.print(f"[green]Serving at[/] http://{host}:{port}")
    uvicorn.run(app_instance, host=host, port=port, log_level="warning")


if __name__ == "__main__":
    app()
