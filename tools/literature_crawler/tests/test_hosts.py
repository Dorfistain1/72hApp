from litcrawler.hosts import host_class, host_of, is_cz_host


def test_host_of_strips_www_and_lowercases():
    assert host_of("https://WWW.HZSCR.gov.cz/x?y=1") == "hzscr.gov.cz"
    assert host_of(None) == ""


def test_cz_official_exact_and_subdomain_and_rule():
    assert host_class("https://www.hzscr.gov.cz/a.pdf") == "cz_official"
    assert host_class("https://kraj.hzscr.gov.cz/") == "cz_official"
    assert host_class("https://anything.gov.cz/") == "cz_official"  # *.gov.cz rule


def test_eu_official():
    assert host_class("https://commission.europa.eu/x") == "eu_official"
    assert host_class("https://cprguidelines.eu/") == "eu_official"


def test_dot_boundary_not_substring():
    assert host_class("https://evilgov.cz/") == "other"
    assert host_class("https://notmv.gov.cz.example.com/") == "other"


def test_other_and_cz_tld():
    assert host_class("https://example.com/") == "other"
    assert host_class("https://praha1.cz/") == "other"
    assert is_cz_host("https://praha1.cz/")
    assert not is_cz_host("https://example.com/")
