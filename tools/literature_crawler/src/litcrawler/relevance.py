"""Cheap non-LLM pre-filter (0-100) that decides fetch and score order (IZS-PLAN.md section 3).

Matches accent-stripped, lowercased stems so Czech inflections match
("vypadk" hits "výpadku"). Stem lists are written without diacritics; both
text and stems go through _norm().
"""
from __future__ import annotations

import unicodedata
from typing import Optional

from .hosts import host_class


def _norm(text: Optional[str]) -> str:
    decomposed = unicodedata.normalize("NFKD", (text or "").lower())
    return "".join(c for c in decomposed if not unicodedata.combining(c))


def _stems(*stems: str) -> list[str]:
    return [_norm(s) for s in stems]


# Crisis / topic stems (CS, EN, DE, SK). No bare numbers: "150" would hit "150 g".
_CRISIS = _stems(
    "72 hodin", "72 hours", "72 stunden", "72 tuntia", "blackout", "vypadk", "vypadek",
    "kriz", "crisis", "krisen", "krise", "ochrana obyvatel", "ochranu obyvatel",
    "ochrane obyvatel", "civil protection", "bevolkerungsschutz", "prvni pomoc", "first aid",
    "erste hilfe", "prva pomoc", "resuscitac", "evakuac", "evacuat", "evakuier", "ukryt",
    "shelter", "schutzraum", "zasob", "stockpil", "vorrat", "nouzov", "emergency", "notfall",
    "preparedness", "vorsorge", "pripravenost", "pitna voda", "drinking water", "trinkwasser",
    "potravin", "vareni", "vytapeni", "hygien", "lekarnick", "chronick", "radiac", "havari",
    "domacnost", "household", "haushalt", "senior",
)
_GUIDANCE = _stems(
    "priruck", "postup", "doporuc", "metodik", "navod", "pokyn", "checklist", "guideline",
    "handbook", "manual", "leitfaden", "ratgeber", "empfehlung", "odporuc", "co delat",
    "jak se pripravit", "what to do", "how to",
)
_NEWS = _stems("komentar", "nazor", "reportaz", "tiskova zprava")
_THESIS = _stems("diplomov", "bakalarsk", "thesis", "disertac")


def _has(text: str, stems: list[str]) -> bool:
    return any(s in text for s in stems)


def score_candidate(
    title: Optional[str],
    abstract: Optional[str] = None,
    source_type: Optional[str] = None,
    year: Optional[int] = None,
    url: Optional[str] = None,
) -> float:
    t, a = _norm(title), _norm(abstract)
    guidance_title = _has(t, _GUIDANCE)
    score = 0.0
    score += 30 if _has(t, _CRISIS) else 0
    score += 20 if guidance_title else 0
    score += 15 if _has(a, _CRISIS) else 0
    score += 10 if _has(a, _GUIDANCE) else 0
    score += {"cz_official": 25, "eu_official": 15}.get(host_class(url), 0)
    if year and year >= 2018:
        score += 3
    if _has(t, _NEWS) and not guidance_title:
        score -= 15
    if _has(t, _THESIS):
        score -= 10
    return max(0.0, min(100.0, score))
