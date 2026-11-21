"""Local web viewer (browse/filter/sort works, set manual_decision).
Not part of the original plan scope -- added afterwards; see webapp.py."""
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from litcrawler import db
from litcrawler.config import Settings
from litcrawler.dedupe import upsert_work
from litcrawler.models import CandidateWork, utcnow_iso
from litcrawler.webapp import create_app

MIGRATIONS_DIR = Path(__file__).resolve().parents[1] / "migrations"


@pytest.fixture
def app_and_conn(tmp_path):
    settings = Settings()
    settings.config_dir = tmp_path
    settings.db_path = "research.db"

    # seed via the normal migrated connection, same as the real CLI would
    seed_conn = db.connect(tmp_path / "research.db", migrations_dir=MIGRATIONS_DIR)
    high = CandidateWork(title="LLMs for Requirements Engineering", abstract="high relevance", year=2024, provider="test")
    low = CandidateWork(title="Unrelated Gardening Tips", abstract="not relevant", year=2010, provider="test")
    high_id, _ = upsert_work(seed_conn, high)
    low_id, _ = upsert_work(seed_conn, low)
    seed_conn.execute("UPDATE works SET crawl_priority_score=85, source_type='article' WHERE id=?", (high_id,))
    seed_conn.execute("UPDATE works SET crawl_priority_score=5, source_type='blog' WHERE id=?", (low_id,))
    seed_conn.execute(
        "INSERT INTO discoveries (id, work_id, discovery_method, provider, depth, discovered_at) VALUES (?,?,?,?,?,?)",
        (db.new_id(), high_id, "search", "openalex", 0, utcnow_iso()),
    )
    seed_conn.close()

    app = create_app(settings)
    return app, high_id, low_id


@pytest.fixture
def client(app_and_conn):
    app, high_id, low_id = app_and_conn
    return TestClient(app), high_id, low_id


def test_index_serves_html(client):
    c, _, _ = client
    r = c.get("/")
    assert r.status_code == 200
    assert "litcrawler viewer" in r.text


def test_meta_lists_source_types_and_stats(client):
    c, _, _ = client
    r = c.get("/api/meta")
    assert r.status_code == 200
    data = r.json()
    assert set(data["source_types"]) == {"article", "blog"}
    assert data["stats"]["works_total"] == 2


def test_works_list_sorted_by_priority_desc_by_default(client):
    c, high_id, low_id = client
    r = c.get("/api/works")
    data = r.json()
    assert data["total"] == 2
    assert [w["id"] for w in data["items"]] == [high_id, low_id]


def test_works_filter_by_min_priority_score(client):
    c, high_id, low_id = client
    r = c.get("/api/works", params={"min_priority_score": 50})
    data = r.json()
    assert data["total"] == 1
    assert data["items"][0]["id"] == high_id


def test_works_search_by_title(client):
    c, high_id, low_id = client
    r = c.get("/api/works", params={"q": "Gardening"})
    data = r.json()
    assert data["total"] == 1
    assert data["items"][0]["id"] == low_id


def test_works_pagination(client):
    c, _, _ = client
    r = c.get("/api/works", params={"limit": 1, "offset": 1})
    data = r.json()
    assert data["total"] == 2
    assert len(data["items"]) == 1


def test_work_detail_includes_provenance(client):
    c, high_id, _ = client
    r = c.get(f"/api/works/{high_id}")
    assert r.status_code == 200
    data = r.json()
    assert data["work"]["id"] == high_id
    assert len(data["discoveries"]) == 1
    assert data["discoveries"][0]["provider"] == "openalex"


def test_work_detail_404_for_unknown_id(client):
    c, _, _ = client
    r = c.get("/api/works/does-not-exist")
    assert r.status_code == 404


def test_set_and_clear_manual_decision(client):
    c, high_id, _ = client
    r = c.post(f"/api/works/{high_id}/decision", json={"decision": "include", "reason": "core evidence"})
    assert r.status_code == 200

    detail = c.get(f"/api/works/{high_id}").json()
    assert detail["work"]["manual_decision"] == "include"
    assert detail["work"]["manual_decision_reason"] == "core evidence"

    r2 = c.post(f"/api/works/{high_id}/decision", json={"decision": None, "reason": None})
    assert r2.status_code == 200
    detail2 = c.get(f"/api/works/{high_id}").json()
    assert detail2["work"]["manual_decision"] is None


def test_set_manual_decision_rejects_invalid_value(client):
    c, high_id, _ = client
    r = c.post(f"/api/works/{high_id}/decision", json={"decision": "definitely-yes"})
    assert r.status_code == 400


def test_set_manual_decision_404_for_unknown_id(client):
    c, _, _ = client
    r = c.post("/api/works/does-not-exist/decision", json={"decision": "include"})
    assert r.status_code == 404


def test_decision_filter_unset_vs_include(client):
    c, high_id, low_id = client
    c.post(f"/api/works/{high_id}/decision", json={"decision": "include"})

    r_included = c.get("/api/works", params={"decision": "include"})
    assert [w["id"] for w in r_included.json()["items"]] == [high_id]

    r_unset = c.get("/api/works", params={"decision": "unset"})
    assert [w["id"] for w in r_unset.json()["items"]] == [low_id]


def test_export_downloads_top_n_sorted_by_current_view(client):
    c, high_id, low_id = client
    r = c.get("/api/export", params={"limit": 1})
    assert r.status_code == 200
    assert r.headers["content-type"].startswith("application/json")
    assert "attachment" in r.headers["content-disposition"]

    items = r.json()
    assert len(items) == 1
    assert items[0]["id"] == high_id  # top-1 by default sort (priority desc)


def test_export_respects_filters_and_full_limit(client):
    c, high_id, low_id = client
    r = c.get("/api/export", params={"limit": 50})
    items = r.json()
    assert [w["id"] for w in items] == [high_id, low_id]  # priority desc, both included

    r_filtered = c.get("/api/export", params={"limit": 50, "min_priority_score": 50})
    items_filtered = r_filtered.json()
    assert [w["id"] for w in items_filtered] == [high_id]


def test_export_decision_include_returns_only_included_works(client):
    """Backs the web viewer's "Download included (JSON)" button -- same
    endpoint as top-N export, just filtered to decision=include."""
    c, high_id, low_id = client
    c.post(f"/api/works/{low_id}/decision", json={"decision": "include", "reason": "actually relevant"})

    r = c.get("/api/export", params={"decision": "include", "limit": 2000})
    items = r.json()
    assert [w["id"] for w in items] == [low_id]  # only the one marked include, regardless of priority

    r_none = c.get("/api/export", params={"decision": "exclude", "limit": 2000})
    assert r_none.json() == []


def test_export_uses_same_row_shape_as_cli_export(client):
    c, high_id, _ = client
    r = c.get("/api/export", params={"limit": 1})
    row = r.json()[0]
    # same shape as litcrawl export's JSON (exporters.work_to_dict) --
    # discovery provenance and analysis block included, not just the
    # table-row summary
    assert "discovered" in row
    assert "analysis" in row
    assert row["discovered"]["providers"] == ["openalex"]


def test_export_clamps_limit_to_reasonable_bounds(client):
    c, _, _ = client
    r = c.get("/api/export", params={"limit": 999999})
    assert r.status_code == 200  # clamped server-side, not rejected
    r2 = c.get("/api/export", params={"limit": 0})
    assert r2.status_code == 200
    assert len(r2.json()) == 1  # clamped up to at least 1


def test_export_reviewed_xlsx_returns_a_real_workbook(client):
    """Full detail is covered by test_xlsx_export.py's direct tests of
    build_reviewed_workbook -- this just pins the HTTP contract (content
    type, download headers, and that it's actually a parseable workbook)."""
    from io import BytesIO

    from openpyxl import load_workbook

    c, high_id, _ = client
    c.post(f"/api/works/{high_id}/decision", json={"decision": "include"})

    r = c.get("/api/export/reviewed.xlsx")
    assert r.status_code == 200
    assert r.headers["content-type"] == "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    assert "litcrawler_handpicked.xlsx" in r.headers["content-disposition"]

    wb = load_workbook(BytesIO(r.content))
    values = [cell.value for row in wb.active.iter_rows() for cell in row if cell.value is not None]
    assert "LLMs for Requirements Engineering" in values
