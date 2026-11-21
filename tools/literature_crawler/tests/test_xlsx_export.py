"""Excel export of hand-evaluated (include/maybe/exclude) works. Not part of
the original plan scope -- see xlsx_export.py."""
from io import BytesIO

from openpyxl import load_workbook

from litcrawler import db
from litcrawler.dedupe import upsert_work
from litcrawler.models import CandidateWork
from litcrawler.xlsx_export import build_reviewed_workbook


def _seed_work(conn, *, title, decision, reason=None, url="https://example.org/paper", score=None, why_useful=None, limitations=None):
    work_id, _ = upsert_work(
        conn, CandidateWork(title=title, provider="test", urls=[{"url": url, "url_type": "landing"}])
    )
    db.set_manual_decision(conn, work_id, decision, reason)
    if score is not None:
        import json
        db.insert_llm_score(
            conn, work_id=work_id, model_name="qwen3:14b", system_prompt_version="v2",
            inference_params_json="{}", scoring_input_hash="x", score=score,
            subscores_json="{}", classification="relevant",
            raw_output_json=json.dumps({"why_useful": why_useful or [], "limitations": limitations or []}),
            axis="topic_fit", normalized_score=round(score / 80 * 100, 2),
        )
    return work_id


def _cell_values(ws):
    return {(c.row, c.column): c.value for row in ws.iter_rows() for c in row if c.value is not None}


def test_only_hand_evaluated_works_are_included(conn):
    included = _seed_work(conn, title="Included Paper", decision="include")
    upsert_work(conn, CandidateWork(title="Never Decided Paper", provider="test"))  # no manual_decision

    xlsx_bytes = build_reviewed_workbook(conn, generated_at="2026-09-04T00:00:00Z")
    wb = load_workbook(BytesIO(xlsx_bytes))
    ws = wb.active
    values = list(_cell_values(ws).values())

    assert "Included Paper" in values
    assert "Never Decided Paper" not in values


def _find_cell(ws, value):
    for row in ws.iter_rows():
        for cell in row:
            if cell.value == value:
                return cell
    raise AssertionError(f"cell with value {value!r} not found")


def test_sections_run_side_by_side_include_then_maybe_then_exclude(conn):
    """Decision sections are column bands running left-to-right (with a gap
    column between each), not stacked top-to-bottom -- each section's own
    work stays in that section's column range, below its own header."""
    _seed_work(conn, title="Excluded Paper", decision="exclude")
    _seed_work(conn, title="Included Paper", decision="include")
    _seed_work(conn, title="Maybe Paper", decision="maybe")

    xlsx_bytes = build_reviewed_workbook(conn, generated_at="2026-09-04T00:00:00Z")
    wb = load_workbook(BytesIO(xlsx_bytes))
    ws = wb.active

    include_header = _find_cell(ws, "INCLUDE (1)")
    maybe_header = _find_cell(ws, "MAYBE (1)")
    exclude_header = _find_cell(ws, "EXCLUDE (1)")
    included_work = _find_cell(ws, "Included Paper")
    maybe_work = _find_cell(ws, "Maybe Paper")
    excluded_work = _find_cell(ws, "Excluded Paper")

    # all three section headers sit on the same row, left to right
    assert include_header.row == maybe_header.row == exclude_header.row
    assert include_header.column < maybe_header.column < exclude_header.column

    # a gap of at least one blank column separates each section
    assert maybe_header.column - include_header.column >= 4
    assert exclude_header.column - maybe_header.column >= 4

    # each work sits below its OWN section's header, in that same column band
    assert included_work.row > include_header.row
    assert include_header.column <= included_work.column < maybe_header.column
    assert maybe_work.row > maybe_header.row
    assert maybe_header.column <= maybe_work.column < exclude_header.column
    assert excluded_work.row > exclude_header.row
    assert excluded_work.column >= exclude_header.column


def test_block_includes_name_url_score_and_merged_evaluation_section(conn):
    _seed_work(
        conn, title="Scored Paper", decision="include",
        url="https://example.org/scored-paper", score=60,
        why_useful=["Directly relevant to thesis topic."],
        limitations=["Small evaluation dataset."],
    )

    xlsx_bytes = build_reviewed_workbook(conn, generated_at="2026-09-04T00:00:00Z")
    wb = load_workbook(BytesIO(xlsx_bytes))
    ws = wb.active
    values_by_pos = _cell_values(ws)
    all_values = list(values_by_pos.values())

    assert "Scored Paper" in all_values
    assert any(v == "https://example.org/scored-paper" for v in all_values)
    assert any(isinstance(v, str) and v.startswith("75/100") for v in all_values)  # 60/80 -> 75/100 normalized
    assert any(v == "Evaluated by qwen3:14b" for v in all_values)

    combined = next(v for v in all_values if isinstance(v, str) and "Why useful" in v)
    assert "Directly relevant to thesis topic." in combined
    assert "Limitations" in combined
    assert "Small evaluation dataset." in combined


def test_evaluated_by_header_is_a_merged_cell_spanning_two_columns(conn):
    _seed_work(conn, title="Merged Header Paper", decision="include", score=50, why_useful=["x"])

    xlsx_bytes = build_reviewed_workbook(conn, generated_at="2026-09-04T00:00:00Z")
    wb = load_workbook(BytesIO(xlsx_bytes))
    ws = wb.active

    header_row = next(
        cell.row for row in ws.iter_rows() for cell in row
        if cell.value == "Evaluated by qwen3:14b"
    )
    merged_ranges = [str(r) for r in ws.merged_cells.ranges]
    assert any(r.startswith(f"B{header_row}:C{header_row}") for r in merged_ranges)


def test_work_without_llm_score_shows_not_yet_evaluated(conn):
    _seed_work(conn, title="Unscored Paper", decision="maybe")  # no score= given

    xlsx_bytes = build_reviewed_workbook(conn, generated_at="2026-09-04T00:00:00Z")
    wb = load_workbook(BytesIO(xlsx_bytes))
    ws = wb.active
    all_values = list(_cell_values(ws).values())

    assert any(isinstance(v, str) and "not yet evaluated" in v for v in all_values)


def test_note_about_manual_handpicking_is_present(conn):
    xlsx_bytes = build_reviewed_workbook(conn, generated_at="2026-09-04T00:00:00Z")
    wb = load_workbook(BytesIO(xlsx_bytes))
    ws = wb.active
    all_values = list(_cell_values(ws).values())

    assert any(isinstance(v, str) and "manual review" in v.lower() for v in all_values)


def test_each_work_block_has_a_rectangular_border(conn):
    """A blank row between blocks wasn't enough visual separation on its
    own (user feedback) -- each block now gets an actual border box."""
    _seed_work(conn, title="Bordered Paper", decision="include", score=50, why_useful=["x"])

    xlsx_bytes = build_reviewed_workbook(conn, generated_at="2026-09-04T00:00:00Z")
    wb = load_workbook(BytesIO(xlsx_bytes))
    ws = wb.active

    name_cell = _find_cell(ws, "Name:")
    title_cell = _find_cell(ws, "Bordered Paper")
    assert name_cell.border.top.style == "thin"  # top-left corner of the block
    assert name_cell.border.left.style == "thin"
    assert title_cell.border.top.style == "thin"  # top-right area (value column)

    # bottom edge exists somewhere below the top of the block
    bottom_bordered_rows = [
        cell.row for row in ws.iter_rows() for cell in row
        if cell.column == name_cell.column and cell.border.bottom and cell.border.bottom.style == "thin"
    ]
    assert any(r > name_cell.row for r in bottom_bordered_rows)


def test_evaluation_content_row_is_tall_enough_not_to_clip_limitations(conn):
    """Live-caught bug: the row height estimate for the merged why-useful +
    limitations cell was too short, so limitations (which comes after
    why_useful in the same cell) got visually clipped -- looked like only
    why_useful had been written at all. Pins the fix: a block with several
    bullet points across both sections gets a generously tall row, not the
    ~30px minimum a single short line would need."""
    _seed_work(
        conn, title="Long Evaluation Paper", decision="include", score=50,
        why_useful=[
            "Directly applies LLMs to extract structured requirements from long specification documents.",
            "Provides a reproducible prompting strategy with concrete examples.",
        ],
        limitations=[
            "Evaluated on a small, English-only dataset.",
            "No comparison against a non-LLM baseline.",
        ],
    )

    xlsx_bytes = build_reviewed_workbook(conn, generated_at="2026-09-04T00:00:00Z")
    wb = load_workbook(BytesIO(xlsx_bytes))
    ws = wb.active

    content_cell = next(
        cell for row in ws.iter_rows() for cell in row
        if isinstance(cell.value, str) and "Limitations" in cell.value and "Why useful" in cell.value
    )
    height = ws.row_dimensions[content_cell.row].height
    assert height is not None
    assert height > 100  # a single default row is ~15-20; this much text needs far more


def test_empty_decision_group_still_prints_a_section_with_none_placeholder(conn):
    _seed_work(conn, title="Only Include Paper", decision="include")

    xlsx_bytes = build_reviewed_workbook(conn, generated_at="2026-09-04T00:00:00Z")
    wb = load_workbook(BytesIO(xlsx_bytes))
    ws = wb.active
    all_values = list(_cell_values(ws).values())

    assert "MAYBE (0)" in all_values
    assert "EXCLUDE (0)" in all_values


def test_formula_looking_text_is_written_as_text_not_formula(conn):
    for i, evil in enumerate(["=HYPERLINK(\"http://evil\",\"x\")", "+1+1", "-2", "@SUM(A1)", "\tTAB", "\rCR"]):
        _seed_work(conn, title=evil, decision="include", reason=evil, url=f"https://example.org/{i}")

    wb = load_workbook(BytesIO(build_reviewed_workbook(conn, generated_at="2026-09-04T00:00:00Z")))
    ws = wb.active
    evil_cells = [c for row in ws.iter_rows() for c in row if isinstance(c.value, str) and c.value[:1] in "=+-@\t\r"]
    assert len(evil_cells) >= 8  # title + reason for =,+,-,@ (tab/CR may be trimmed by the xlsx round trip)
    assert all(c.data_type == "s" for c in evil_cells)


def test_hyperlink_only_for_http_and_https_urls(conn):
    _seed_work(conn, title="Good", decision="include", url="https://example.org/good")
    _seed_work(conn, title="Bad", decision="include", url="javascript:alert(1)")
    _seed_work(conn, title="File", decision="include", url="file:///etc/passwd")

    wb = load_workbook(BytesIO(build_reviewed_workbook(conn, generated_at="2026-09-04T00:00:00Z")))
    ws = wb.active
    assert _find_cell(ws, "https://example.org/good").hyperlink is not None
    for bad in ("javascript:alert(1)", "file:///etc/passwd"):
        cell = _find_cell(ws, bad)  # still shown, as plain text
        assert cell.hyperlink is None
