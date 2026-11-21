"""Phase 5: document fetch (plan section 15). Uses httpx.MockTransport so no
real network calls happen in tests."""
import httpx
import pytest

from litcrawler import db, document_fetch
from litcrawler.config import Settings
from litcrawler.dedupe import upsert_work
from litcrawler.document_fetch import DocumentFetchError, fetch_document
from litcrawler.models import CandidateUrl, CandidateWork


PUBLIC_IP = "93.184.216.34"
_RESOLVER_TABLE: dict[str, list[str]] = {}


@pytest.fixture(autouse=True)
def _stub_resolver(monkeypatch):
    """No real DNS in tests: every host is public unless a test says otherwise."""
    _RESOLVER_TABLE.clear()

    async def fake_resolve(host: str) -> list[str]:
        return _RESOLVER_TABLE.get(host, [PUBLIC_IP])

    monkeypatch.setattr(document_fetch, "_resolve", fake_resolve)


def _settings(tmp_path) -> Settings:
    s = Settings()
    s.config_dir = tmp_path
    return s


def _work_with_pdf_url(conn, url: str) -> str:
    work_id, _ = upsert_work(
        conn,
        CandidateWork(title="Fetchable Paper", urls=[CandidateUrl(url=url, url_type="pdf")], provider="test"),
    )
    return work_id


@pytest.mark.asyncio
async def test_fetch_document_downloads_pdf_and_records_sha256(conn, tmp_path):
    pdf_bytes = b"%PDF-1.4 fake but good enough for a byte-identity check"

    def handler(request: httpx.Request) -> httpx.Response:
        assert request.url.path == "/paper.pdf"
        return httpx.Response(200, content=pdf_bytes, headers={"content-type": "application/pdf"})

    work_id = _work_with_pdf_url(conn, "https://example.org/paper.pdf")
    settings = _settings(tmp_path)

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        doc_id = await fetch_document(conn, settings, client, work_id)

    assert doc_id is not None
    row = conn.execute("SELECT * FROM documents WHERE id=?", (doc_id,)).fetchone()
    assert row["mime_type"] == "application/pdf"
    assert row["text_extraction_status"] == "pending"
    saved = tmp_path / row["file_path"]
    assert saved.read_bytes() == pdf_bytes

    import hashlib
    assert row["sha256"] == hashlib.sha256(pdf_bytes).hexdigest()


@pytest.mark.asyncio
async def test_fetch_document_with_no_known_url_marks_failed_without_network_call(conn, tmp_path):
    calls = []

    def handler(request: httpx.Request) -> httpx.Response:
        calls.append(request)
        return httpx.Response(200)

    work_id, _ = upsert_work(conn, CandidateWork(title="No URL Paper", provider="test"))
    settings = _settings(tmp_path)

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        doc_id = await fetch_document(conn, settings, client, work_id)

    assert doc_id is not None
    assert calls == []
    row = conn.execute("SELECT text_extraction_status FROM documents WHERE id=?", (doc_id,)).fetchone()
    assert row["text_extraction_status"].startswith("fetch_failed")


@pytest.mark.asyncio
async def test_fetch_document_rejects_disallowed_content_type(conn, tmp_path):
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, content=b"<xml/>", headers={"content-type": "application/xml"})

    work_id = _work_with_pdf_url(conn, "https://example.org/notreally.pdf")
    settings = _settings(tmp_path)

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        with pytest.raises(DocumentFetchError, match="unsupported content-type"):
            await fetch_document(conn, settings, client, work_id)


@pytest.mark.asyncio
async def test_fetch_document_rejects_oversized_content_length(conn, tmp_path):
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            200, content=b"x" * 10, headers={"content-type": "application/pdf", "content-length": str(10**9)}
        )

    work_id = _work_with_pdf_url(conn, "https://example.org/huge.pdf")
    settings = _settings(tmp_path)
    settings.documents.max_file_size_mb = 1

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        with pytest.raises(DocumentFetchError, match="too large"):
            await fetch_document(conn, settings, client, work_id)


@pytest.mark.asyncio
async def test_fetch_document_rejects_empty_response_body(conn, tmp_path):
    """Some publisher DOI-resolver redirects (e.g. IEEE Xplore) return 200
    with an empty body to non-browser clients -- caught live during Phase 5
    testing, where OpenAlex's own pdf_url for an IEEE Access paper was a DOI
    link that resolved to a 0-byte page instead of a real PDF."""

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, content=b"", headers={"content-type": "text/html"})

    work_id = _work_with_pdf_url(conn, "https://doi.org/10.1109/access.2024.0000000")
    settings = _settings(tmp_path)

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        with pytest.raises(DocumentFetchError, match="empty response body"):
            await fetch_document(conn, settings, client, work_id)

    assert conn.execute("SELECT COUNT(*) FROM documents").fetchone()[0] == 1
    saved_files = list((tmp_path / "data" / "documents").glob("*")) if (tmp_path / "data" / "documents").exists() else []
    assert saved_files == []


@pytest.mark.asyncio
async def test_fetch_document_raises_on_http_error_status(conn, tmp_path):
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(404)

    work_id = _work_with_pdf_url(conn, "https://example.org/missing.pdf")
    settings = _settings(tmp_path)

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        with pytest.raises(DocumentFetchError, match="HTTP 404"):
            await fetch_document(conn, settings, client, work_id)


@pytest.mark.asyncio
async def test_fetch_document_prefers_explicit_pdf_url_over_urls_table(conn, tmp_path):
    seen_paths = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen_paths.append(request.url.path)
        return httpx.Response(200, content=b"%PDF-ok", headers={"content-type": "application/pdf"})

    work_id = _work_with_pdf_url(conn, "https://example.org/from-metadata.pdf")
    settings = _settings(tmp_path)

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        await fetch_document(conn, settings, client, work_id)

    assert seen_paths == ["/from-metadata.pdf"]


def _never_called(request: httpx.Request) -> httpx.Response:
    raise AssertionError(f"network must not be touched: {request.url}")


@pytest.mark.asyncio
@pytest.mark.parametrize("url", ["ftp://example.org/a.pdf", "file:///etc/passwd", "gopher://example.org/x"])
async def test_fetch_refuses_non_http_scheme(conn, tmp_path, url):
    work_id = _work_with_pdf_url(conn, url)
    async with httpx.AsyncClient(transport=httpx.MockTransport(_never_called)) as client:
        with pytest.raises(DocumentFetchError, match="scheme"):
            await fetch_document(conn, _settings(tmp_path), client, work_id)


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "addr", ["10.0.0.5", "192.168.1.1", "172.16.0.1", "169.254.169.254", "224.0.0.1", "0.0.0.0", "240.0.0.1", "::1", "fe80::1", "fc00::1"]
)
async def test_fetch_refuses_non_public_addresses(conn, tmp_path, addr):
    _RESOLVER_TABLE["internal.example"] = [PUBLIC_IP, addr]  # one bad result among good ones is enough
    work_id = _work_with_pdf_url(conn, "https://internal.example/x.pdf")
    async with httpx.AsyncClient(transport=httpx.MockTransport(_never_called)) as client:
        with pytest.raises(DocumentFetchError, match="non-public"):
            await fetch_document(conn, _settings(tmp_path), client, work_id)


@pytest.mark.asyncio
async def test_fetch_refuses_literal_loopback_url(conn, tmp_path):
    _RESOLVER_TABLE["127.0.0.1"] = ["127.0.0.1"]
    work_id = _work_with_pdf_url(conn, "http://127.0.0.1:8765/secret")
    async with httpx.AsyncClient(transport=httpx.MockTransport(_never_called)) as client:
        with pytest.raises(DocumentFetchError, match="non-public"):
            await fetch_document(conn, _settings(tmp_path), client, work_id)


@pytest.mark.asyncio
async def test_fetch_refuses_redirect_to_private_ip_and_follows_safe_redirect(conn, tmp_path):
    _RESOLVER_TABLE["evil.example"] = ["10.1.2.3"]
    hits = []

    def handler(request: httpx.Request) -> httpx.Response:
        hits.append(request.url.host)
        if request.url.host == "good.example" and request.url.path == "/start":
            return httpx.Response(302, headers={"location": "/real.pdf"})
        if request.url.host == "good.example" and request.url.path == "/real.pdf":
            return httpx.Response(200, content=b"%PDF-ok", headers={"content-type": "application/pdf"})
        if request.url.host == "good.example" and request.url.path == "/bounce":
            return httpx.Response(302, headers={"location": "http://evil.example/admin"})
        raise AssertionError(request.url)

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        ok = _work_with_pdf_url(conn, "https://good.example/start")
        assert await fetch_document(conn, _settings(tmp_path), client, ok)

        bad, _ = upsert_work(
            conn, CandidateWork(title="Bounce", urls=[CandidateUrl(url="https://good.example/bounce", url_type="pdf")], provider="t")
        )
        with pytest.raises(DocumentFetchError, match="non-public"):
            await fetch_document(conn, _settings(tmp_path), client, bad)

    assert "evil.example" not in hits


@pytest.mark.asyncio
async def test_fetch_gives_up_after_five_redirects(conn, tmp_path):
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(302, headers={"location": "/again"})

    work_id = _work_with_pdf_url(conn, "https://loop.example/start")
    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        with pytest.raises(DocumentFetchError, match="redirects"):
            await fetch_document(conn, _settings(tmp_path), client, work_id)


@pytest.mark.asyncio
async def test_fetch_does_not_refetch_an_extracted_or_failed_document(conn, tmp_path):
    work_id = _work_with_pdf_url(conn, "https://example.org/once.pdf")
    doc_id = db.ensure_document(conn, work_id)
    async with httpx.AsyncClient(transport=httpx.MockTransport(_never_called)) as client:
        db.mark_document_extracted(conn, doc_id, "data/documents/x.txt")
        assert await fetch_document(conn, _settings(tmp_path), client, work_id) == doc_id
        db.mark_document_extraction_failed(conn, doc_id, "bad")
        assert await fetch_document(conn, _settings(tmp_path), client, work_id) == doc_id
