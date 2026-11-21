"""Machine-readable exports: JSONL, JSON, CSV (plan section 14)."""
from __future__ import annotations

import csv
import json
import sqlite3
from pathlib import Path
from typing import Any

from .llm_score import topic_fit_max_for_version


def work_to_dict(conn: sqlite3.Connection, work: sqlite3.Row) -> dict[str, Any]:
    work_id = work["id"]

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
            "SELECT scheme, value FROM identifiers WHERE work_id=? AND scheme != 'fingerprint'",
            (work_id,),
        )
        if r["scheme"] != "fingerprint"
    }

    urls: dict[str, str] = {}
    for r in conn.execute(
        "SELECT url_type, canonical_url, url FROM urls WHERE work_id=? ORDER BY first_seen_at", (work_id,)
    ):
        urls.setdefault(r["url_type"], r["canonical_url"] or r["url"])

    methods = sorted({r["discovery_method"] for r in conn.execute(
        "SELECT DISTINCT discovery_method FROM discoveries WHERE work_id=?", (work_id,)
    )})
    providers = sorted({r["provider"] for r in conn.execute(
        "SELECT DISTINCT provider FROM discoveries WHERE work_id=?", (work_id,)
    )})
    queries = sorted({
        r["query_text"] for r in conn.execute(
            "SELECT DISTINCT sq.query_text FROM discoveries d "
            "JOIN search_queries sq ON sq.id = d.query_id WHERE d.work_id=?",
            (work_id,),
        )
    })
    parents = sorted({
        r["parent_work_id"] for r in conn.execute(
            "SELECT DISTINCT parent_work_id FROM discoveries WHERE work_id=? AND parent_work_id IS NOT NULL",
            (work_id,),
        )
    })
    min_depth_row = conn.execute(
        "SELECT MIN(depth) AS d, MIN(discovered_at) AS first_at FROM discoveries WHERE work_id=?", (work_id,)
    ).fetchone()

    backward_done = conn.execute(
        "SELECT state FROM crawl_jobs WHERE work_id=? AND job_type='backward' ORDER BY updated_at DESC LIMIT 1",
        (work_id,),
    ).fetchone()
    forward_done = conn.execute(
        "SELECT state FROM crawl_jobs WHERE work_id=? AND job_type='forward' ORDER BY updated_at DESC LIMIT 1",
        (work_id,),
    ).fetchone()

    return {
        "id": work_id,
        "title": work["canonical_title"] or work["original_title"],
        "authors": authors,
        "source_type": work["source_type"],
        "year": work["year"],
        "published_date": work["published_date"],
        "language": work["language"],
        "venue": work["venue"],
        "doi": work["doi"],
        "identifiers": identifiers,
        "urls": {
            "landing": urls.get("landing") or work["landing_url"],
            "pdf": urls.get("pdf") or work["pdf_url"],
        },
        "abstract": work["abstract"],
        "discovered": {
            "first_at": min_depth_row["first_at"] or work["first_discovered_at"],
            "methods": methods,
            "providers": providers,
            "queries": queries,
            "parents": parents,
            "minimum_depth": min_depth_row["d"] if min_depth_row["d"] is not None else 0,
        },
        "citation": {
            "citation_count": work["citation_count"],
            "reference_count": work["reference_count"],
        },
        "access": {
            "open_access": bool(work["is_open_access"]) if work["is_open_access"] is not None else None,
            "pdf_available": bool(urls.get("pdf") or work["pdf_url"]),
        },
        "crawl": {
            "priority_score": work["crawl_priority_score"],
            "metadata_status": work["status"],
            "backward_status": backward_done["state"] if backward_done else "not_started",
            "forward_status": forward_done["state"] if forward_done else "not_started",
        },
        "analysis": _llm_analysis(conn, work_id, work),
    }


def _llm_analysis(conn: sqlite3.Connection, work_id: str, work: sqlite3.Row) -> dict[str, Any]:
    # Two-tier scoring: 'topic_fit' is the mandatory axis behind
    # llm_relevance_score; 'research_value' only exists for the small top-N
    # subset ever run through `litcrawl score --tier2`. Pick each axis's
    # latest row explicitly rather than "latest row regardless of axis" --
    # a newer tier2 row must never get reported as if it were the topic_fit
    # breakdown.
    topic_fit = conn.execute(
        "SELECT score, system_prompt_version, subscores_json, classification, raw_output_json FROM llm_scores "
        "WHERE work_id=? AND axis='topic_fit' ORDER BY created_at DESC LIMIT 1",
        (work_id,),
    ).fetchone()
    research_value = conn.execute(
        "SELECT subscores_json, raw_output_json FROM llm_scores "
        "WHERE work_id=? AND axis='research_value' ORDER BY created_at DESC LIMIT 1",
        (work_id,),
    ).fetchone()

    why_useful = None
    classification = None
    subscores = None
    raw_score = None
    raw_score_max = None
    if topic_fit:
        classification = topic_fit["classification"]
        subscores = json.loads(topic_fit["subscores_json"]) if topic_fit["subscores_json"] else None
        raw_score = topic_fit["score"]
        raw_score_max = topic_fit_max_for_version(topic_fit["system_prompt_version"])
        try:
            why_useful = json.loads(topic_fit["raw_output_json"]).get("why_useful")
        except (json.JSONDecodeError, AttributeError):
            why_useful = None

    research_value_block = None
    if research_value:
        try:
            raw = json.loads(research_value["raw_output_json"])
        except json.JSONDecodeError:
            raw = {}
        research_value_block = {
            "subscores": json.loads(research_value["subscores_json"]) if research_value["subscores_json"] else None,
            "reusable_elements": raw.get("reusable_elements"),
            "quality_flags": raw.get("quality_flags"),
        }

    return {
        "summary": None,
        # llm_relevance_score is normalized 0-100, comparable across rubric
        # versions with different point totals -- this is the sort/rank
        # key everywhere. llm_relevance_score_raw/_max are the original
        # rubric-scale values (e.g. 63/80) for audit/context; llm_subscores
        # below is on that same raw scale, not the normalized one.
        "llm_relevance_score": work["llm_relevance_score"],
        "llm_relevance_score_raw": raw_score,
        "llm_relevance_score_max": raw_score_max,
        "llm_score_version": work["llm_score_version"],
        "llm_classification": classification,
        "llm_subscores": subscores,
        "llm_reason": why_useful,
        "research_value": research_value_block,
    }


def iter_export_rows(conn: sqlite3.Connection):
    for work in conn.execute("SELECT * FROM works ORDER BY id"):
        yield work_to_dict(conn, work)


def export_jsonl(conn: sqlite3.Connection, path: Path) -> int:
    path.parent.mkdir(parents=True, exist_ok=True)
    n = 0
    with path.open("w", encoding="utf-8") as f:
        for row in iter_export_rows(conn):
            f.write(json.dumps(row, ensure_ascii=False) + "\n")
            n += 1
    return n


def export_json(conn: sqlite3.Connection, path: Path) -> int:
    path.parent.mkdir(parents=True, exist_ok=True)
    rows = list(iter_export_rows(conn))
    with path.open("w", encoding="utf-8") as f:
        json.dump(rows, f, ensure_ascii=False, indent=2)
    return len(rows)


_FORMULA_START = ("=", "+", "-", "@", "\t", "\r")


def csv_safe(value: Any) -> Any:
    """Crawled titles/URLs are untrusted: a leading `=`/`+`/`-`/`@`/tab/CR would be a formula in Excel."""
    if isinstance(value, str) and value.startswith(_FORMULA_START):
        return "'" + value
    return value


def export_csv(conn: sqlite3.Connection, path: Path) -> int:
    path.parent.mkdir(parents=True, exist_ok=True)
    fields = [
        "id", "title", "year", "source_type", "doi", "landing_url", "pdf_url",
        "priority_score", "citation_count", "discovery_methods",
    ]
    n = 0
    with path.open("w", encoding="utf-8", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=fields)
        writer.writeheader()
        for row in iter_export_rows(conn):
            writer.writerow({k: csv_safe(v) for k, v in {
                "id": row["id"],
                "title": row["title"],
                "year": row["year"],
                "source_type": row["source_type"],
                "doi": row["doi"],
                "landing_url": row["urls"]["landing"],
                "pdf_url": row["urls"]["pdf"],
                "priority_score": row["crawl"]["priority_score"],
                "citation_count": row["citation"]["citation_count"],
                "discovery_methods": ";".join(row["discovered"]["methods"]),
            }.items()})
            n += 1
    return n
