"""Local read/browse/curate web viewer over the research DB.

Not part of the plan's original scope (plan section 2.2 explicitly excludes
a GUI from v1) -- added afterwards as a convenience for actually reviewing
what the crawler found. Deliberately a thin, separate FastAPI app rather
than woven into the scheduler: it's read-mostly (plus writing
works.manual_decision, which nothing else touches) and has no business
sharing the crawler's job-claiming connection.

Threading note: FastAPI runs sync `def` route handlers in a worker thread
pool. sqlite3 connections aren't safe to share across threads without care,
so this module opens ONE connection with check_same_thread=False at startup
and serializes all access to it through `_db_lock` -- correct and simple at
the scale of a local single-user tool, not something to over-engineer.
"""
from __future__ import annotations

import json
import sqlite3
import threading
from pathlib import Path
from typing import Optional

from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse, HTMLResponse, Response
from pydantic import BaseModel

from . import db, exporters, xlsx_export
from .config import Settings
from .models import utcnow_iso

_STATIC_DIR = Path(__file__).parent / "web_static"

_db_lock = threading.Lock()


class DecisionUpdate(BaseModel):
    decision: Optional[str] = None
    reason: Optional[str] = None


def create_app(settings: Settings) -> FastAPI:
    # Apply migrations / reset stale jobs exactly once at startup (normal
    # cold-start semantics) via the regular connect(), then keep a separate
    # long-lived raw connection for serving requests -- see module docstring
    # for why this must not re-run per request.
    db_path = settings.resolve(settings.db_path)
    bootstrap = db.connect(db_path)
    bootstrap.close()

    conn = sqlite3.connect(str(db_path), check_same_thread=False, isolation_level=None)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL;")
    conn.execute("PRAGMA foreign_keys=ON;")

    app = FastAPI(title="litcrawler viewer")

    def _row_to_summary(row: sqlite3.Row) -> dict:
        with _db_lock:
            authors = [
                r["full_name"]
                for r in conn.execute(
                    "SELECT a.full_name FROM work_authors wa JOIN authors a ON a.id=wa.author_id "
                    "WHERE wa.work_id=? ORDER BY wa.author_order LIMIT 3",
                    (row["id"],),
                )
            ]
        return {
            "id": row["id"],
            "title": row["canonical_title"] or row["original_title"] or "(untitled)",
            "authors": authors,
            "year": row["year"],
            "source_type": row["source_type"],
            "venue": row["venue"],
            "doi": row["doi"],
            "landing_url": row["landing_url"],
            "pdf_url": row["pdf_url"],
            "citation_count": row["citation_count"],
            "priority_score": row["crawl_priority_score"],
            "llm_score": row["llm_relevance_score"],
            "llm_score_version": row["llm_score_version"],
            "manual_decision": row["manual_decision"],
            "first_discovered_at": row["first_discovered_at"],
        }

    @app.get("/", response_class=HTMLResponse)
    def index() -> FileResponse:
        return FileResponse(_STATIC_DIR / "index.html")

    @app.get("/api/meta")
    def meta() -> dict:
        with _db_lock:
            source_types = db.distinct_source_types(conn)
            stats = db.stats(conn)
        return {"source_types": source_types, "stats": stats}

    @app.get("/api/works")
    def works(
        q: Optional[str] = None,
        min_llm_score: Optional[float] = None,
        min_priority_score: Optional[float] = None,
        source_type: Optional[str] = None,
        decision: Optional[str] = None,
        sort: str = "priority",
        dir: str = "desc",
        limit: int = 50,
        offset: int = 0,
    ) -> dict:
        limit = max(1, min(limit, 200))
        with _db_lock:
            rows, total = db.list_works(
                conn,
                query=q,
                min_llm_score=min_llm_score,
                min_priority_score=min_priority_score,
                source_type=source_type,
                decision=decision,
                sort=sort,
                descending=(dir != "asc"),
                limit=limit,
                offset=offset,
            )
        return {"total": total, "items": [_row_to_summary(r) for r in rows]}

    @app.get("/api/works/{work_id}")
    def work_detail(work_id: str) -> dict:
        with _db_lock:
            detail = db.get_work_detail(conn, work_id)
        if detail is None:
            raise HTTPException(status_code=404, detail="work not found")
        return detail

    @app.get("/api/export")
    def export_top(
        q: Optional[str] = None,
        min_llm_score: Optional[float] = None,
        min_priority_score: Optional[float] = None,
        source_type: Optional[str] = None,
        decision: Optional[str] = None,
        sort: str = "priority",
        dir: str = "desc",
        limit: int = 50,
    ) -> Response:
        """Downloads the top `limit` works matching the current filters, in
        the current sort order -- same shape as `litcrawl export`, just
        scoped to whatever the viewer is showing right now instead of the
        whole DB."""
        limit = max(1, min(limit, 2000))
        with _db_lock:
            rows, _total = db.list_works(
                conn,
                query=q,
                min_llm_score=min_llm_score,
                min_priority_score=min_priority_score,
                source_type=source_type,
                decision=decision,
                sort=sort,
                descending=(dir != "asc"),
                limit=limit,
                offset=0,
            )
            items = [exporters.work_to_dict(conn, r) for r in rows]
        payload = json.dumps(items, ensure_ascii=False, indent=2)
        return Response(
            content=payload,
            media_type="application/json",
            headers={"Content-Disposition": f'attachment; filename="litcrawler_top_{len(items)}.json"'},
        )

    @app.get("/api/export/reviewed.xlsx")
    def export_reviewed_xlsx() -> Response:
        """Excel workbook of every hand-evaluated work (include/maybe/exclude),
        grouped by decision, one block per work -- see xlsx_export.py."""
        with _db_lock:
            content = xlsx_export.build_reviewed_workbook(conn, generated_at=utcnow_iso())
        return Response(
            content=content,
            media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            headers={"Content-Disposition": 'attachment; filename="litcrawler_handpicked.xlsx"'},
        )

    @app.post("/api/works/{work_id}/decision")
    def set_decision(work_id: str, body: DecisionUpdate) -> dict:
        try:
            with _db_lock:
                found = db.set_manual_decision(conn, work_id, body.decision, body.reason)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        if not found:
            raise HTTPException(status_code=404, detail="work not found")
        return {"ok": True}

    return app
