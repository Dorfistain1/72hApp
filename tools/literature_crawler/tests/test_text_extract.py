"""Phase 5: text extraction from fetched PDF/HTML documents (plan section 15)."""
from pathlib import Path

import pytest

from litcrawler import db
from litcrawler.config import Settings
from litcrawler.dedupe import upsert_work
from litcrawler.models import CandidateWork
from litcrawler.text_extract import (
    TextExtractionError,
    extract_text,
    extract_text_from_html,
    extract_text_from_pdf,
)


def _minimal_pdf_bytes(text: str) -> bytes:
    """Hand-built minimal single-page PDF with one Tj text run -- avoids
    pulling in a PDF-writing library just for test fixtures."""
    objects = [
        b"<</Type/Catalog/Pages 2 0 R>>",
        b"<</Type/Pages/Kids[3 0 R]/Count 1>>",
        b"<</Type/Page/Parent 2 0 R/Resources<</Font<</F1 4 0 R>>>>/MediaBox[0 0 200 200]/Contents 5 0 R>>",
        b"<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>",
    ]
    stream_content = f"BT /F1 24 Tf 10 100 Td ({text}) Tj ET".encode("latin-1")
    objects.append(b"<</Length %d>>\nstream\n" % len(stream_content) + stream_content + b"\nendstream")

    out = bytearray(b"%PDF-1.4\n")
    offsets = [0]
    for i, obj in enumerate(objects, start=1):
        offsets.append(len(out))
        out += f"{i} 0 obj".encode() + b"\n" + obj + b"\nendobj\n"
    xref_offset = len(out)
    out += f"xref\n0 {len(objects) + 1}\n".encode() + b"0000000000 65535 f \n"
    for off in offsets[1:]:
        out += f"{off:010d} 00000 n \n".encode()
    out += f"trailer<</Size {len(objects) + 1}/Root 1 0 R>>\nstartxref\n{xref_offset}\n%%EOF".encode()
    return bytes(out)


def test_extract_text_from_pdf(tmp_path):
    path = tmp_path / "paper.pdf"
    path.write_bytes(_minimal_pdf_bytes("Hello Requirements Engineering"))
    text = extract_text_from_pdf(path)
    assert "Hello Requirements Engineering" in text


def test_extract_text_from_corrupt_pdf_raises_retryable_error(tmp_path):
    path = tmp_path / "broken.pdf"
    path.write_bytes(b"not a real pdf at all")
    with pytest.raises(TextExtractionError):
        extract_text_from_pdf(path)


def test_extract_text_from_html_strips_scripts_and_nav():
    html = tmp_html = """
    <html><body>
    <nav>Site nav</nav>
    <script>evil()</script>
    <article><h1>LLMs for Requirements</h1><p>Core content here.</p></article>
    <footer>copyright</footer>
    </body></html>
    """
    import tempfile
    with tempfile.TemporaryDirectory() as d:
        path = Path(d) / "page.html"
        path.write_text(html, encoding="utf-8")
        text = extract_text_from_html(path)
    assert "Core content here." in text
    assert "Site nav" not in text
    assert "evil()" not in text
    assert "copyright" not in text


@pytest.mark.asyncio
async def test_extract_text_updates_document_row_end_to_end(conn, tmp_path):
    settings = Settings()
    settings.config_dir = tmp_path

    work_id, _ = upsert_work(conn, CandidateWork(title="Extracted Paper", provider="test"))
    doc_id = db.ensure_document(conn, work_id)

    docs_dir = tmp_path / "data" / "documents"
    docs_dir.mkdir(parents=True)
    pdf_path = docs_dir / f"{work_id}.pdf"
    pdf_path.write_bytes(_minimal_pdf_bytes("Extracted text body"))
    db.mark_document_fetched(
        conn, doc_id, file_path=str(pdf_path.relative_to(tmp_path)), sha256="deadbeef", mime_type="application/pdf"
    )

    await extract_text(conn, settings, doc_id)

    row = conn.execute("SELECT * FROM documents WHERE id=?", (doc_id,)).fetchone()
    assert row["text_extraction_status"] == "done"
    assert row["extracted_text_path"] is not None
    extracted = (tmp_path / row["extracted_text_path"]).read_text(encoding="utf-8")
    assert "Extracted text body" in extracted


@pytest.mark.asyncio
async def test_extract_text_marks_failed_when_file_missing(conn, tmp_path):
    settings = Settings()
    settings.config_dir = tmp_path

    work_id, _ = upsert_work(conn, CandidateWork(title="Missing File Paper", provider="test"))
    doc_id = db.ensure_document(conn, work_id)
    db.mark_document_fetched(
        conn, doc_id, file_path="data/documents/does_not_exist.pdf", sha256="x", mime_type="application/pdf"
    )

    await extract_text(conn, settings, doc_id)

    row = conn.execute("SELECT text_extraction_status FROM documents WHERE id=?", (doc_id,)).fetchone()
    assert row["text_extraction_status"].startswith("extract_failed")


def _html_text(tmp_path, html: str) -> str:
    path = tmp_path / "page.html"
    path.write_text(html, encoding="utf-8")
    return extract_text_from_html(path)


def test_html_drops_boilerplate_prefers_main_and_menu_lines(tmp_path):
    body = "Pitná voda: na osobu počítejte tři litry denně a skladujte ji v uzavřených nádobách. " * 8
    html = f"""<html><body>
    <div class="cookie-banner">Souhlasíte s cookies</div>
    <div id="main-menu"><a>Domů</a><a>Kontakt</a></div>
    <aside>Reklama bokem</aside><form>Hledat</form>
    <div role="dialog">Dialog</div><div role="navigation">Navigace</div>
    <p>Mimo main kratky text.</p>
    <main><h2>Zásoby</h2><p>Menu</p><p>{body}</p></main></body></html>"""
    text = _html_text(tmp_path, html)
    assert "Pitná voda" in text and "Zásoby" in text
    for dropped in ("cookies", "Domů", "Reklama", "Hledat", "Dialog", "Navigace", "Mimo main", "Menu"):
        assert dropped not in text


def test_html_keeps_everything_when_main_is_short(tmp_path):
    text = _html_text(tmp_path, "<body><main>Krátké.</main><p>Zbytek stránky je tady delší věta.</p></body>")
    assert "Zbytek stránky" in text


def test_html_date_hint_from_czech_text_schema_and_meta(tmp_path):
    assert _html_text(tmp_path, "<body><p>Aktualizováno: 3. 5. 2025</p><p>Dlouhý odstavec textu o evakuaci.</p></body>").startswith(
        "Date hint: 3. 5. 2025\n"
    )
    schema = '<script type="application/ld+json">{"dateModified": "2024-11-02T10:00:00Z"}</script><p>Dlouhý odstavec textu o vodě.</p>'
    assert _html_text(tmp_path, f"<body>{schema}</body>").startswith("Date hint: 2024-11-02T10:00:00Z\n")
    meta = '<head><meta property="article:modified_time" content="2023-01-05"></head><body><p>Dlouhý odstavec textu o jódu.</p></body>'
    assert _html_text(tmp_path, meta).startswith("Date hint: 2023-01-05\n")
    assert not _html_text(tmp_path, "<body><p>Dlouhý odstavec bez data o hygieně.</p></body>").startswith("Date hint")


def _fetched_doc(conn, tmp_path, name, content: bytes):
    settings = Settings()
    settings.config_dir = tmp_path
    work_id, _ = upsert_work(conn, CandidateWork(title=f"Doc {name}", provider="test"))
    doc_id = db.ensure_document(conn, work_id)
    docs = tmp_path / "data" / "documents"
    docs.mkdir(parents=True, exist_ok=True)
    raw = docs / name
    raw.write_bytes(content)
    db.mark_document_fetched(conn, doc_id, file_path=str(raw.relative_to(tmp_path)), sha256="x", mime_type="text/html")
    return settings, doc_id, raw


@pytest.mark.asyncio
async def test_extract_caps_text_and_deletes_raw_file(conn, tmp_path):
    settings, doc_id, raw = _fetched_doc(conn, tmp_path, "a.html", ("<body><p>" + "slovo " * 5000 + "</p></body>").encode())
    settings.llm_scoring.max_evidence_chars = 300

    await extract_text(conn, settings, doc_id)

    row = conn.execute("SELECT * FROM documents WHERE id=?", (doc_id,)).fetchone()
    assert row["text_extraction_status"] == "done"
    assert len((tmp_path / row["extracted_text_path"]).read_text(encoding="utf-8")) <= 300
    assert not raw.exists()


@pytest.mark.asyncio
async def test_extract_deletes_raw_file_after_failure_and_does_not_flip_status_on_rerun(conn, tmp_path):
    settings, doc_id, raw = _fetched_doc(conn, tmp_path, "b.pdf", b"not a pdf")

    with pytest.raises(TextExtractionError):
        await extract_text(conn, settings, doc_id)
    assert not raw.exists()
    db.mark_document_extraction_failed(conn, doc_id, "unreadable")

    await extract_text(conn, settings, doc_id)  # raw file is gone: must stay 'extract_failed:unreadable'
    row = conn.execute("SELECT text_extraction_status FROM documents WHERE id=?", (doc_id,)).fetchone()
    assert row["text_extraction_status"] == "extract_failed:unreadable"
