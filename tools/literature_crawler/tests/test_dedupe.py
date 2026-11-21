from litcrawler.dedupe import normalize_doi, normalize_title, title_fingerprint, upsert_work
from litcrawler.models import CandidateIdentifier, CandidateWork


def test_normalize_doi_strips_prefixes():
    assert normalize_doi("https://doi.org/10.1145/XYZ.123") == "10.1145/xyz.123"
    assert normalize_doi("doi:10.1/ABC") == "10.1/abc"
    assert normalize_doi(None) is None


def test_normalize_title_strips_punctuation_and_case():
    assert normalize_title("Large Language Models: A Survey!") == "large language models a survey"


def test_same_paper_via_doi_openalex_crossref_and_title_dedupes_to_one_work(conn):
    doi = "10.1000/example"
    via_openalex = CandidateWork(
        title="LLMs for Requirements Engineering",
        doi=doi,
        year=2024,
        authors=["Jane Doe"],
        identifiers=[CandidateIdentifier(scheme="openalex", value="W123")],
        provider="openalex",
    )
    via_crossref = CandidateWork(
        title="LLMs for Requirements Engineering",
        doi=f"https://doi.org/{doi}",
        year=2024,
        authors=["Jane Doe"],
        provider="crossref",
    )
    via_web_search_slightly_different_title = CandidateWork(
        title="LLMs for Requirements Engineering.",
        doi=None,
        year=2024,
        authors=["Jane Doe"],
        provider="google_web",
    )

    id1, created1 = upsert_work(conn, via_openalex)
    id2, created2 = upsert_work(conn, via_crossref)
    id3, created3 = upsert_work(conn, via_web_search_slightly_different_title)

    assert created1 is True
    assert created2 is False
    assert created3 is False
    assert id1 == id2 == id3

    idents = conn.execute(
        "SELECT scheme, value FROM identifiers WHERE work_id=? ORDER BY scheme", (id1,)
    ).fetchall()
    schemes = {r["scheme"] for r in idents}
    assert "doi" in schemes
    assert "openalex" in schemes


def test_fuzzy_title_alone_does_not_merge_without_year_or_author_match(conn):
    a = CandidateWork(title="Requirements Engineering with LLMs", year=2023, authors=["A Author"], provider="x")
    b = CandidateWork(title="Requirements Engineering with LLMs", year=2019, authors=["B Author"], provider="y")
    id_a, _ = upsert_work(conn, a)
    id_b, _ = upsert_work(conn, b)
    assert id_a != id_b


def test_title_fingerprint_stable_for_minor_variation():
    fp1 = title_fingerprint("LLMs for Requirements Engineering", 2024, "Jane Doe")
    fp2 = title_fingerprint("LLMs for Requirements Engineering.", 2024, "Jane Doe")
    assert fp1 == fp2
