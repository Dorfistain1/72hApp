"""Regression test for a live-caught scoring bug: topic_fit rubric versions
have different point totals (v1 originally summed to 100, v2 to 80), but
works.llm_relevance_score -- the column used for sorting/ranking/tier2
selection everywhere -- compared those raw totals directly. A v1 73/100
(73%) and a v2 73/80 (91%) would sort as equal despite representing very
different relevance. normalized_score fixes this; these tests pin the fix
down at the db layer (no network/Ollama needed -- llm_score.py's own tests
cover the scoring-call integration)."""
from litcrawler import db
from litcrawler.dedupe import upsert_work
from litcrawler.llm_score import research_value_max_for_version, topic_fit_max_for_version
from litcrawler.models import CandidateWork


def test_topic_fit_max_lookup_distinguishes_legacy_from_current():
    assert topic_fit_max_for_version("v1") == 100  # the original 6-dimension rubric
    assert topic_fit_max_for_version("v2") == 80  # the 4-dimension thesis rubric
    assert topic_fit_max_for_version("izs1") == 100  # current 5-dimension rubric
    assert topic_fit_max_for_version("some-future-version") == 100  # falls back to current


def test_research_value_max_is_already_100_by_construction():
    assert research_value_max_for_version("v2") == 100


def test_insert_llm_score_normalizes_and_a_v1_73_beats_a_v2_73_in_raw_terms_but_not_after_normalizing(conn):
    v1_work, _ = upsert_work(conn, CandidateWork(title="Old Rubric Paper", provider="test"))
    v2_work, _ = upsert_work(conn, CandidateWork(title="New Rubric Paper", provider="test"))

    db.insert_llm_score(
        conn, work_id=v1_work, model_name="qwen3:14b", system_prompt_version="v1",
        inference_params_json="{}", scoring_input_hash="a", score=73,
        subscores_json="{}", classification="relevant", raw_output_json="{}", axis="topic_fit",
        normalized_score=round(73 / 100 * 100, 2),
    )
    db.insert_llm_score(
        conn, work_id=v2_work, model_name="qwen3:14b", system_prompt_version="v2",
        inference_params_json="{}", scoring_input_hash="b", score=73,
        subscores_json="{}", classification="relevant", raw_output_json="{}", axis="topic_fit",
        normalized_score=round(73 / 80 * 100, 2),
    )

    rows = {r["id"]: r["llm_relevance_score"] for r in conn.execute("SELECT id, llm_relevance_score FROM works")}
    assert rows[v1_work] == 73.0        # 73/100 -- unchanged, v1's max was already 100
    assert rows[v2_work] == 91.25       # 73/80 rescaled -- NOT equal to the v1 row despite an identical raw score

    # sorting by the primary key now correctly ranks the v2 paper higher,
    # which raw-score comparison would have gotten backwards-blind-to (a tie)
    ranked, _ = db.list_works(conn, sort="priority", descending=True)
    assert [r["id"] for r in ranked] == [v2_work, v1_work]


def test_insert_llm_score_defaults_normalized_to_raw_when_axis_already_0_to_100(conn):
    work_id, _ = upsert_work(conn, CandidateWork(title="Research Value Paper", provider="test"))
    db.insert_llm_score(
        conn, work_id=work_id, model_name="qwen3:14b", system_prompt_version="v2",
        inference_params_json="{}", scoring_input_hash="c", score=55,
        subscores_json="{}", classification="", raw_output_json="{}", axis="research_value",
    )
    row = conn.execute("SELECT score, normalized_score FROM llm_scores WHERE work_id=?", (work_id,)).fetchone()
    assert row["score"] == 55
    assert row["normalized_score"] == 55  # no explicit normalized_score given -> defaults to raw


def test_backfill_normalized_scores_corrects_rows_written_before_the_column_existed(conn):
    """Simulates the exact live scenario: rows inserted the old way, with
    llm_relevance_score sitting at the raw (un-rescaled) value, same as
    what actually happened to the real database before this fix."""
    v1_work, _ = upsert_work(conn, CandidateWork(title="Pre-fix v1 Paper", provider="test"))
    v2_work, _ = upsert_work(conn, CandidateWork(title="Pre-fix v2 Paper", provider="test"))

    # raw insert bypassing insert_llm_score's normalization, to reproduce
    # the pre-fix on-disk state exactly
    now = "2026-09-01T12:00:00Z"
    conn.execute(
        "INSERT INTO llm_scores (id, work_id, model_name, system_prompt_version, inference_params_json, "
        "scoring_input_hash, score, subscores_json, classification, raw_output_json, axis, created_at) "
        "VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
        (db.new_id(), v1_work, "qwen3:14b", "v1", "{}", "x", 73, "{}", "relevant", "{}", "topic_fit", now),
    )
    conn.execute(
        "INSERT INTO llm_scores (id, work_id, model_name, system_prompt_version, inference_params_json, "
        "scoring_input_hash, score, subscores_json, classification, raw_output_json, axis, created_at) "
        "VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
        (db.new_id(), v2_work, "qwen3:14b", "v2", "{}", "y", 73, "{}", "relevant", "{}", "topic_fit", now),
    )
    conn.execute("UPDATE works SET llm_relevance_score=73 WHERE id IN (?, ?)", (v1_work, v2_work))

    updated = db.backfill_normalized_scores(conn)
    assert updated == 2

    rows = {r["id"]: r["llm_relevance_score"] for r in conn.execute("SELECT id, llm_relevance_score FROM works")}
    assert rows[v1_work] == 73.0
    assert rows[v2_work] == 91.25  # corrected from the stale raw 73

    # idempotent: rerunning must not change anything further
    db.backfill_normalized_scores(conn)
    rows_again = {r["id"]: r["llm_relevance_score"] for r in conn.execute("SELECT id, llm_relevance_score FROM works")}
    assert rows_again == rows
