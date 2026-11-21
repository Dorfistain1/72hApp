from collections import Counter

from litcrawler.queries import generate_queries
from litcrawler.relevance import _norm, score_candidate


def test_query_counts_and_no_duplicates():
    queries = generate_queries()
    counts = Counter(q.family for q in queries)
    assert counts == {"seed_cs": 14, "web_cs": 65, "web_eu": 16, "acad": 15}
    assert len({(q.text, q.language) for q in queries}) == len(queries)
    prio = {q.family: q.priority for q in queries}
    assert prio == {"seed_cs": 100, "web_cs": 80, "web_eu": 70, "acad": 50}
    assert {q.language for q in queries if q.family == "web_eu"} == {"en"}


def test_site_seeds_and_erc_2025_present():
    texts = {q.text for q in generate_queries()}
    assert "site:hzscr.gov.cz ochrana obyvatelstva příprava domácnosti" in texts
    assert "site:cprguidelines.eu first aid" in texts
    assert "site:72h.gov.cz pitná voda zásoby" in texts
    assert any("ERC Guidelines 2025" in t for t in texts)
    assert not any("2021" in t for t in texts)


def test_norm_strips_diacritics_and_case():
    assert _norm("Výpadek PROUDU, Evakuační Zavazadlo") == "vypadek proudu, evakuacni zavazadlo"
    assert _norm(None) == ""


def test_inflected_czech_matches_stems():
    inflected = score_candidate("Co dělat při dlouhém výpadku elektřiny", "", None, None)
    unrelated = score_candidate("Jak vybrat nový notebook", "", None, None)
    assert inflected >= 30
    assert unrelated == 0


def test_guidance_and_snippet_points_add_up():
    both = score_candidate("Příručka: zásoby na 72 hodin", "doporučený postup při krizi")
    assert both == 30 + 20 + 15 + 10


def test_other_languages_match():
    assert score_candidate("Notfall checklist for households") >= 50
    assert score_candidate("Čo robiť v prípade krízy") >= 30


def test_no_bare_number_anchor():
    assert score_candidate("Recept: 150 g mouky") == 0


def test_host_bonus_and_year():
    base = score_candidate("Evakuace obyvatel")
    assert score_candidate("Evakuace obyvatel", url="https://www.hzscr.gov.cz/x.pdf") == base + 25
    assert score_candidate("Evakuace obyvatel", url="https://commission.europa.eu/a") == base + 15
    assert score_candidate("Evakuace obyvatel", url="https://example.com/a") == base
    assert score_candidate("Evakuace obyvatel", year=2019) == base + 3


def test_penalties_for_news_and_thesis():
    assert score_candidate("Komentář: výpadek proudu") == 30 - 15
    assert score_candidate("Komentář: výpadek proudu, příručka") == 50  # guidance cancels news penalty
    assert score_candidate("Diplomová práce o výpadku proudu") == 30 - 10


def test_clamped_0_to_100():
    assert score_candidate("Komentář diplomová práce") == 0
    s = score_candidate(
        "Příručka evakuace zásoby 72 hodin", "krize postup doporučení",
        year=2025, url="https://hzscr.gov.cz/a",
    )
    assert s == 100


def test_web_families_go_to_browser_providers_and_acad_to_api_providers():
    from litcrawler.queries import provider_allowed

    assert provider_allowed("web_cs", "duckduckgo") and not provider_allowed("web_cs", "openalex")
    assert provider_allowed("seed_cs", "duckduckgo") and not provider_allowed("seed_cs", "crossref")
    assert provider_allowed("acad", "openalex") and not provider_allowed("acad", "duckduckgo")

