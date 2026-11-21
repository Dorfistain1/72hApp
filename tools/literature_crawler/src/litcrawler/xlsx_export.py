"""Excel export of hand-reviewed sources for the web viewer.

Not part of the plan's original scope -- a convenience export for actually
handing a curated reading list to someone (a supervisor, a thesis draft)
without recreating the layout by hand. .xlsx is the right format regardless
of "Excel vs. Google Sheets": Google Sheets opens/imports .xlsx natively,
there's no separate "Google" spreadsheet interchange format to target.

Layout: the three decision groups (include/maybe/exclude) run side by side
as column bands separated by a blank gap column, each holding its own
vertically-stacked, individually-bordered work blocks -- not one long
single-column list. A block is: name, url, score, and a merged "Evaluated
by <model>" section holding why-useful + limitations together.
"""
from __future__ import annotations

import json
import math
import sqlite3
from io import BytesIO
from urllib.parse import urlsplit

from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter

from . import db

_DECISION_COLORS = {"include": "1A8A4A", "maybe": "B5860B", "exclude": "B03030"}
_DECISION_LABELS = {"include": "INCLUDE", "maybe": "MAYBE", "exclude": "EXCLUDE"}
_DECISION_ORDER = ("include", "maybe", "exclude")

_LABEL_WIDTH = 13
_VALUE1_WIDTH = 30
_VALUE2_WIDTH = 16
_SECTION_WIDTH = 3  # label col + 2 value cols, merged as needed
_GAP_WIDTH = 1  # blank column between decision sections
_BORDER_COLOR = "A0AEC0"
_BLOCK_GAP_ROWS = 1  # blank row between bordered blocks, on top of the border itself

_TITLE_ROW = 1
_NOTE_ROW = 2
_SECTION_HEADER_ROW = 4


_FORMULA_START = ("=", "+", "-", "@", "\t", "\r")


def _set_text(cell, value: str) -> None:
    """Crawled text is untrusted: write it as a string cell, never as a formula."""
    cell.value = value
    if value.startswith(_FORMULA_START):
        cell.data_type = "s"
        cell.quotePrefix = True  # Excel shows it as text even if the user re-edits the cell


def _work_title(work: sqlite3.Row) -> str:
    return work["canonical_title"] or work["original_title"] or "(untitled)"


def _work_url(work: sqlite3.Row) -> str:
    return work["landing_url"] or work["pdf_url"] or (f"https://doi.org/{work['doi']}" if work["doi"] else "")


def _estimate_wrapped_row_height(text: str, wrap_chars: int) -> int:
    """openpyxl can't ask Excel how many visual lines wrapped text will take,
    so this estimates it from character count vs. the merged column's width.

    Deliberately conservative in both directions -- Excel's column-width
    unit isn't a 1:1 character count for a non-monospace font like Calibri
    once cell padding is accounted for, so real text wraps sooner than a
    naive len(line)/wrap_chars would predict. Undercounting means clipped
    text (confirmed live: limitations was getting cut off, only why_useful
    stayed visible, because the row simply wasn't tall enough), which is a
    much worse failure than a block being a little taller than it needs to
    be -- so this errs toward overshooting.
    """
    effective_width = max(8, int(wrap_chars * 0.72))
    lines = sum(max(1, math.ceil(len(line) / effective_width)) for line in text.split("\n"))
    return max(40, min(18 * lines, 600))


def _apply_block_border(ws, min_row: int, max_row: int, min_col: int, max_col: int) -> None:
    """Draws a rectangle border around a cell range by setting only the
    perimeter sides on each edge cell (a `Border` is per-cell in openpyxl,
    there's no range-level border primitive)."""
    thin = Side(style="thin", color=_BORDER_COLOR)
    for r in range(min_row, max_row + 1):
        for c in range(min_col, max_col + 1):
            cell = ws.cell(row=r, column=c)
            cell.border = Border(
                top=thin if r == min_row else None,
                bottom=thin if r == max_row else None,
                left=thin if c == min_col else None,
                right=thin if c == max_col else None,
            )


def _set_label_value(ws, row: int, label_col: int, value_start: int, value_end: int, label: str, value: str, *, bold_value: bool = False, wrap: bool = False):
    ws.cell(row=row, column=label_col, value=label).font = Font(bold=True, color="666666", size=10)
    ws.merge_cells(start_row=row, start_column=value_start, end_row=row, end_column=value_end)
    cell = ws.cell(row=row, column=value_start)
    _set_text(cell, value)
    cell.font = Font(bold=bold_value)
    if wrap:
        cell.alignment = Alignment(wrap_text=True, vertical="top")


def _write_block(ws, row: int, work: sqlite3.Row, score_row: sqlite3.Row | None, label_col: int, value_start: int, value_end: int) -> int:
    """Writes one work's block starting at `row`. Returns the row immediately
    after its last content row (i.e. NOT including any spacer) so the caller
    can draw a border around exactly the block's own rows."""
    block_start = row
    title = _work_title(work)
    url = _work_url(work)
    value_width_chars = _VALUE1_WIDTH + _VALUE2_WIDTH

    ws.cell(row=row, column=label_col, value="Name:").font = Font(bold=True, color="666666", size=10)
    ws.merge_cells(start_row=row, start_column=value_start, end_row=row, end_column=value_end)
    title_cell = ws.cell(row=row, column=value_start)
    _set_text(title_cell, title)
    title_cell.font = Font(bold=True, size=11)
    title_cell.alignment = Alignment(wrap_text=True, vertical="top")
    ws.row_dimensions[row].height = _estimate_wrapped_row_height(title, value_width_chars) if len(title) > value_width_chars else None
    row += 1

    if url:
        _set_label_value(ws, row, label_col, value_start, value_end, "URL:", url)
        url_cell = ws.cell(row=row, column=value_start)
        if urlsplit(url).scheme.lower() in ("http", "https"):
            url_cell.hyperlink = url
            url_cell.font = Font(color="1155CC", underline="single")
        row += 1

    if work["manual_decision_reason"]:
        _set_label_value(ws, row, label_col, value_start, value_end, "Reason:", work["manual_decision_reason"], wrap=True)
        row += 1

    if score_row is not None:
        score_text = f"{score_row['normalized_score']:.0f}/100 ({score_row['classification']})"
        _set_label_value(ws, row, label_col, value_start, value_end, "Score:", score_text, bold_value=True)
        row += 1

        model_label = f"Evaluated by {score_row['model_name']}"
        ws.merge_cells(start_row=row, start_column=value_start, end_row=row, end_column=value_end)
        header_cell = ws.cell(row=row, column=value_start)
        _set_text(header_cell, model_label)
        header_cell.font = Font(bold=True, size=10, color="FFFFFF")
        header_cell.fill = PatternFill("solid", fgColor="4A5568")
        header_cell.alignment = Alignment(vertical="center")
        row += 1

        try:
            raw = json.loads(score_row["raw_output_json"])
        except (json.JSONDecodeError, TypeError):
            raw = {}
        why_useful = raw.get("why_useful") or []
        limitations = raw.get("limitations") or []
        parts = []
        if why_useful:
            parts.append("Why useful:\n" + "\n".join(f"- {x}" for x in why_useful))
        if limitations:
            parts.append("Limitations:\n" + "\n".join(f"- {x}" for x in limitations))
        content = "\n\n".join(parts) if parts else "(no evaluation notes recorded)"

        ws.merge_cells(start_row=row, start_column=value_start, end_row=row, end_column=value_end)
        content_cell = ws.cell(row=row, column=value_start)
        _set_text(content_cell, content)
        content_cell.alignment = Alignment(wrap_text=True, vertical="top")
        content_cell.fill = PatternFill("solid", fgColor="F7FAFC")
        ws.row_dimensions[row].height = _estimate_wrapped_row_height(content, value_width_chars)
        row += 1
    else:
        _set_label_value(ws, row, label_col, value_start, value_end, "Score:", "(not yet evaluated by the local LLM)")
        row += 1

    return row


def build_reviewed_workbook(conn: sqlite3.Connection, generated_at: str) -> bytes:
    works = db.list_hand_evaluated_works(conn)
    by_decision: dict[str, list[sqlite3.Row]] = {"include": [], "maybe": [], "exclude": []}
    for w in works:
        by_decision.setdefault(w["manual_decision"], []).append(w)

    wb = Workbook()
    ws = wb.active
    ws.title = "Handpicked sources"

    total_cols = len(_DECISION_ORDER) * _SECTION_WIDTH + (len(_DECISION_ORDER) - 1) * _GAP_WIDTH

    title_cell = ws.cell(row=_TITLE_ROW, column=1, value="Literature review — handpicked sources")
    title_cell.font = Font(bold=True, size=14)
    ws.merge_cells(start_row=_TITLE_ROW, start_column=1, end_row=_TITLE_ROW, end_column=total_cols)

    note_cell = ws.cell(
        row=_NOTE_ROW, column=1,
        value=(
            "This list was produced by manual review (Include / Maybe / Exclude), not automatic "
            f"ranking. Generated {generated_at}."
        ),
    )
    note_cell.font = Font(italic=True, size=10, color="666666")
    ws.merge_cells(start_row=_NOTE_ROW, start_column=1, end_row=_NOTE_ROW, end_column=total_cols)
    note_cell.alignment = Alignment(wrap_text=True)

    col = 1
    for decision in _DECISION_ORDER:
        label_col = col
        value_start = col + 1
        value_end = col + 2
        ws.column_dimensions[get_column_letter(label_col)].width = _LABEL_WIDTH
        ws.column_dimensions[get_column_letter(value_start)].width = _VALUE1_WIDTH
        ws.column_dimensions[get_column_letter(value_end)].width = _VALUE2_WIDTH
        if _GAP_WIDTH:
            ws.column_dimensions[get_column_letter(value_end + 1)].width = 3

        group = by_decision.get(decision, [])
        row = _SECTION_HEADER_ROW
        section_cell = ws.cell(row=row, column=label_col, value=f"{_DECISION_LABELS[decision]} ({len(group)})")
        section_cell.font = Font(bold=True, size=12, color="FFFFFF")
        section_cell.fill = PatternFill("solid", fgColor=_DECISION_COLORS[decision])
        ws.merge_cells(start_row=row, start_column=label_col, end_row=row, end_column=value_end)
        row += 2

        if not group:
            empty_cell = ws.cell(row=row, column=label_col, value="(none)")
            empty_cell.font = Font(italic=True, color="999999")
        else:
            for work in group:
                score_row = db.get_latest_topic_fit_score(conn, work["id"])
                block_end = _write_block(ws, row, work, score_row, label_col, value_start, value_end)
                _apply_block_border(ws, row, block_end - 1, label_col, value_end)
                row = block_end + _BLOCK_GAP_ROWS

        col += _SECTION_WIDTH + _GAP_WIDTH

    buffer = BytesIO()
    wb.save(buffer)
    return buffer.getvalue()
