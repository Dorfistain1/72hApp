"""Host classes for the 72hApp source search (see IZS-PLAN.md section 1).

A host is the netloc of a URL, lowercased, `www.` stripped. It matches an entry
if it equals it or ends with "." + entry. Anything not listed is "other".
Authors extend these lists from the "frequent other hosts" report.
"""
from __future__ import annotations

from typing import Optional
from urllib.parse import urlparse

CZ_OFFICIAL = [
    "gov.cz",  # rule: any *.gov.cz
    "hzscr.gov.cz", "mv.gov.cz", "72h.gov.cz", "mzd.gov.cz", "krizport.cz",
    "cervenykriz.eu", "sukl.gov.cz", "szpi.gov.cz", "mzp.gov.cz",
    # unverified, from general knowledge; remove after a first run if they yield nothing
    "policie.cz", "sujb.gov.cz", "szu.cz", "chmi.cz", "ceps.cz", "zachranka.cz",
    "svscr.cz", "uzis.cz",
]
EU_OFFICIAL = [
    "europa.eu",  # rule: any *.europa.eu
    "cprguidelines.eu", "erc.edu", "who.int", "72tuntia.fi",
    "minv.sk", "bbk.bund.de", "dinsakerhet.se",
]


def host_of(url: Optional[str]) -> str:
    if not url:
        return ""
    host = (urlparse(url if "//" in url else "//" + url).hostname or "").lower()
    return host[4:] if host.startswith("www.") else host


def _matches(host: str, entries: list[str]) -> bool:
    return any(host == e or host.endswith("." + e) for e in entries)


def host_class(url: Optional[str]) -> str:
    """'cz_official', 'eu_official' or 'other'."""
    host = host_of(url)
    if _matches(host, CZ_OFFICIAL):
        return "cz_official"
    if _matches(host, EU_OFFICIAL):
        return "eu_official"
    return "other"


def is_cz_host(url: Optional[str]) -> bool:
    """True for any .cz host (a municipality or hospital is not penalised for Czech applicability)."""
    host = host_of(url)
    return host == "cz" or host.endswith(".cz")
