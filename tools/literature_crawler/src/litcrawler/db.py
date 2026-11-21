"""SQLite access layer: connection setup, migrations, atomic job claiming.

SQLite (WAL mode) is the source of truth. All writes that must be atomic with
respect to concurrent workers use single UPDATE ... RETURNING statements so
two workers can never claim the same job (see claim_search_job / claim_crawl_job).
"""
from __future__ import annotations

import json
import logging
import sqlite3
from pathlib import Path
from typing import Any, Iterable, NamedTuple, Optional

from ulid import ULID

from .models import utcnow_iso

MIGRATIONS_DIRNAME = "migrations"
_console_logger = logging.getLogger("litcrawler")
_LEVELS = {"debug": logging.DEBUG, "info": logging.INFO, "warning": logging.WARNING, "error": logging.ERROR}


def new_id() -> str:
    return str(ULID())


def _connect_raw(db_path: Path) -> sqlite3.Connection:
    db_path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(db_path), timeout=30.0, isolation_level=None)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL;")
    conn.execute("PRAGMA foreign_keys=ON;")
    conn.execute("PRAGMA synchronous=NORMAL;")
    conn.execute("PRAGMA busy_timeout=30000;")
    return conn


def find_migrations_dir(start: Path) -> Path:
    for candidate in [start, *start.parents]:
        d = candidate / MIGRATIONS_DIRNAME
        if d.is_dir():
            return d
    raise FileNotFoundError(f"Could not locate '{MIGRATIONS_DIRNAME}' directory above {start}")


def apply_migrations(conn: sqlite3.Connection, migrations_dir: Path) -> int:
    current = conn.execute("PRAGMA user_version;").fetchone()[0]
    files = sorted(migrations_dir.glob("*.sql"))
    applied = 0
    for f in files:
        version = int(f.name.split("_", 1)[0])
        if version <= current:
            continue
        sql = f.read_text(encoding="utf-8")
        conn.executescript(sql)
        conn.execute(f"PRAGMA user_version = {version};")
        applied += 1
    return applied


def connect(db_path: str | Path, migrations_dir: Optional[Path] = None) -> sqlite3.Connection:
    db_path = Path(db_path)
    conn = _connect_raw(db_path)
    m_dir = migrations_dir or find_migrations_dir(Path(__file__).resolve())
    apply_migrations(conn, m_dir)
    reset_stale_running_jobs(conn)
    return conn


def reset_stale_running_jobs(conn: sqlite3.Connection) -> None:
    """On startup, any job left in 'running' state belongs to a dead process."""
    now = utcnow_iso()
    conn.execute(
        "UPDATE search_jobs SET state='pending', updated_at=? WHERE state='running'", (now,)
    )
    conn.execute(
        "UPDATE crawl_jobs SET state='pending', updated_at=? WHERE state='running'", (now,)
    )


def log_event(
    conn: sqlite3.Connection,
    level: str,
    component: str,
    event_type: str,
    message: str,
    context: Optional[dict[str, Any]] = None,
) -> None:
    conn.execute(
        "INSERT INTO events (timestamp, level, component, event_type, message, context_json) "
        "VALUES (?,?,?,?,?,?)",
        (
            utcnow_iso(),
            level,
            component,
            event_type,
            message,
            json.dumps(context) if context is not None else None,
        ),
    )
    _console_logger.log(_LEVELS.get(level, logging.INFO), "[%s] %s", component, message)


# ---------------------------------------------------------------------------
# search_queries / search_jobs
# ---------------------------------------------------------------------------


def upsert_search_query(
    conn: sqlite3.Connection, query_text: str, query_family: str, language: str, priority: int
) -> str:
    row = conn.execute(
        "SELECT id FROM search_queries WHERE query_text=? AND language=?",
        (query_text, language),
    ).fetchone()
    if row:
        return row["id"]
    qid = new_id()
    conn.execute(
        "INSERT INTO search_queries (id, query_text, query_family, language, priority, created_at) "
        "VALUES (?,?,?,?,?,?)",
        (qid, query_text, query_family, language, priority, utcnow_iso()),
    )
    return qid


def ensure_search_job(conn: sqlite3.Connection, query_id: str, provider: str) -> str:
    row = conn.execute(
        "SELECT id FROM search_jobs WHERE query_id=? AND provider=?", (query_id, provider)
    ).fetchone()
    if row:
        return row["id"]
    jid = new_id()
    now = utcnow_iso()
    conn.execute(
        "INSERT INTO search_jobs (id, query_id, provider, state, updated_at) "
        "VALUES (?,?,?, 'pending', ?)",
        (jid, query_id, provider, now),
    )
    return jid


def claim_search_job(conn: sqlite3.Connection, providers: Iterable[str]) -> Optional[sqlite3.Row]:
    now = utcnow_iso()
    placeholders = ",".join("?" for _ in providers)
    providers = list(providers)
    if not providers:
        return None
    row = conn.execute(
        f"""
        UPDATE search_jobs
        SET state='running', started_at=?, updated_at=?
        WHERE id = (
            SELECT sj.id FROM search_jobs sj
            JOIN search_queries sq ON sq.id = sj.query_id
            WHERE sj.state='pending'
              AND sj.provider IN ({placeholders})
              AND (sj.available_after IS NULL OR sj.available_after <= ?)
            ORDER BY sq.priority DESC, sj.updated_at ASC
            LIMIT 1
        )
        RETURNING id, query_id, provider, page_or_cursor, results_seen, results_added, retry_count
        """,
        (now, now, *providers, now),
    ).fetchone()
    if row:
        q = conn.execute(
            "SELECT query_text, query_family, language FROM search_queries WHERE id=?",
            (row["query_id"],),
        ).fetchone()
        merged = dict(row)
        merged.update(dict(q))
        return merged
    return None


def complete_search_job(
    conn: sqlite3.Connection,
    job_id: str,
    *,
    results_seen_delta: int,
    results_added_delta: int,
    next_cursor: Optional[str],
    has_more: bool,
) -> None:
    now = utcnow_iso()
    if has_more:
        conn.execute(
            "UPDATE search_jobs SET state='pending', page_or_cursor=?, "
            "results_seen=results_seen+?, results_added=results_added+?, updated_at=? WHERE id=?",
            (next_cursor, results_seen_delta, results_added_delta, now, job_id),
        )
    else:
        conn.execute(
            "UPDATE search_jobs SET state='completed', page_or_cursor=?, "
            "results_seen=results_seen+?, results_added=results_added+?, updated_at=?, completed_at=? "
            "WHERE id=?",
            (next_cursor, results_seen_delta, results_added_delta, now, now, job_id),
        )


def fail_search_job(
    conn: sqlite3.Connection, job_id: str, error: str, *, permanent: bool, available_after: Optional[str]
) -> None:
    now = utcnow_iso()
    state = "failed_permanent" if permanent else "failed_retryable"
    conn.execute(
        "UPDATE search_jobs SET state=?, last_error=?, retry_count=retry_count+1, "
        "available_after=?, updated_at=? WHERE id=?",
        (state, error[:2000], available_after, now, job_id),
    )


def requeue_retryable_search_jobs(conn: sqlite3.Connection) -> int:
    now = utcnow_iso()
    cur = conn.execute(
        "UPDATE search_jobs SET state='pending', updated_at=? "
        "WHERE state='failed_retryable' AND (available_after IS NULL OR available_after <= ?)",
        (now, now),
    )
    return cur.rowcount


# ---------------------------------------------------------------------------
# crawl_jobs (enrich / backward / forward / fetch_document / extract_text / score)
# ---------------------------------------------------------------------------


def ensure_crawl_job(
    conn: sqlite3.Connection,
    work_id: str,
    job_type: str,
    provider: Optional[str],
    priority: int = 0,
) -> str:
    row = conn.execute(
        "SELECT id FROM crawl_jobs WHERE work_id=? AND job_type=? AND provider IS ?",
        (work_id, job_type, provider),
    ).fetchone()
    if row:
        return row["id"]
    cid = new_id()
    now = utcnow_iso()
    conn.execute(
        "INSERT INTO crawl_jobs (id, work_id, job_type, provider, state, priority, created_at, updated_at) "
        "VALUES (?,?,?,?, 'pending', ?, ?, ?)",
        (cid, work_id, job_type, provider, priority, now, now),
    )
    return cid


def reset_crawl_jobs_to_pending(conn: sqlite3.Connection, job_type: str) -> int:
    """Force-requeue jobs regardless of current state (e.g. `enrich
    --refresh`). Unlike ensure_crawl_job, this acts on existing rows rather
    than being an idempotent insert-if-missing."""
    now = utcnow_iso()
    cur = conn.execute(
        "UPDATE crawl_jobs SET state='pending', retry_count=0, last_error=NULL, "
        "available_after=NULL, updated_at=? WHERE job_type=? AND state != 'running'",
        (now, job_type),
    )
    return cur.rowcount


def claim_crawl_job(conn: sqlite3.Connection, job_types: Iterable[str]) -> Optional[sqlite3.Row]:
    job_types = list(job_types)
    if not job_types:
        return None
    now = utcnow_iso()
    placeholders = ",".join("?" for _ in job_types)
    row = conn.execute(
        f"""
        UPDATE crawl_jobs
        SET state='running', updated_at=?
        WHERE id = (
            SELECT id FROM crawl_jobs cj
            WHERE state='pending'
              AND job_type IN ({placeholders})
              AND (available_after IS NULL OR available_after <= ?)
              -- a work is not scored until its document is fetched and read, or the score
              -- would come from the snippet alone and could never be redone for that version
              AND NOT (
                  cj.job_type = 'score' AND EXISTS (
                      SELECT 1 FROM crawl_jobs d
                      WHERE d.work_id = cj.work_id
                        AND d.job_type IN ('fetch_document', 'extract_text')
                        AND d.state IN ('pending', 'running', 'failed_retryable')
                  )
              )
            ORDER BY priority DESC, updated_at ASC
            LIMIT 1
        )
        RETURNING id, work_id, job_type, provider, cursor, retry_count
        """,
        (now, *job_types, now),
    ).fetchone()
    return dict(row) if row else None


def complete_crawl_job(conn: sqlite3.Connection, job_id: str) -> None:
    now = utcnow_iso()
    conn.execute(
        "UPDATE crawl_jobs SET state='completed', updated_at=? WHERE id=?", (now, job_id)
    )


def fail_crawl_job(
    conn: sqlite3.Connection, job_id: str, error: str, *, permanent: bool, available_after: Optional[str]
) -> None:
    now = utcnow_iso()
    state = "failed_permanent" if permanent else "failed_retryable"
    conn.execute(
        "UPDATE crawl_jobs SET state=?, last_error=?, retry_count=retry_count+1, "
        "available_after=?, updated_at=? WHERE id=?",
        (state, error[:2000], available_after, now, job_id),
    )


def requeue_retryable_crawl_jobs(conn: sqlite3.Connection) -> int:
    now = utcnow_iso()
    cur = conn.execute(
        "UPDATE crawl_jobs SET state='pending', updated_at=? "
        "WHERE state='failed_retryable' AND (available_after IS NULL OR available_after <= ?)",
        (now, now),
    )
    return cur.rowcount


# ---------------------------------------------------------------------------
# provider_cooldowns (browser adapters: CAPTCHA/challenge detection, plan 4.2/11)
# ---------------------------------------------------------------------------


def set_provider_cooldown(conn: sqlite3.Connection, provider: str, hours: float, reason: str) -> None:
    from datetime import datetime, timedelta, timezone

    blocked_until = (datetime.now(timezone.utc) + timedelta(hours=hours)).strftime("%Y-%m-%dT%H:%M:%SZ")
    now = utcnow_iso()
    conn.execute(
        "INSERT INTO provider_cooldowns (provider, blocked_until, reason, updated_at) VALUES (?,?,?,?) "
        "ON CONFLICT(provider) DO UPDATE SET blocked_until=excluded.blocked_until, "
        "reason=excluded.reason, updated_at=excluded.updated_at",
        (provider, blocked_until, reason, now),
    )


def active_cooldown_providers(conn: sqlite3.Connection) -> set[str]:
    now = utcnow_iso()
    rows = conn.execute(
        "SELECT provider FROM provider_cooldowns WHERE blocked_until > ?", (now,)
    ).fetchall()
    return {r["provider"] for r in rows}


# ---------------------------------------------------------------------------
# documents (Phase 5: fetch + extract text, plan section 15)
# ---------------------------------------------------------------------------


def ensure_document(conn: sqlite3.Connection, work_id: str) -> str:
    row = conn.execute("SELECT id FROM documents WHERE work_id=?", (work_id,)).fetchone()
    if row:
        return row["id"]
    doc_id = new_id()
    now = utcnow_iso()
    conn.execute(
        "INSERT INTO documents (id, work_id, text_extraction_status, created_at, updated_at) "
        "VALUES (?,?, 'pending', ?, ?)",
        (doc_id, work_id, now, now),
    )
    return doc_id


def get_document_by_work(conn: sqlite3.Connection, work_id: str) -> Optional[sqlite3.Row]:
    return conn.execute("SELECT * FROM documents WHERE work_id=?", (work_id,)).fetchone()


def mark_document_fetched(
    conn: sqlite3.Connection, doc_id: str, *, file_path: str, sha256: str, mime_type: str
) -> None:
    conn.execute(
        "UPDATE documents SET file_path=?, sha256=?, mime_type=?, text_extraction_status='pending', "
        "updated_at=? WHERE id=?",
        (file_path, sha256, mime_type, utcnow_iso(), doc_id),
    )


def mark_document_fetch_failed(conn: sqlite3.Connection, doc_id: str, reason: str) -> None:
    conn.execute(
        "UPDATE documents SET text_extraction_status=?, updated_at=? WHERE id=?",
        (f"fetch_failed:{reason[:80]}", utcnow_iso(), doc_id),
    )


def mark_document_extracted(conn: sqlite3.Connection, doc_id: str, extracted_text_path: str) -> None:
    conn.execute(
        "UPDATE documents SET extracted_text_path=?, text_extraction_status='done', updated_at=? WHERE id=?",
        (extracted_text_path, utcnow_iso(), doc_id),
    )


def mark_document_extraction_failed(conn: sqlite3.Connection, doc_id: str, reason: str) -> None:
    conn.execute(
        "UPDATE documents SET text_extraction_status=?, updated_at=? WHERE id=?",
        (f"extract_failed:{reason[:80]}", utcnow_iso(), doc_id),
    )


def prunable_documents(
    conn: sqlite3.Connection, *, model_name: str, system_prompt_version: str, top_n: int
) -> list[sqlite3.Row]:
    """Documents whose extracted text may go (`litcrawl prune`): the work has its
    current-version pass-1 (topic_fit) score AND is either outside the current
    top `top_n` by that score or already has its pass-2 (research_value) score."""
    return conn.execute(
        """
        SELECT d.id AS document_id, d.work_id, d.extracted_text_path
        FROM documents d
        WHERE d.extracted_text_path IS NOT NULL
          AND EXISTS (
              SELECT 1 FROM llm_scores s WHERE s.work_id = d.work_id AND s.axis = 'topic_fit'
                AND s.model_name = ?1 AND s.system_prompt_version = ?2
          )
          AND (
              EXISTS (
                  SELECT 1 FROM llm_scores s WHERE s.work_id = d.work_id AND s.axis = 'research_value'
                    AND s.model_name = ?1 AND s.system_prompt_version = ?2
              )
              OR d.work_id NOT IN (
                  SELECT work_id FROM llm_scores
                  WHERE axis = 'topic_fit' AND model_name = ?1 AND system_prompt_version = ?2
                  GROUP BY work_id ORDER BY MAX(normalized_score) DESC, work_id LIMIT ?3
              )
          )
        """,
        (model_name, system_prompt_version, top_n),
    ).fetchall()


def clear_extracted_text(conn: sqlite3.Connection, doc_id: str) -> None:
    """Forget the text file only; status stays 'done' so nothing is refetched."""
    conn.execute(
        "UPDATE documents SET extracted_text_path=NULL, updated_at=? WHERE id=?", (utcnow_iso(), doc_id)
    )


def count_fetched_documents(conn: sqlite3.Connection) -> int:
    return conn.execute(
        "SELECT COUNT(*) FROM documents WHERE file_path IS NOT NULL"
    ).fetchone()[0]


# ---------------------------------------------------------------------------
# llm_scores (Phase 6: local-LLM 0-100 thesis-usefulness scoring, plan 16-18)
#
# Two-tier since v2: 'topic_fit' is the mandatory axis that runs on every
# eligible work and is the only one that updates works.llm_relevance_score
# (the primary sort key). 'research_value' is optional, deliberately only
# ever scored for the current top-N by topic_fit (see llm_score.py /
# cli.py `score --tier2`) -- it never touches the primary sort key.
# ---------------------------------------------------------------------------


def has_llm_score(
    conn: sqlite3.Connection, work_id: str, model_name: str, system_prompt_version: str, axis: str = "topic_fit"
) -> bool:
    row = conn.execute(
        "SELECT 1 FROM llm_scores WHERE work_id=? AND model_name=? AND system_prompt_version=? AND axis=?",
        (work_id, model_name, system_prompt_version, axis),
    ).fetchone()
    return row is not None


def count_scored_works(
    conn: sqlite3.Connection, model_name: str, system_prompt_version: str, axis: str = "topic_fit"
) -> int:
    return conn.execute(
        "SELECT COUNT(DISTINCT work_id) FROM llm_scores WHERE model_name=? AND system_prompt_version=? AND axis=?",
        (model_name, system_prompt_version, axis),
    ).fetchone()[0]


def insert_llm_score(
    conn: sqlite3.Connection,
    *,
    work_id: str,
    model_name: str,
    system_prompt_version: str,
    inference_params_json: str,
    scoring_input_hash: str,
    score: float,
    subscores_json: str,
    classification: str,
    raw_output_json: str,
    axis: str = "topic_fit",
    normalized_score: Optional[float] = None,
) -> str:
    """Never overwrites a prior score row -- each (model, prompt version,
    axis) is its own permanent record, per the plan's versioning requirement.

    `score` keeps the rubric's own raw point total (audit/original meaning);
    `normalized_score` is the same result rescaled to a common 0-100 so
    values are comparable across rubric versions with different maxima --
    caught live: topic_fit v1 summed to 100, v2 to 80, and the primary sort
    key was comparing those raw numbers directly (a v1 73 and a v2 73 are
    73% vs 91% of their own rubric, not equal). Defaults to `score` when the
    caller doesn't have a rescaled value (i.e. an axis that's already 0-100
    by construction).

    Only 'topic_fit' rows update works.llm_relevance_score/llm_score_version
    -- that column is the primary sort key across all ~4.6k works, and a
    tier2 'research_value' score (scored for a tiny top-N subset) must never
    clobber it. It's set to `normalized_score`, not `score`, since it's
    compared across versions everywhere it's read (web viewer sort, tier2
    selection, exports).
    """
    if normalized_score is None:
        normalized_score = score
    score_id = new_id()
    conn.execute(
        "INSERT INTO llm_scores (id, work_id, model_name, system_prompt_version, inference_params_json, "
        "scoring_input_hash, score, subscores_json, classification, raw_output_json, axis, normalized_score, created_at) "
        "VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)",
        (
            score_id, work_id, model_name, system_prompt_version, inference_params_json,
            scoring_input_hash, score, subscores_json, classification, raw_output_json, axis,
            normalized_score, utcnow_iso(),
        ),
    )
    if axis == "topic_fit":
        conn.execute(
            "UPDATE works SET llm_relevance_score=?, llm_score_version=?, updated_at=? WHERE id=?",
            (normalized_score, f"{model_name}@{system_prompt_version}", utcnow_iso(), work_id),
        )
    return score_id


def backfill_normalized_scores(conn: sqlite3.Connection) -> int:
    """One-time (but safe to rerun -- fully idempotent) correction for
    llm_scores rows written before normalized_score existed, and for any
    future rubric-max change that needs the same treatment. Recomputes
    normalized_score for every row from its own (model, version, axis), then
    refreshes works.llm_relevance_score from each work's latest topic_fit
    row. Returns the number of llm_scores rows updated.

    Deferred import to avoid a circular import (llm_score.py imports this
    module at module load time)."""
    from .llm_score import research_value_max_for_version, topic_fit_max_for_version

    rows = conn.execute("SELECT id, axis, system_prompt_version, score FROM llm_scores").fetchall()
    updated = 0
    for r in rows:
        max_for_axis = (
            topic_fit_max_for_version(r["system_prompt_version"]) if r["axis"] == "topic_fit"
            else research_value_max_for_version(r["system_prompt_version"])
        )
        normalized = round(r["score"] / max_for_axis * 100, 2) if max_for_axis else r["score"]
        conn.execute("UPDATE llm_scores SET normalized_score=? WHERE id=?", (normalized, r["id"]))
        updated += 1

    works_updated = conn.execute(
        """
        UPDATE works SET llm_relevance_score = (
            SELECT s.normalized_score FROM llm_scores s
            WHERE s.work_id = works.id AND s.axis='topic_fit'
            ORDER BY s.created_at DESC LIMIT 1
        )
        WHERE EXISTS (SELECT 1 FROM llm_scores s WHERE s.work_id = works.id AND s.axis='topic_fit')
        """
    ).rowcount
    log_event(
        conn, "info", "db", "backfill_normalized_scores",
        f"{updated} llm_scores rows, {works_updated} works.llm_relevance_score refreshed",
    )
    return updated


def top_works_missing_axis(
    conn: sqlite3.Connection,
    *,
    axis: str,
    model_name: str,
    system_prompt_version: str,
    limit: int,
) -> list[sqlite3.Row]:
    """Current top-N works by llm_relevance_score (== the topic_fit score)
    that don't yet have an `axis` score at this (model, prompt_version) --
    the tier2 selection query. Re-running this after more topic_fit scores
    land naturally surfaces newly-risen candidates; already-scored works
    are never re-selected."""
    return conn.execute(
        """
        SELECT w.* FROM works w
        WHERE w.llm_relevance_score IS NOT NULL
          AND NOT EXISTS (
              SELECT 1 FROM llm_scores s
              WHERE s.work_id = w.id AND s.axis = ? AND s.model_name = ? AND s.system_prompt_version = ?
          )
        ORDER BY w.llm_relevance_score DESC
        LIMIT ?
        """,
        (axis, model_name, system_prompt_version, limit),
    ).fetchall()


class RescanResult(NamedTuple):
    new_jobs_queued: int
    eligible_total: int
    already_scored: int


def queue_score_rescan(
    conn: sqlite3.Connection,
    *,
    model_name: str,
    system_prompt_version: str,
    always_score_priority_gte: float,
    maybe_score_priority_gte: float,
    max_scored_works: int,
) -> RescanResult:
    """`litcrawl score --rescan`'s job-queueing logic, split out from the CLI
    so it's directly unit-testable (no network/Ollama needed).

    ensure_crawl_job is idempotent -- calling it for a work that already has
    a 'score' crawl_job just returns that row untouched, whatever its state.
    So `eligible_total` (how many works qualify) is NOT how many jobs got
    newly created; it stays the same on every rerun regardless of progress.
    Diffing the crawl_jobs row count before/after is what actually tells you
    what happened this call.
    """
    eligible = conn.execute(
        "SELECT id, crawl_priority_score FROM works WHERE crawl_priority_score >= ?",
        (maybe_score_priority_gte,),
    ).fetchall()
    already_scored = count_scored_works(conn, model_name, system_prompt_version, axis="topic_fit")
    before_count = conn.execute("SELECT COUNT(*) FROM crawl_jobs WHERE job_type='score'").fetchone()[0]
    for r in eligible:
        if r["crawl_priority_score"] >= always_score_priority_gte or already_scored < max_scored_works:
            ensure_crawl_job(conn, r["id"], "score", None, priority=int(r["crawl_priority_score"] or 0))
    after_count = conn.execute("SELECT COUNT(*) FROM crawl_jobs WHERE job_type='score'").fetchone()[0]
    return RescanResult(
        new_jobs_queued=after_count - before_count, eligible_total=len(eligible), already_scored=already_scored
    )


# ---------------------------------------------------------------------------
# provider_raw
# ---------------------------------------------------------------------------


def store_provider_raw(
    conn: sqlite3.Connection, provider: str, entity_type: str, entity_key: str, payload: Any
) -> None:
    conn.execute(
        "INSERT INTO provider_raw (id, provider, entity_type, entity_key, retrieved_at, payload_json) "
        "VALUES (?,?,?,?,?,?)",
        (new_id(), provider, entity_type, entity_key, utcnow_iso(), json.dumps(payload)),
    )


# ---------------------------------------------------------------------------
# stats
# ---------------------------------------------------------------------------


def stats(conn: sqlite3.Connection) -> dict[str, Any]:
    def scalar(sql: str, params: tuple = ()) -> Any:
        return conn.execute(sql, params).fetchone()[0]

    def rows(sql: str, params: tuple = ()) -> list[sqlite3.Row]:
        return conn.execute(sql, params).fetchall()

    return {
        "works_total": scalar("SELECT COUNT(*) FROM works"),
        "works_by_source_type": {
            r["source_type"]: r["n"]
            for r in rows(
                "SELECT COALESCE(source_type,'unknown') AS source_type, COUNT(*) AS n "
                "FROM works GROUP BY source_type"
            )
        },
        "works_with_doi": scalar("SELECT COUNT(*) FROM works WHERE doi IS NOT NULL"),
        "works_with_abstract": scalar("SELECT COUNT(*) FROM works WHERE abstract IS NOT NULL"),
        "works_open_access": scalar("SELECT COUNT(*) FROM works WHERE is_open_access=1"),
        "search_jobs_by_state": {
            r["state"]: r["n"]
            for r in rows("SELECT state, COUNT(*) AS n FROM search_jobs GROUP BY state")
        },
        "crawl_jobs_by_state": {
            r["state"]: r["n"]
            for r in rows("SELECT state, COUNT(*) AS n FROM crawl_jobs GROUP BY state")
        },
        "citation_edges": scalar("SELECT COUNT(*) FROM citation_edges"),
        "discoveries_by_depth": {
            r["depth"]: r["n"]
            for r in rows("SELECT depth, COUNT(*) AS n FROM discoveries GROUP BY depth")
        },
        "top_providers_by_discoveries": [
            dict(r)
            for r in rows(
                "SELECT provider, COUNT(*) AS n FROM discoveries GROUP BY provider "
                "ORDER BY n DESC LIMIT 10"
            )
        ],
        "last_event_at": scalar("SELECT MAX(timestamp) FROM events"),
    }


# ---------------------------------------------------------------------------
# web viewer (browse/filter/sort works, set manual_decision -- plan section 27
# "Keep a manual_decision field such as include, maybe, exclude, plus reason")
# ---------------------------------------------------------------------------

_SORT_COLUMNS = {
    "priority": "crawl_priority_score",
    "llm_score": "llm_relevance_score",
    "year": "year",
    "citations": "citation_count",
    "discovered": "first_discovered_at",
    "title": "canonical_title",
}


def list_works(
    conn: sqlite3.Connection,
    *,
    query: Optional[str] = None,
    min_llm_score: Optional[float] = None,
    min_priority_score: Optional[float] = None,
    source_type: Optional[str] = None,
    decision: Optional[str] = None,
    sort: str = "priority",
    descending: bool = True,
    limit: int = 50,
    offset: int = 0,
) -> tuple[list[sqlite3.Row], int]:
    where = []
    params: list[Any] = []

    if query:
        where.append("(canonical_title LIKE ? OR original_title LIKE ? OR abstract LIKE ?)")
        like = f"%{query}%"
        params += [like, like, like]
    if min_llm_score is not None:
        where.append("llm_relevance_score >= ?")
        params.append(min_llm_score)
    if min_priority_score is not None:
        where.append("crawl_priority_score >= ?")
        params.append(min_priority_score)
    if source_type:
        where.append("source_type = ?")
        params.append(source_type)
    if decision == "unset":
        where.append("manual_decision IS NULL")
    elif decision:
        where.append("manual_decision = ?")
        params.append(decision)

    where_sql = f"WHERE {' AND '.join(where)}" if where else ""
    sort_col = _SORT_COLUMNS.get(sort, "crawl_priority_score")
    order_sql = f"ORDER BY {sort_col} {'DESC' if descending else 'ASC'} NULLS LAST"

    total = conn.execute(f"SELECT COUNT(*) FROM works {where_sql}", params).fetchone()[0]
    rows = conn.execute(
        f"SELECT * FROM works {where_sql} {order_sql} LIMIT ? OFFSET ?",
        (*params, limit, offset),
    ).fetchall()
    return rows, total


def get_work_detail(conn: sqlite3.Connection, work_id: str) -> Optional[dict[str, Any]]:
    work = conn.execute("SELECT * FROM works WHERE id=?", (work_id,)).fetchone()
    if work is None:
        return None

    authors = [
        r["full_name"]
        for r in conn.execute(
            "SELECT a.full_name FROM work_authors wa JOIN authors a ON a.id=wa.author_id "
            "WHERE wa.work_id=? ORDER BY wa.author_order",
            (work_id,),
        )
    ]
    identifiers = {
        r["scheme"]: r["value"]
        for r in conn.execute(
            "SELECT scheme, value FROM identifiers WHERE work_id=? AND scheme != 'fingerprint'", (work_id,)
        )
    }
    urls = [dict(r) for r in conn.execute(
        "SELECT url, canonical_url, url_type, provider FROM urls WHERE work_id=? ORDER BY first_seen_at", (work_id,)
    )]
    discoveries = [dict(r) for r in conn.execute(
        "SELECT discovery_method, provider, depth, discovered_at, parent_work_id FROM discoveries "
        "WHERE work_id=? ORDER BY discovered_at", (work_id,)
    )]
    document = conn.execute("SELECT * FROM documents WHERE work_id=?", (work_id,)).fetchone()
    scores = [dict(r) for r in conn.execute(
        "SELECT model_name, system_prompt_version, score, normalized_score, subscores_json, classification, "
        "raw_output_json, axis, created_at FROM llm_scores WHERE work_id=? ORDER BY created_at DESC", (work_id,)
    )]

    return {
        "work": dict(work),
        "authors": authors,
        "identifiers": identifiers,
        "urls": urls,
        "discoveries": discoveries,
        "document": dict(document) if document else None,
        "llm_scores": scores,
    }


def set_manual_decision(conn: sqlite3.Connection, work_id: str, decision: Optional[str], reason: Optional[str]) -> bool:
    if decision is not None and decision not in ("include", "maybe", "exclude"):
        raise ValueError(f"invalid decision {decision!r}")
    cur = conn.execute(
        "UPDATE works SET manual_decision=?, manual_decision_reason=?, updated_at=? WHERE id=?",
        (decision, reason, utcnow_iso(), work_id),
    )
    return cur.rowcount > 0


def distinct_source_types(conn: sqlite3.Connection) -> list[str]:
    return [
        r["source_type"] for r in conn.execute(
            "SELECT DISTINCT source_type FROM works WHERE source_type IS NOT NULL ORDER BY source_type"
        )
    ]


def list_hand_evaluated_works(conn: sqlite3.Connection) -> list[sqlite3.Row]:
    """Every work with a manual_decision set (include/maybe/exclude), ordered
    include-first-then-maybe-then-exclude (not alphabetical -- 'exclude'
    would otherwise sort before 'include'), highest normalized topic_fit
    score first within each group. Backs the web viewer's handpicked Excel
    export."""
    return conn.execute(
        """
        SELECT * FROM works
        WHERE manual_decision IS NOT NULL
        ORDER BY
            CASE manual_decision WHEN 'include' THEN 0 WHEN 'maybe' THEN 1 WHEN 'exclude' THEN 2 ELSE 3 END,
            llm_relevance_score DESC
        """
    ).fetchall()


def get_latest_topic_fit_score(conn: sqlite3.Connection, work_id: str) -> Optional[sqlite3.Row]:
    return conn.execute(
        "SELECT model_name, system_prompt_version, score, normalized_score, classification, raw_output_json "
        "FROM llm_scores WHERE work_id=? AND axis='topic_fit' ORDER BY created_at DESC LIMIT 1",
        (work_id,),
    ).fetchone()
