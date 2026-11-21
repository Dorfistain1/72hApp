"""Query bank for the 72hApp source search (IZS-PLAN.md section 4).

All queries run on DuckDuckGo only. Hosts in `site:` queries are literals here;
the host classes used for scoring live in hosts.py.
"""
from __future__ import annotations

from dataclasses import dataclass

# (slug, Czech head term) for the 13 card topics (plan section 2).
TOPICS = [
    ("water", "pitná voda zásoby"),
    ("food", "zásoby potravin"),
    ("heat-cooking", "vaření a vytápění bez elektřiny"),
    ("power-light", "výpadek proudu blackout"),
    ("hygiene", "hygiena nouzová toaleta"),
    ("first-aid", "první pomoc resuscitace"),
    ("medication", "léky chronicky nemocní lékárnička"),
    ("comms-warning", "varování obyvatelstva tísňové volání 112"),
    ("docs-evac-bag", "evakuační zavazadlo doklady"),
    ("evacuation-shelter", "evakuace ukrytí obyvatelstva"),
    ("vulnerable", "děti senioři zdravotní postižení krize"),
    ("pets", "domácí zvířata evakuace"),
    ("hazards", "radiační chemická havárie jód"),
]

TOPIC_TEMPLATES = [
    "{head}",
    "{head} příručka postup",
    "site:hzscr.gov.cz {head}",
    "site:72h.gov.cz {head}",
    "site:mv.gov.cz {head}",
]

SEED_CS = [
    "72 hodin příručka",
    "jak se připravit na dlouhodobý výpadek elektřiny",
    "site:hzscr.gov.cz ochrana obyvatelstva příprava domácnosti",
    "site:cervenykriz.eu první pomoc",
    "site:sukl.gov.cz léky zásoba krize",
    "site:szpi.gov.cz zásoby potravin",
    "site:sujb.gov.cz jód radiační havárie",
    "site:ceps.cz blackout",
    "site:krizport.cz příprava obyvatel",
    "site:zachranka.cz první pomoc resuscitace",
    "site:mzp.gov.cz havárie nebezpečné látky ochrana obyvatel",
    "evakuační zavazadlo co zabalit",
    "nouzové zásoby domácnost doporučení HZS",
    "varování obyvatelstva siréna co dělat",
]

SEED_EU = [
    "Preparedness Union Strategy 72 hours household kit",
    "ERC Guidelines 2025 first aid lay rescuers",
    "ERC Guidelines 2025 basic life support",
    "site:cprguidelines.eu first aid",
    "site:72tuntia.fi emergency preparedness",
    "site:72tuntia.fi power outage",
    "site:bbk.bund.de Notfallvorsorge Checkliste",
    "site:bbk.bund.de Vorsorge Trinkwasser Notvorrat",
    "site:dinsakerhet.se krisberedskap",
    "site:dinsakerhet.se hemberedskap vatten mat",
    "site:minv.sk čo robiť v prípade krízy",
    "site:commission.europa.eu household preparedness 72 hours",
    "site:civil-protection-humanitarian-aid.ec.europa.eu preparedness kit",
    "site:europa.eu 72 hours emergency kit citizens",
    "site:who.int emergency kit household",
    "EU stockpiling strategy citizens preparedness",
]


@dataclass(frozen=True)
class GeneratedQuery:
    text: str
    family: str
    language: str
    priority: int


# Plain-keyword queries for the scholarly API providers (OpenAlex, Crossref). They find
# guideline and evidence papers, not official pages; `site:` queries make no sense there.
ACAD_EN = [
    "lay rescuer first aid guidelines",
    "European Resuscitation Council guidelines 2025 first aid",
    "household emergency preparedness 72 hours",
    "population preparedness prolonged power outage",
    "public health consequences of prolonged blackout",
    "emergency water storage household",
    "civil protection population preparedness Europe",
    "citizen self-sufficiency first 72 hours of a crisis",
    "household emergency food storage guidance",
    "carbon monoxide poisoning during power outage",
    "hypothermia prevention elderly power outage",
    "evacuation household preparedness behaviour",
]
ACAD_CS = [
    "připravenost obyvatelstva na krizové situace",
    "ochrana obyvatelstva zásoby domácnost",
    "dlouhodobý výpadek elektrické energie obyvatelstvo",
]

# Browser providers take the web families; API providers take only "acad".
WEB_PROVIDERS = {"duckduckgo", "searxng"}


def provider_allowed(family: str, provider: str) -> bool:
    return (family == "acad") != (provider in WEB_PROVIDERS)


def generate_queries() -> list[GeneratedQuery]:
    out: list[GeneratedQuery] = []
    seen: set[tuple[str, str]] = set()

    def add(text: str, family: str, language: str, priority: int) -> None:
        if (text, language) in seen:
            return
        seen.add((text, language))
        out.append(GeneratedQuery(text=text, family=family, language=language, priority=priority))

    for q in SEED_CS:
        add(q, "seed_cs", "cs", 100)
    for _, head in TOPICS:
        for tpl in TOPIC_TEMPLATES:
            add(tpl.format(head=head), "web_cs", "cs", 80)
    for q in SEED_EU:
        add(q, "web_eu", "en", 70)
    for q in ACAD_EN:
        add(q, "acad", "en", 50)
    for q in ACAD_CS:
        add(q, "acad", "cs", 50)
    return out
