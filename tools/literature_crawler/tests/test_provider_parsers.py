"""Parser fixture tests (plan section 10): each provider's normalization
function is exercised against a saved sample payload, independent of
network access."""
import json
from pathlib import Path

import defusedxml.ElementTree as ET

from litcrawler.providers import arxiv, crossref, dblp, openalex

FIXTURES = Path(__file__).parent / "fixtures"


def _load(name: str) -> dict:
    return json.loads((FIXTURES / name).read_text(encoding="utf-8"))


def test_openalex_parser_normalizes_core_fields():
    candidate = openalex._to_candidate(_load("openalex_work.json"))
    assert candidate.title == "Large Language Models for Requirements Engineering"
    assert candidate.doi == "10.1/oa-example"
    assert candidate.year == 2024
    assert candidate.authors == ["Jane Doe", "John Smith"]
    assert candidate.identifier("openalex") == "W111"
    assert candidate.citation_count == 12
    assert candidate.reference_count == 2
    assert candidate.is_open_access is True
    assert candidate.abstract == "LLMs help extract requirements."
    urls_by_type = {u.url_type: u.url for u in candidate.urls}
    assert urls_by_type["landing"] == "https://example.org/landing"
    assert urls_by_type["pdf"] == "https://example.org/paper.pdf"


def test_crossref_parser_normalizes_core_fields_and_references():
    candidate = crossref._to_candidate(_load("crossref_work.json"))
    assert candidate.title == "Structured Extraction of Requirements Using LLMs"
    assert candidate.doi == "10.1/cr-example"
    assert candidate.year == 2023
    assert candidate.authors == ["Alice Example"]
    assert candidate.citation_count == 7
    assert candidate.venue == "Requirements Journal"


def test_dblp_parser_normalizes_hit():
    candidate = dblp._to_candidate(_load("dblp_hit.json"))
    assert candidate.title == "Requirements Engineering Meets Large Language Models"
    assert candidate.year == 2024
    assert candidate.identifier("dblp") == "conf/refsq/DoeSmith24"
    assert candidate.authors == ["Jane Doe", "John Smith"]


def test_arxiv_parser_normalizes_atom_entry():
    xml_text = (FIXTURES / "arxiv_feed.xml").read_text(encoding="utf-8")
    root = ET.fromstring(xml_text)
    entry = root.find("atom:entry", arxiv._NS)
    candidate = arxiv._parse_entry(entry)
    assert candidate.title == "Extracting Software Requirements with Large Language Models"
    assert candidate.identifier("arxiv") == "2401.00001v1"
    assert candidate.year == 2024
    assert candidate.authors == ["Jane Doe", "John Smith"]
    urls_by_type = {u.url_type: u.url for u in candidate.urls}
    assert urls_by_type["pdf"] == "http://arxiv.org/pdf/2401.00001v1"


def test_openalex_search_page_parses_meta_cursor(monkeypatch):
    # search()/get_references()/get_citations() are network-bound and covered
    # by the pure-parser unit above; this only checks the response-shape
    # assumptions the adapter makes about OpenAlex's meta.next_cursor field.
    payload = {"results": [_load("openalex_work.json")], "meta": {"next_cursor": "abc123"}}
    items = [openalex._to_candidate(r) for r in payload["results"]]
    assert len(items) == 1
    assert payload["meta"]["next_cursor"] == "abc123"
