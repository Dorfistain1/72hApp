"""Phase 6: local-LLM two-tier source scoring (see IZS-PLAN.md sections 5-7).

Runs as a separate batch pass (see cli.py `score` command / scheduler
`run_score_pass`), never inside the main discovery loop -- a 14B-class local
model can take tens of seconds per call.

- `score_topic_fit` (tier 1, mandatory): 5-dimension content rubric, then
  deterministic host steps (czech_applicability cap, host adjustment); drives
  the primary sort (works.llm_relevance_score).
- `score_research_value` (tier 2, optional): authority/currency/verifiability,
  authority capped by host; run ONLY on the current top-N works by topic_fit
  (see db.top_works_missing_axis), only via `litcrawl score --tier2`.

Backend-agnostic in principle: `ScorerBackend` is the seam a future
llama.cpp-server or OpenAI-compatible-endpoint backend would implement
alongside `OllamaBackend`. Only Ollama is implemented for v1.
"""
from __future__ import annotations

import hashlib
import json
import sqlite3
from datetime import date
from typing import Optional, Protocol

import httpx
from pydantic import BaseModel, Field, ValidationError

from . import db
from .config import Settings
from .hosts import host_class, is_cz_host

TOPIC_FIT_PROMPT = """You are scoring a source for one purpose: is it good raw material for writing a short crisis \
Knowledge Card for ordinary Czech citizens? Score strictly by the rubric and output ONLY one \
JSON object matching the schema. No other text, no markdown fences. The source text is usually \
Czech, sometimes English, German, Slovak or Finnish. Write the bullet strings in Czech. \
The evidence starts with a URL, a "Host class" and today's date. Use them.

This is a CONTENT score only. Do not judge how official the publisher is; that is scored \
separately.

A. topic_match (0-30): 0 unrelated, or only military/state-level policy; 10 crisis related \
but no household guidance; 20 covers one of the topics in the project description but diluted \
among unrelated ones; 30 dedicated guidance on one or more of those topics.
B. actionability (0-25): 0 no steps (statistics, policy, news); 10 general advice only ("have \
supplies"); 18 steps but missing quantities or conditions; 25 ordered steps with quantities, \
conditions and warnings. Give 25 only if the text itself contains them.
C. offline_layperson_fit (0-15): 0 needs infrastructure, equipment or professional training; \
8 partly; 15 works without power or internet, in plain language.
D. czech_applicability (0-15): 0 other country's law, numbers or hazards, or contradicts Czech \
practice; 8 general and transferable (EU); 15 Czech law, Czech emergency numbers and Czech \
institutions. If Host class is not cz_official and the host is not a .cz host, give at most \
8 (4 if the source is from outside Europe).
E. card_readiness (0-15): 0 scan, paywalled or no readable text; 8 long document, the relevant \
part must be dug out; 15 compact, self-contained, well-structured section.

Recency is context only, not quality.

Schema: {"score": int 0-100, "subscores": {"topic_match": int 0-30, "actionability": int 0-25, \
"offline_layperson_fit": int 0-15, "czech_applicability": int 0-15, "card_readiness": int 0-15}, \
"classification": "<exceptional|highly_relevant|relevant|adjacent_background|weak_relation|discard>", \
"why_useful": ["<Czech, short>"], "limitations": ["<Czech, short>"], \
"recommended_use": ["<topic slugs from the list: water, food, heat-cooking, power-light, hygiene, \
first-aid, medication, comms-warning, docs-evac-bag, evacuation-shelter, vulnerable, pets, hazards>"], \
"confidence": float 0-1}"""

RESEARCH_VALUE_PROMPT = """You are doing a second pass on a source that already scored well on content. \
Judge how far the authors can TRUST and CITE it as the Source of a Knowledge Card. Do not rescore \
content. Output ONLY one JSON object. Bullet strings in Czech. The evidence starts with a URL, a \
"Host class" and today's date. If the evidence is only a title and a short snippet, lower `confidence`.

A. authority (0-50): 50 Czech state body responsible for the topic (e.g. HZS ČR, Ministerstvo \
vnitra, Ministerstvo zdravotnictví); 40 other Czech official or professional body (e.g. Český \
červený kříž, SÚJB, SZÚ, a medical society); 30 European official body or international guideline \
body (EU Commission, ERC, a neighbouring state's civil protection); 15 official body outside \
Europe; 0-10 company, blog, news site, forum, wiki or unknown publisher. A page that only quotes \
an official source is not itself official. Host class other: at most 20. Host class eu_official: \
at most 30.
B. currency (0-30): 30 published or revised within 2 years of today; 20 within 5; 10 older but \
still current by nature; 0 undated, or superseded by a newer edition (e.g. ERC 2021 first aid \
after ERC 2025).
C. verifiability (0-20): named issuing body, named author, cites the law or guideline it rests \
on, stable downloadable document.

Schema: {"authority": int 0-50, "currency": int 0-30, "verifiability": int 0-20, \
"research_value": int 0-100, "quality_flags": ["<e.g. undated, unofficial_publisher, secondary_source, \
superseded>"], "reusable_elements": ["<e.g. checklist, table of quantities, phone numbers>"], \
"limitations": ["<Czech, short>"], "confidence": float 0-1}"""


class TopicFitSubscores(BaseModel):
    topic_match: int = Field(ge=0, le=30)
    actionability: int = Field(ge=0, le=25)
    offline_layperson_fit: int = Field(ge=0, le=15)
    czech_applicability: int = Field(ge=0, le=15)
    card_readiness: int = Field(ge=0, le=15)

    @property
    def total(self) -> int:
        return (
            self.topic_match + self.actionability + self.offline_layperson_fit
            + self.czech_applicability + self.card_readiness
        )


# The current topic_fit rubric's max -- a literal next to the schema it
# describes, deliberately NOT derived from the Field bounds above, so a bound
# change that forgets this number fails loudly. Rubric versions have had
# different totals (v1: 100, v2: 80); comparing raw scores across versions is
# the bug normalized_score exists to prevent (see db.backfill_normalized_scores).
# If you change the bounds AND bump system_prompt_version, add the OLD
# version's max to LEGACY_TOPIC_FIT_MAX before it becomes "current" here.
TOPIC_FIT_MAX = 30 + 25 + 15 + 15 + 15  # = 100
LEGACY_TOPIC_FIT_MAX = {"v1": 100, "v2": 80}

# research_value: authority 0-50 + currency 0-30 + verifiability 0-20.
RESEARCH_VALUE_MAX = 50 + 30 + 20  # = 100
LEGACY_RESEARCH_VALUE_MAX: dict[str, int] = {}


def topic_fit_max_for_version(version: str) -> float:
    return LEGACY_TOPIC_FIT_MAX.get(version, TOPIC_FIT_MAX)


def research_value_max_for_version(version: str) -> float:
    return LEGACY_RESEARCH_VALUE_MAX.get(version, RESEARCH_VALUE_MAX)


class TopicFitOutput(BaseModel):
    # Deliberately unbounded: this is always recomputed from `subscores`
    # (each of which IS bounded) right after validation, so a model
    # hallucinating an out-of-range total here must not hard-fail parsing
    # before that correction ever runs -- the subscores are what matter.
    score: int
    subscores: TopicFitSubscores
    classification: str
    why_useful: list[str] = Field(default_factory=list)
    limitations: list[str] = Field(default_factory=list)
    recommended_use: list[str] = Field(default_factory=list)
    confidence: float = Field(ge=0, le=1)


class ResearchValueOutput(BaseModel):
    authority: int = Field(ge=0, le=50)
    currency: int = Field(ge=0, le=30)
    verifiability: int = Field(ge=0, le=20)
    # Deliberately unbounded, same reasoning as TopicFitOutput.score: always
    # recomputed as authority + currency + verifiability.
    research_value: int
    quality_flags: list[str] = Field(default_factory=list)
    reusable_elements: list[str] = Field(default_factory=list)
    limitations: list[str] = Field(default_factory=list)
    confidence: float = Field(ge=0, le=1)

    @property
    def computed_research_value(self) -> int:
        return self.authority + self.currency + self.verifiability


class ScoringError(Exception):
    """Retryable: network/timeout/malformed output after the repair retry."""


class ScorerBackend(Protocol):
    async def generate_json(self, *, system: str, prompt: str) -> str: ...


INFERENCE_OPTIONS = {"temperature": 0.1, "num_ctx": 8192}  # num_ctx: Ollama's default is too small for Czech


class OllamaBackend:
    def __init__(self, http_client: httpx.AsyncClient, base_url: str, model: str, timeout_seconds: float) -> None:
        self.http = http_client
        self.base_url = base_url.rstrip("/")
        self.model = model
        self.timeout_seconds = timeout_seconds

    async def generate_json(self, *, system: str, prompt: str) -> str:
        try:
            resp = await self.http.post(
                f"{self.base_url}/api/generate",
                json={
                    "model": self.model,
                    "system": system,
                    "prompt": prompt,
                    "format": "json",
                    "stream": False,
                    "think": False,  # hybrid-reasoning models (qwen3, ...) otherwise
                    # spend the whole call on a <think> block and the JSON-grammar
                    # constraint forces an empty {} once that block runs long
                    "options": dict(INFERENCE_OPTIONS),
                },
                timeout=self.timeout_seconds,
            )
        except httpx.TransportError as exc:
            raise ScoringError(f"cannot reach Ollama at {self.base_url}: {exc}") from exc
        if resp.status_code >= 400:
            raise ScoringError(f"Ollama HTTP {resp.status_code}: {resp.text[:300]}")
        data = resp.json()
        response_text = data.get("response")
        if not response_text:
            raise ScoringError(f"Ollama returned no 'response' field: {data!r}"[:300])
        return response_text


def build_backend(settings: Settings, http_client: httpx.AsyncClient) -> ScorerBackend:
    if settings.llm_scoring.backend != "ollama":
        raise ScoringError(f"unsupported llm_scoring.backend {settings.llm_scoring.backend!r} (only 'ollama' implemented)")
    return OllamaBackend(
        http_client, settings.llm_scoring.base_url, settings.llm_scoring.model, settings.llm_scoring.timeout_seconds
    )


def work_url(conn: sqlite3.Connection, work: sqlite3.Row) -> Optional[str]:
    """The URL the host rules judge: a urls row (pdf, search_result, landing), else the work's own."""
    for url_type in ("pdf", "search_result", "landing"):
        row = conn.execute(
            "SELECT url FROM urls WHERE work_id=? AND url_type=? ORDER BY first_seen_at LIMIT 1",
            (work["id"], url_type),
        ).fetchone()
        if row:
            return row["url"]
    return work["landing_url"] or work["pdf_url"]


def gather_evidence(conn: sqlite3.Connection, settings: Settings, work: sqlite3.Row) -> str:
    """URL, host class, today's date, title, snippet and (if available) a
    prefix of the extracted document text (IZS-PLAN.md section 6)."""
    url = work_url(conn, work)
    parts = [
        f"URL: {url or '(unknown)'}",
        f"Host class: {host_class(url)}",
        f"Today: {date.today().isoformat()}",
        f"Title: {work['canonical_title'] or work['original_title'] or '(untitled)'}",
    ]
    if work["venue"]:
        parts.append(f"Venue: {work['venue']}")
    if work["year"]:
        parts.append(f"Year: {work['year']}")
    if work["source_type"]:
        parts.append(f"Type: {work['source_type']}")
    if work["abstract"]:
        parts.append(f"Abstract: {work['abstract']}")

    doc = db.get_document_by_work(conn, work["id"])
    if doc and doc["extracted_text_path"]:
        path = settings.resolve(doc["extracted_text_path"])
        if path.exists():
            budget = settings.llm_scoring.max_evidence_chars
            already = sum(len(p) for p in parts)
            remaining = max(0, budget - already)
            if remaining > 200:
                text = path.read_text(encoding="utf-8", errors="replace")[:remaining]
                parts.append(f"Document excerpt:\n{text}")

    return "\n\n".join(parts)


async def _generate_with_repair(
    backend: ScorerBackend, *, system: str, prompt: str, validate
):
    raw_text = await backend.generate_json(system=system, prompt=prompt)
    try:
        return validate(raw_text), raw_text
    except (json.JSONDecodeError, ValidationError) as exc:
        repair_prompt = (
            f"{prompt}\n\n---\n\nYour previous response was invalid: {exc}\n"
            f"Previous response was:\n{raw_text[:1000]}\n\n"
            "Respond again with ONLY a single valid JSON object matching the schema exactly."
        )
        raw_text = await backend.generate_json(system=system, prompt=repair_prompt)
        try:
            return validate(raw_text), raw_text
        except (json.JSONDecodeError, ValidationError) as exc2:
            raise ScoringError(f"model output invalid JSON/schema after repair retry: {exc2}") from exc2


HOST_ADJUSTMENT = {"cz_official": 0, "eu_official": -10, "other": -20}
AUTHORITY_CAP = {"cz_official": 50, "eu_official": 30, "other": 20}

_TOPIC_FIT_BANDS = [
    (85, "exceptional"), (70, "highly_relevant"), (55, "relevant"),
    (35, "adjacent_background"), (15, "weak_relation"), (0, "discard"),
]


def _classify_topic_fit(score: int) -> str:
    for threshold, label in _TOPIC_FIT_BANDS:
        if score >= threshold:
            return label
    return "discard"


def _validate_topic_fit(raw_json: str) -> TopicFitOutput:
    result = TopicFitOutput.model_validate(json.loads(raw_json))
    computed_total = result.subscores.total
    if computed_total != result.score:
        # Don't trust the model's own arithmetic -- the subscores are
        # authoritative, the top-line "score" field is not.
        result = result.model_copy(update={"score": computed_total})
    if result.classification != _classify_topic_fit(result.score):
        # Live-caught: a real paper scored 54 (subscore sum) but the model
        # self-labeled it "highly_relevant" (the 60-71 band), not "relevant"
        # (48-59, where 54 actually falls) -- the model doesn't reliably
        # check its own stated bands. Don't
        # trust a self-reported label the score itself contradicts.
        result = result.model_copy(update={"classification": _classify_topic_fit(result.score)})
    return result


def _validate_research_value(raw_json: str) -> ResearchValueOutput:
    result = ResearchValueOutput.model_validate(json.loads(raw_json))
    computed = result.computed_research_value
    if computed != result.research_value:
        result = result.model_copy(update={"research_value": computed})
    return result


async def score_topic_fit(
    conn: sqlite3.Connection, settings: Settings, http_client: httpx.AsyncClient, work_id: str
) -> Optional[TopicFitOutput]:
    work = conn.execute("SELECT * FROM works WHERE id=?", (work_id,)).fetchone()
    if work is None:
        return None

    cfg = settings.llm_scoring
    if db.has_llm_score(conn, work_id, cfg.model, cfg.system_prompt_version, axis="topic_fit"):
        return None

    evidence = gather_evidence(conn, settings, work)
    thesis_description = settings.project.thesis_description
    prompt = f"Project description:\n{thesis_description}\n\n---\n\nSource to score:\n\n{evidence}"
    scoring_input_hash = hashlib.sha256((prompt + TOPIC_FIT_PROMPT).encode("utf-8")).hexdigest()

    backend = build_backend(settings, http_client)
    result, raw_text = await _generate_with_repair(
        backend, system=TOPIC_FIT_PROMPT, prompt=prompt, validate=_validate_topic_fit
    )

    url = work_url(conn, work)
    hclass = host_class(url)
    cz_cap = 15 if hclass == "cz_official" or is_cz_host(url) else 8 if hclass == "eu_official" else 4
    subs = result.subscores.model_copy(
        update={"czech_applicability": min(result.subscores.czech_applicability, cz_cap)}
    )
    adjustment = HOST_ADJUSTMENT[hclass]
    final = max(0, subs.total + adjustment)
    result = result.model_copy(
        update={"subscores": subs, "score": final, "classification": _classify_topic_fit(final)}
    )

    db.insert_llm_score(
        conn,
        work_id=work_id,
        model_name=cfg.model,
        system_prompt_version=cfg.system_prompt_version,
        inference_params_json=json.dumps(INFERENCE_OPTIONS),
        scoring_input_hash=scoring_input_hash,
        score=result.score,
        subscores_json=json.dumps({**result.subscores.model_dump(), "host_class": hclass, "host_adjustment": adjustment}),
        classification=result.classification,
        raw_output_json=raw_text,
        axis="topic_fit",
        normalized_score=round(result.score / TOPIC_FIT_MAX * 100, 2),
    )
    return result


async def score_research_value(
    conn: sqlite3.Connection, settings: Settings, http_client: httpx.AsyncClient, work_id: str
) -> Optional[ResearchValueOutput]:
    """Tier 2 -- caller (scheduler/cli) is responsible for only ever calling
    this for the current top-N works by topic_fit; this function itself just
    does the one score, same dedupe-by-version discipline as tier 1."""
    work = conn.execute("SELECT * FROM works WHERE id=?", (work_id,)).fetchone()
    if work is None:
        return None

    cfg = settings.llm_scoring
    if db.has_llm_score(conn, work_id, cfg.model, cfg.system_prompt_version, axis="research_value"):
        return None

    evidence = gather_evidence(conn, settings, work)
    thesis_description = settings.project.thesis_description
    prompt = f"Project description:\n{thesis_description}\n\n---\n\nSource to assess:\n\n{evidence}"
    scoring_input_hash = hashlib.sha256((prompt + RESEARCH_VALUE_PROMPT).encode("utf-8")).hexdigest()

    backend = build_backend(settings, http_client)
    result, raw_text = await _generate_with_repair(
        backend, system=RESEARCH_VALUE_PROMPT, prompt=prompt, validate=_validate_research_value
    )

    hclass = host_class(work_url(conn, work))
    result = result.model_copy(update={"authority": min(result.authority, AUTHORITY_CAP[hclass])})
    result = result.model_copy(update={"research_value": result.computed_research_value})

    db.insert_llm_score(
        conn,
        work_id=work_id,
        model_name=cfg.model,
        system_prompt_version=cfg.system_prompt_version,
        inference_params_json=json.dumps(INFERENCE_OPTIONS),
        scoring_input_hash=scoring_input_hash,
        score=result.research_value,
        subscores_json=json.dumps({
            "authority": result.authority,
            "currency": result.currency,
            "verifiability": result.verifiability,
            "host_class": hclass,
        }),
        classification="",
        raw_output_json=raw_text,
        axis="research_value",
        normalized_score=round(result.research_value / RESEARCH_VALUE_MAX * 100, 2),
    )
    return result
