"""Phase 5: extract + clean text from a fetched document (plan section 15).

Not required to be perfect (plan section 2.2 explicitly excludes "perfect
PDF extraction" and OCR from scope) -- this is best-effort text good enough
to feed the future local-LLM scoring stage (Phase 6), not a faithful layout
reconstruction.
"""
from __future__ import annotations

import re
import sqlite3
from pathlib import Path

from bs4 import BeautifulSoup
from pypdf import PdfReader
from pypdf.errors import PdfReadError

from . import db
from .config import Settings


class TextExtractionError(Exception):
    """Retryable/permanent extraction failure; caller decides which."""


def _clean_text(text: str) -> str:
    text = re.sub(r"[ \t]+", " ", text)
    text = re.sub(r"\n{3,}", "\n\n", text)
    return text.strip()


def extract_text_from_pdf(path: Path) -> str:
    try:
        reader = PdfReader(str(path))
        pages = [page.extract_text() or "" for page in reader.pages]
    except PdfReadError as exc:
        raise TextExtractionError(f"unreadable PDF: {exc}") from exc
    return _clean_text("\n\n".join(pages))


_DROP_TAGS = ["script", "style", "noscript", "svg", "iframe", "nav", "header", "footer", "aside", "form"]
_DROP_ROLES = ("navigation", "banner", "dialog")
_DROP_CLASS_ID = re.compile(r"cookie|consent|menu|breadcrumb", re.IGNORECASE)
_MAIN_MIN_CHARS = 500
_MENU_LINE_MAX = 20
_DATE = r"\d{1,2}\.\s?\d{1,2}\.\s?\d{4}|\d{4}-\d{2}-\d{2}"
_DATE_HINT_PATTERNS = [
    re.compile(rf"aktualizov\w*[^\d]{{0,60}}({_DATE})", re.IGNORECASE),
    re.compile(r'"dateModified"\s*:\s*"([^"]+)"'),
    re.compile(r'"datePublished"\s*:\s*"([^"]+)"'),
]
_DATE_META = ("article:modified_time", "article:published_time", "datemodified", "datepublished")


def _find_date_hint(html: str, soup: BeautifulSoup) -> str | None:
    for meta in soup.find_all("meta"):
        key = (meta.get("property") or meta.get("name") or meta.get("itemprop") or "").lower()
        if key in _DATE_META and meta.get("content"):
            return meta["content"].strip()
    for pattern in _DATE_HINT_PATTERNS:
        m = pattern.search(html)
        if m:
            return m.group(1).strip()
    return None


def extract_text_from_html(path: Path) -> str:
    html = path.read_text(encoding="utf-8", errors="replace")
    soup = BeautifulSoup(html, "html.parser")
    date_hint = _find_date_hint(html, soup)  # before stripping: schema JSON lives in <script>

    for tag in soup(_DROP_TAGS):
        tag.decompose()
    for tag in soup.select(", ".join(f'[role="{r}"]' for r in _DROP_ROLES)):
        tag.decompose()
    # snapshot first: decomposing a parent invalidates its already-listed children
    for tag in soup.find_all(True):
        if tag.decomposed or tag.name in ("html", "body"):  # <body class="menu-open"> is not a menu
            continue
        marker = " ".join(tag.get("class") or []) + " " + (tag.get("id") or "")
        if _DROP_CLASS_ID.search(marker):
            tag.decompose()

    root = soup
    for candidate in soup.select("main, article, [role=main]"):
        if len(candidate.get_text(strip=True)) >= _MAIN_MIN_CHARS:
            root = candidate
            break

    heading_texts = {h.get_text(" ", strip=True) for h in root.find_all(["h1", "h2", "h3", "h4"])}
    lines = []
    for line in root.get_text(separator="\n").splitlines():
        line = line.strip()
        # menu-like fragment; a short full sentence ("Zavolejte 112.") is content, not a menu item
        if 0 < len(line) < _MENU_LINE_MAX and line not in heading_texts and line[-1] not in ".!?:;":
            continue
        lines.append(line)
    text = _clean_text("\n".join(lines))
    return f"Date hint: {date_hint}\n{text}" if date_hint else text


def extract_text_from_file(path: Path) -> str:
    suffix = path.suffix.lower()
    if suffix == ".pdf":
        return extract_text_from_pdf(path)
    if suffix in (".html", ".htm"):
        return extract_text_from_html(path)
    raise TextExtractionError(f"no extractor for file type {suffix!r}")


async def extract_text(conn: sqlite3.Connection, settings: Settings, document_id: str) -> None:
    doc = conn.execute("SELECT * FROM documents WHERE id=?", (document_id,)).fetchone()
    if doc is None or not doc["file_path"]:
        return
    status = doc["text_extraction_status"] or ""
    if status == "done" or status.startswith("extract_failed"):
        return  # the raw file is gone by design; never mark a finished document failed again

    path = settings.resolve(doc["file_path"])
    if not path.exists():
        db.mark_document_extraction_failed(conn, document_id, "file missing on disk")
        return

    try:
        text = extract_text_from_file(path)[: settings.llm_scoring.max_evidence_chars]
        if not text.strip():
            db.mark_document_extraction_failed(conn, document_id, "extractor produced empty text")
            return

        out_path = path.with_suffix(".txt")
        out_path.write_text(text, encoding="utf-8")
        rel = str(out_path.relative_to(settings.config_dir)) if _is_relative(out_path, settings.config_dir) else str(out_path)
        db.mark_document_extracted(conn, document_id, rel)
    finally:
        # text only is kept; also after a failed extraction (the status stops any refetch)
        path.unlink(missing_ok=True)


def _is_relative(path: Path, base: Path) -> bool:
    try:
        path.relative_to(base)
        return True
    except ValueError:
        return False
