"""Phase 6: two-tier local-LLM scoring (topic_fit mandatory / research_value
tier2-only). Uses httpx.MockTransport so no real Ollama server is required
for these unit tests -- see manual live testing notes in the README for the
real end-to-end check."""
import json

import httpx
import pytest

from litcrawler import db
from litcrawler.config import Settings
from litcrawler.dedupe import upsert_work
from litcrawler.llm_score import (
    TOPIC_FIT_MAX,
    ScoringError,
    gather_evidence,
    score_research_value,
    score_topic_fit,
)
from litcrawler.models import CandidateUrl, CandidateWork

CZ_URL = "https://www.hzscr.gov.cz/clanek/priprava.aspx"
EU_URL = "https://cprguidelines.eu/first-aid"
OTHER_URL = "https://example.com/preparedness"
OTHER_CZ_URL = "https://www.nemocnice-example.cz/prvni-pomoc"


def _settings(tmp_path) -> Settings:
    s = Settings()
    s.config_dir = tmp_path
    return s


def _good_topic_fit_json(score: int = 84) -> dict:
    return {
        "score": score,
        "subscores": {
            "topic_match": 25,
            "actionability": 20,
            "offline_layperson_fit": 12,
            "czech_applicability": 15,
            "card_readiness": 12,
        },  # sums to 84
        "classification": "highly_relevant",
        "why_useful": ["Postup krok za krokem."],
        "limitations": ["Chybí množství."],
        "recommended_use": ["water"],
        "confidence": 0.85,
    }


def _good_research_value_json() -> dict:
    return {
        "authority": 40,
        "currency": 20,
        "verifiability": 15,
        "research_value": 75,
        "quality_flags": ["secondary_source"],
        "reusable_elements": ["checklist"],
        "limitations": ["Bez data."],
        "confidence": 0.7,
    }


def _work(conn, title="Příprava domácnosti na blackout", url=CZ_URL) -> str:
    urls = [CandidateUrl(url=url, url_type="search_result")] if url else []
    work_id, _ = upsert_work(conn, CandidateWork(title=title, abstract="An abstract.", provider="test", urls=urls))
    return work_id


async def _score_tf(conn, tmp_path, payload, url=CZ_URL):
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json={"response": json.dumps(payload)})

    work_id = _work(conn, url=url)
    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        result = await score_topic_fit(conn, _settings(tmp_path), client, work_id)
    row = conn.execute("SELECT * FROM llm_scores WHERE work_id=? AND axis='topic_fit'", (work_id,)).fetchone()
    return result, row


async def _score_rv(conn, tmp_path, payload, url=CZ_URL):
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json={"response": json.dumps(payload)})

    work_id = _work(conn, url=url)
    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        result = await score_research_value(conn, _settings(tmp_path), client, work_id)
    row = conn.execute("SELECT * FROM llm_scores WHERE work_id=? AND axis='research_value'", (work_id,)).fetchone()
    return result, row


# --- tier 1: topic_fit -------------------------------------------------


@pytest.mark.asyncio
async def test_score_topic_fit_persists_valid_score(conn, tmp_path):
    def handler(request: httpx.Request) -> httpx.Response:
        assert request.url.path == "/api/generate"
        return httpx.Response(200, json={"response": json.dumps(_good_topic_fit_json())})

    work_id = _work(conn)
    settings = _settings(tmp_path)

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        result = await score_topic_fit(conn, settings, client, work_id)

    assert result is not None
    assert result.classification == "highly_relevant"  # 84, cz_official: no adjustment

    row = conn.execute("SELECT * FROM llm_scores WHERE work_id=? AND axis='topic_fit'", (work_id,)).fetchone()
    assert row is not None
    assert row["axis"] == "topic_fit"
    assert row["model_name"] == settings.llm_scoring.model
    assert row["score"] == result.score  # raw, this rubric's own scale (max 100)
    assert row["normalized_score"] == round(result.score / 100 * 100, 2)  # rescaled to 0-100

    work_row = conn.execute("SELECT llm_relevance_score, llm_score_version FROM works WHERE id=?", (work_id,)).fetchone()
    # the primary sort key is the NORMALIZED score, not the raw rubric-scale
    # total -- comparing raw scores across rubric versions with different
    # maxima was exactly the live-caught bug this asserts against.
    assert work_row["llm_relevance_score"] == row["normalized_score"]
    # (max is 100 now, so normalized == raw; the v2 -> 80 rescale is covered in test_normalized_scores.py)
    assert work_row["llm_score_version"] == f"{settings.llm_scoring.model}@{settings.llm_scoring.system_prompt_version}"


@pytest.mark.asyncio
async def test_score_topic_fit_recomputes_score_from_subscores_not_model_arithmetic(conn, tmp_path):
    bad_total = _good_topic_fit_json(score=99)  # subscores actually sum to 84

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json={"response": json.dumps(bad_total)})

    work_id = _work(conn)
    settings = _settings(tmp_path)

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        result = await score_topic_fit(conn, settings, client, work_id)

    assert result.score == 84  # corrected, not the model's claimed 99


@pytest.mark.asyncio
async def test_score_topic_fit_corrects_classification_that_contradicts_the_score(conn, tmp_path):
    """The model does not reliably check its own bands; the label is recomputed."""
    mismatched = _good_topic_fit_json(score=60)
    mismatched["subscores"] = {
        "topic_match": 20, "actionability": 15, "offline_layperson_fit": 10,
        "czech_applicability": 8, "card_readiness": 7,
    }  # sums to 60
    mismatched["classification"] = "exceptional"  # wrong: 60 is 'relevant'

    result, _ = await _score_tf(conn, tmp_path, mismatched)  # cz_official: score stays 60

    assert result.score == 60
    assert result.classification == "relevant"


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "url, expected_cap",
    [(CZ_URL, 15), (OTHER_CZ_URL, 15), (EU_URL, 8), (OTHER_URL, 4), (None, 4)],
)
async def test_czech_applicability_is_capped_by_host_class(conn, tmp_path, url, expected_cap):
    result, row = await _score_tf(conn, tmp_path, _good_topic_fit_json(), url=url)  # model claims 15
    assert result.subscores.czech_applicability == expected_cap
    assert json.loads(row["subscores_json"])["czech_applicability"] == expected_cap


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "url, host_class_name, adjustment, expected_score",
    [
        (CZ_URL, "cz_official", 0, 84),  # czech 15, no cap, no adjustment
        (OTHER_CZ_URL, "other", -20, 64),  # .cz host: czech 15 kept, but class other -20
        (EU_URL, "eu_official", -10, 67),  # czech 8: 77, then -10
        (OTHER_URL, "other", -20, 53),  # czech 4: 73, then -20
    ],
)
async def test_host_adjustment_per_class_and_stored_subscores(
    conn, tmp_path, url, host_class_name, adjustment, expected_score
):
    result, row = await _score_tf(conn, tmp_path, _good_topic_fit_json(), url=url)

    assert result.score == expected_score
    assert row["score"] == expected_score
    assert row["normalized_score"] == round(expected_score / TOPIC_FIT_MAX * 100, 2)
    stored = json.loads(row["subscores_json"])
    assert stored["host_class"] == host_class_name
    assert stored["host_adjustment"] == adjustment
    assert set(stored) == {
        "topic_match", "actionability", "offline_layperson_fit", "czech_applicability",
        "card_readiness", "host_class", "host_adjustment",
    }
    # raw_output_json stays the model's own output (uncapped)
    assert json.loads(row["raw_output_json"])["subscores"]["czech_applicability"] == 15


@pytest.mark.asyncio
async def test_host_adjustment_floors_at_zero(conn, tmp_path):
    low = _good_topic_fit_json(score=10)
    low["subscores"] = {
        "topic_match": 5, "actionability": 0, "offline_layperson_fit": 0, "czech_applicability": 0, "card_readiness": 5,
    }
    result, row = await _score_tf(conn, tmp_path, low, url=OTHER_URL)  # 10 - 20 -> 0
    assert result.score == 0
    assert row["classification"] == "discard"


@pytest.mark.asyncio
async def test_classification_is_recomputed_after_host_adjustment(conn, tmp_path):
    # 84 (the model says highly_relevant) from a non-Czech non-EU host: cap -> 73, -20 -> 53 -> adjacent_background
    result, row = await _score_tf(conn, tmp_path, _good_topic_fit_json(), url=OTHER_URL)
    assert result.classification == "adjacent_background"
    assert row["classification"] == "adjacent_background"


@pytest.mark.asyncio
async def test_host_comes_from_work_landing_url_when_no_urls_row(conn, tmp_path):
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json={"response": json.dumps(_good_topic_fit_json())})

    work_id, _ = upsert_work(conn, CandidateWork(title="No url rows", provider="test"))
    conn.execute("UPDATE works SET landing_url=? WHERE id=?", (EU_URL, work_id))
    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        result = await score_topic_fit(conn, _settings(tmp_path), client, work_id)
    assert result.score == 67  # eu_official


@pytest.mark.asyncio
async def test_ollama_options_carry_num_ctx_and_are_recorded(conn, tmp_path):
    seen = {}

    def handler(request: httpx.Request) -> httpx.Response:
        seen.update(json.loads(request.content))
        return httpx.Response(200, json={"response": json.dumps(_good_topic_fit_json())})

    work_id = _work(conn)
    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        await score_topic_fit(conn, _settings(tmp_path), client, work_id)

    assert seen["options"]["num_ctx"] == 8192
    assert "Project description:" in seen["prompt"]
    row = conn.execute("SELECT inference_params_json FROM llm_scores WHERE work_id=?", (work_id,)).fetchone()
    assert json.loads(row["inference_params_json"]) == {"temperature": 0.1, "num_ctx": 8192}


@pytest.mark.asyncio
async def test_score_topic_fit_retries_once_on_malformed_json_then_succeeds(conn, tmp_path):
    calls = []

    def handler(request: httpx.Request) -> httpx.Response:
        calls.append(request)
        if len(calls) == 1:
            return httpx.Response(200, json={"response": "not valid json at all"})
        return httpx.Response(200, json={"response": json.dumps(_good_topic_fit_json())})

    work_id = _work(conn)
    settings = _settings(tmp_path)

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        result = await score_topic_fit(conn, settings, client, work_id)

    assert len(calls) == 2
    assert result.score == 84


@pytest.mark.asyncio
async def test_score_topic_fit_gives_up_after_repair_retry_also_fails(conn, tmp_path):
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json={"response": "still not json"})

    work_id = _work(conn)
    settings = _settings(tmp_path)

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        with pytest.raises(ScoringError, match="invalid JSON/schema after repair retry"):
            await score_topic_fit(conn, settings, client, work_id)

    assert conn.execute("SELECT COUNT(*) FROM llm_scores").fetchone()[0] == 0


@pytest.mark.asyncio
async def test_score_topic_fit_rejects_out_of_range_subscore(conn, tmp_path):
    bad = _good_topic_fit_json()
    bad["subscores"]["topic_match"] = 99  # rubric caps this at 30

    calls = []

    def handler(request: httpx.Request) -> httpx.Response:
        calls.append(1)
        return httpx.Response(200, json={"response": json.dumps(bad)})

    work_id = _work(conn)
    settings = _settings(tmp_path)

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        with pytest.raises(ScoringError):
            await score_topic_fit(conn, settings, client, work_id)
    assert len(calls) == 2  # first attempt + one repair retry, both invalid


@pytest.mark.asyncio
async def test_score_topic_fit_skips_if_already_scored_at_same_model_and_prompt_version(conn, tmp_path):
    calls = []

    def handler(request: httpx.Request) -> httpx.Response:
        calls.append(1)
        return httpx.Response(200, json={"response": json.dumps(_good_topic_fit_json())})

    work_id = _work(conn)
    settings = _settings(tmp_path)

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        first = await score_topic_fit(conn, settings, client, work_id)
        second = await score_topic_fit(conn, settings, client, work_id)

    assert first is not None
    assert second is None
    assert len(calls) == 1
    assert conn.execute("SELECT COUNT(*) FROM llm_scores WHERE work_id=?", (work_id,)).fetchone()[0] == 1


# --- tier 2: research_value ---------------------------------------------


@pytest.mark.asyncio
async def test_score_research_value_persists_and_never_touches_primary_sort_key(conn, tmp_path):
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json={"response": json.dumps(_good_research_value_json())})

    work_id = _work(conn)
    # simulate topic_fit already having run and set the primary sort key
    conn.execute("UPDATE works SET llm_relevance_score=70, llm_score_version='qwen3:14b@v2' WHERE id=?", (work_id,))
    settings = _settings(tmp_path)

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        result = await score_research_value(conn, settings, client, work_id)

    assert result is not None
    assert result.research_value == 75
    assert result.authority == 40

    row = conn.execute("SELECT * FROM llm_scores WHERE work_id=? AND axis='research_value'", (work_id,)).fetchone()
    assert row is not None
    assert row["score"] == 75

    # tier2 must NOT clobber the topic_fit-derived primary sort key
    work_row = conn.execute("SELECT llm_relevance_score, llm_score_version FROM works WHERE id=?", (work_id,)).fetchone()
    assert work_row["llm_relevance_score"] == 70
    assert work_row["llm_score_version"] == "qwen3:14b@v2"


@pytest.mark.asyncio
async def test_score_research_value_recomputes_from_the_three_subscores(conn, tmp_path):
    bad_total = _good_research_value_json()
    bad_total["research_value"] = 999  # 40 + 20 + 15 actually = 75

    result, row = await _score_rv(conn, tmp_path, bad_total)
    assert result.research_value == 75
    assert row["score"] == 75


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "url, host_class_name, cap",
    [(CZ_URL, "cz_official", 50), (EU_URL, "eu_official", 30), (OTHER_URL, "other", 20), (OTHER_CZ_URL, "other", 20)],
)
async def test_authority_is_capped_by_host_class_and_research_value_recomputed(
    conn, tmp_path, url, host_class_name, cap
):
    payload = _good_research_value_json()
    payload["authority"] = 50
    payload["research_value"] = 50 + 20 + 15
    result, row = await _score_rv(conn, tmp_path, payload, url=url)

    assert result.authority == cap
    assert result.research_value == cap + 20 + 15
    assert row["score"] == cap + 20 + 15
    assert row["normalized_score"] == cap + 20 + 15
    stored = json.loads(row["subscores_json"])
    assert stored == {"authority": cap, "currency": 20, "verifiability": 15, "host_class": host_class_name}


@pytest.mark.asyncio
async def test_score_research_value_and_topic_fit_are_independent_scores_for_same_work(conn, tmp_path):
    def topic_fit_handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json={"response": json.dumps(_good_topic_fit_json())})

    def research_value_handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json={"response": json.dumps(_good_research_value_json())})

    work_id = _work(conn)
    settings = _settings(tmp_path)

    async with httpx.AsyncClient(transport=httpx.MockTransport(topic_fit_handler)) as client:
        await score_topic_fit(conn, settings, client, work_id)
    async with httpx.AsyncClient(transport=httpx.MockTransport(research_value_handler)) as client:
        await score_research_value(conn, settings, client, work_id)

    rows = conn.execute("SELECT axis, score FROM llm_scores WHERE work_id=? ORDER BY axis", (work_id,)).fetchall()
    by_axis = {r["axis"]: r["score"] for r in rows}
    assert by_axis == {"topic_fit": 84, "research_value": 75}


@pytest.mark.asyncio
async def test_score_research_value_skips_if_already_scored(conn, tmp_path):
    calls = []

    def handler(request: httpx.Request) -> httpx.Response:
        calls.append(1)
        return httpx.Response(200, json={"response": json.dumps(_good_research_value_json())})

    work_id = _work(conn)
    settings = _settings(tmp_path)

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        first = await score_research_value(conn, settings, client, work_id)
        second = await score_research_value(conn, settings, client, work_id)

    assert first is not None
    assert second is None
    assert len(calls) == 1


# --- db.top_works_missing_axis (tier2 selection) -------------------------


def test_top_works_missing_axis_orders_by_topic_fit_and_excludes_already_scored(conn):
    settings_model, settings_version = "qwen3:14b", "v2"
    ids = {}
    for name, score in [("low", 40), ("mid", 60), ("high", 90)]:
        wid, _ = upsert_work(conn, CandidateWork(title=f"Paper {name}", provider="test"))
        conn.execute("UPDATE works SET llm_relevance_score=? WHERE id=?", (score, wid))
        ids[name] = wid

    top2 = db.top_works_missing_axis(
        conn, axis="research_value", model_name=settings_model, system_prompt_version=settings_version, limit=2
    )
    assert [r["id"] for r in top2] == [ids["high"], ids["mid"]]

    # mark "high" as already tier2-scored -- it must drop out of the selection
    db.insert_llm_score(
        conn, work_id=ids["high"], model_name=settings_model, system_prompt_version=settings_version,
        inference_params_json="{}", scoring_input_hash="x", score=50,
        subscores_json="{}", classification="", raw_output_json="{}", axis="research_value",
    )
    top2_again = db.top_works_missing_axis(
        conn, axis="research_value", model_name=settings_model, system_prompt_version=settings_version, limit=2
    )
    assert [r["id"] for r in top2_again] == [ids["mid"], ids["low"]]


def test_top_works_missing_axis_excludes_works_with_no_topic_fit_score_yet(conn):
    wid, _ = upsert_work(conn, CandidateWork(title="Unscored Paper", provider="test"))
    results = db.top_works_missing_axis(
        conn, axis="research_value", model_name="qwen3:14b", system_prompt_version="v2", limit=10
    )
    assert wid not in [r["id"] for r in results]


# --- shared evidence gathering (unchanged by the tier split) --------------


def test_gather_evidence_includes_title_abstract_and_document_excerpt(conn, tmp_path):
    settings = _settings(tmp_path)
    work_id, _ = upsert_work(
        conn, CandidateWork(title="Evidence Paper", abstract="Short abstract.", year=2024, provider="test")
    )
    work = conn.execute("SELECT * FROM works WHERE id=?", (work_id,)).fetchone()

    doc_id = db.ensure_document(conn, work_id)
    docs_dir = tmp_path / "data" / "documents"
    docs_dir.mkdir(parents=True)
    txt_path = docs_dir / f"{work_id}.txt"
    txt_path.write_text("Full extracted body text about requirements extraction.", encoding="utf-8")
    db.mark_document_fetched(conn, doc_id, file_path=str((docs_dir / f"{work_id}.pdf").relative_to(tmp_path)), sha256="x", mime_type="application/pdf")
    db.mark_document_extracted(conn, doc_id, str(txt_path.relative_to(tmp_path)))

    evidence = gather_evidence(conn, settings, work)
    assert "Evidence Paper" in evidence
    assert "Short abstract." in evidence
    assert "Full extracted body text" in evidence


def test_gather_evidence_truncates_to_configured_char_budget(conn, tmp_path):
    settings = _settings(tmp_path)
    settings.llm_scoring.max_evidence_chars = 100
    work_id, _ = upsert_work(conn, CandidateWork(title="Truncation Paper", provider="test"))
    work = conn.execute("SELECT * FROM works WHERE id=?", (work_id,)).fetchone()

    doc_id = db.ensure_document(conn, work_id)
    docs_dir = tmp_path / "data" / "documents"
    docs_dir.mkdir(parents=True)
    txt_path = docs_dir / f"{work_id}.txt"
    txt_path.write_text("x" * 5000, encoding="utf-8")
    db.mark_document_fetched(conn, doc_id, file_path=str((docs_dir / f"{work_id}.pdf").relative_to(tmp_path)), sha256="x", mime_type="application/pdf")
    db.mark_document_extracted(conn, doc_id, str(txt_path.relative_to(tmp_path)))

    evidence = gather_evidence(conn, settings, work)
    assert len(evidence) < 300


def test_gather_evidence_starts_with_url_host_class_and_today_before_title(conn, tmp_path):
    from datetime import date

    settings = _settings(tmp_path)
    work_id = _work(conn, title="Příprava", url=EU_URL)
    work = conn.execute("SELECT * FROM works WHERE id=?", (work_id,)).fetchone()

    blocks = gather_evidence(conn, settings, work).split("\n\n")
    assert blocks[:4] == [
        f"URL: {EU_URL}",
        "Host class: eu_official",
        f"Today: {date.today().isoformat()}",
        "Title: Příprava",
    ]
