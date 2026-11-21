import csv
import json

from litcrawler import db, exporters
from litcrawler.dedupe import upsert_work
from litcrawler.models import CandidateIdentifier, CandidateUrl, CandidateWork, utcnow_iso


def _seed_one_work(conn):
    candidate = CandidateWork(
        title="LLMs for Requirements Extraction",
        abstract="We study LLMs applied to requirements extraction.",
        authors=["Alice Example", "Bob Example"],
        year=2024,
        doi="10.1/exportcase",
        source_type="journal-article",
        identifiers=[CandidateIdentifier(scheme="openalex", value="W999")],
        urls=[CandidateUrl(url="https://example.org/paper", url_type="landing")],
        provider="openalex",
    )
    work_id, _ = upsert_work(conn, candidate)
    qid = db.upsert_search_query(conn, "llm requirements extraction", "A+B", "en", 70)
    conn.execute(
        "INSERT INTO discoveries (id, work_id, discovery_method, provider, query_id, depth, discovered_at) "
        "VALUES (?,?,?,?,?,?,?)",
        (db.new_id(), work_id, "search", "openalex", qid, 0, utcnow_iso()),
    )
    return work_id


def test_export_jsonl_json_csv_are_valid_and_contain_required_fields(conn, tmp_path):
    work_id = _seed_one_work(conn)

    jsonl_path = tmp_path / "sources.jsonl"
    json_path = tmp_path / "sources.json"
    csv_path = tmp_path / "sources.csv"

    n1 = exporters.export_jsonl(conn, jsonl_path)
    n2 = exporters.export_json(conn, json_path)
    n3 = exporters.export_csv(conn, csv_path)
    assert n1 == n2 == n3 == 1

    lines = jsonl_path.read_text(encoding="utf-8").strip().splitlines()
    assert len(lines) == 1
    row = json.loads(lines[0])
    assert row["id"] == work_id
    assert row["title"]
    assert row["discovered"]["first_at"]
    assert "openalex" in row["identifiers"]
    assert row["urls"]["landing"]

    arr = json.loads(json_path.read_text(encoding="utf-8"))
    assert isinstance(arr, list)
    assert arr[0]["id"] == work_id

    with csv_path.open(encoding="utf-8", newline="") as f:
        rows = list(csv.DictReader(f))
    assert rows[0]["id"] == work_id
    assert rows[0]["title"]


def test_export_is_deterministic_across_reruns(conn, tmp_path):
    _seed_one_work(conn)
    p1 = tmp_path / "a.jsonl"
    p2 = tmp_path / "b.jsonl"
    exporters.export_jsonl(conn, p1)
    exporters.export_jsonl(conn, p2)
    assert p1.read_text(encoding="utf-8") == p2.read_text(encoding="utf-8")


def test_csv_neutralises_formula_cells(conn, tmp_path):
    upsert_work(conn, CandidateWork(title="=cmd|' /C calc'!A0", provider="test"))
    upsert_work(conn, CandidateWork(title="+1+1", provider="test"))
    upsert_work(conn, CandidateWork(title="Normal -title", provider="test"))
    csv_path = tmp_path / "s.csv"
    exporters.export_csv(conn, csv_path)
    with csv_path.open(encoding="utf-8", newline="") as f:
        titles = sorted(r["title"] for r in csv.DictReader(f))
    assert titles == sorted(["'=cmd|' /C calc'!A0", "'+1+1", "Normal -title"])


# --- litcrawl prune ---------------------------------------------------------

def _scored_work_with_text(conn, root, name, score, *, pass2=False, model="m", version="p1"):
    work_id, _ = upsert_work(conn, CandidateWork(title=name, provider="test"))
    doc_id = db.ensure_document(conn, work_id)
    text = root / f"{name}.txt"
    text.write_text("x" * 100, encoding="utf-8")
    db.mark_document_extracted(conn, doc_id, text.name)
    for axis in ("topic_fit",) + (("research_value",) if pass2 else ()):
        db.insert_llm_score(
            conn, work_id=work_id, model_name=model, system_prompt_version=version,
            inference_params_json="{}", scoring_input_hash="h", score=score, subscores_json="{}",
            classification="relevant", raw_output_json="{}", axis=axis, normalized_score=score,
        )
    return work_id, text


def test_prune_deletes_only_text_outside_top_n_or_with_pass2(conn, tmp_path):
    from typer.testing import CliRunner

    from litcrawler.cli import app

    (tmp_path / "config.yaml").write_text(
        "db_path: research.db\nllm_scoring:\n  model: m\n  system_prompt_version: p1\n  tier2_top_n: 2\n",
        encoding="utf-8",
    )
    # prune opens its own connection to tmp_path/research.db: seed through it
    own = db.connect(tmp_path / "research.db")
    _, top1 = _scored_work_with_text(own, tmp_path, "top1", 90)
    _, top2 = _scored_work_with_text(own, tmp_path, "top2", 80)
    _, low = _scored_work_with_text(own, tmp_path, "low", 10)
    _, done2 = _scored_work_with_text(own, tmp_path, "done2", 85, pass2=True)  # in top 2? no: 90, 85 -> done2 is top; has pass 2
    _, old_version = _scored_work_with_text(own, tmp_path, "oldver", 1, version="p0")  # no current-version score: keep
    unscored, _ = upsert_work(own, CandidateWork(title="unscored", provider="test"))
    own.close()

    runner = CliRunner()
    for _ in range(2):  # idempotent
        result = runner.invoke(app, ["prune", "--config", str(tmp_path / "config.yaml")])
        assert result.exit_code == 0, result.output

    # top 2 by topic_fit are top1 (90) and done2 (85): top1 stays, done2 goes (pass 2 done), top2 and low go
    assert top1.exists() and old_version.exists()
    assert not top2.exists() and not low.exists() and not done2.exists()
    own = db.connect(tmp_path / "research.db")
    rows = {r["extracted_text_path"] for r in own.execute("SELECT extracted_text_path FROM documents")}
    assert rows == {"top1.txt", "oldver.txt", None}
    assert own.execute("SELECT COUNT(*) FROM documents WHERE text_extraction_status='done'").fetchone()[0] == 5
    own.close()
    assert "Pruned 0 text files, 0 bytes" in result.output  # second run found nothing
