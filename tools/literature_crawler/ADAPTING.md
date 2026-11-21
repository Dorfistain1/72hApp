# Adapting litcrawler to a new research topic

This crawler was built for one topic ("analysis of requirements specifications
using LLMs"). Everything topic-specific is listed below. Nothing else in the
code (providers, database, scheduler, exporters, web viewer) knows about the
topic, so you do not need to search the rest of the codebase.

Setup: see README.md. Copy `config.example.yaml` to `config.yaml` first.

## 1. What to search for (the web/API queries)

**`src/litcrawler/queries.py`** — all search terms.
- `A_CORE`, `A_FULL`: main-subject terms (here: requirements engineering).
- `B_CORE`, `B_FULL`: second concept (here: LLM terms).
- `C_TERMS`, `D_TERMS`, `E_TERMS`: optional extra concept groups (extraction,
  ALM tools, evaluation).
- `LIT_TYPE_TERMS`: literature types (thesis, systematic review, ...).
- `KNOWN_TOOLS`: product/tool names combined with A+B.
- `SEED_QUERIES_EN`, `SEED_QUERIES_CS`: hand-written queries (CS = Czech).
- `generate_queries()` (bottom of file): how the groups are combined
  (A+B, A+B+C, ...). If you use fewer concept groups, delete the matching
  loops and `query_family` tags.

**`config.yaml`**
- `project.name`
- `search.languages` (default `["en", "cs"]`; drop `cs` if you do not want
  Czech queries — `SEED_QUERIES_CS` is only used for `cs`)

## 2. Cheap pre-filter that orders the crawl (no LLM)

**`src/litcrawler/relevance.py`** — keyword lists `_RE_TERMS`, `_LLM_TERMS`,
`_EXTRACTION_TERMS`, `ALM_TERMS`, `_THESIS_TERMS` and the weights inside
`score_candidate()` (0–100). It decides which papers get enriched, snowballed,
downloaded and LLM-scored first.
- The config thresholds are calibrated to this 0–100 scale:
  `snowball.expand_only_if_priority_score_gte` (35),
  `documents.fetch_only_if_priority_score_gte` (60),
  `llm_scoring.always_score_priority_gte` (60),
  `llm_scoring.maybe_score_priority_gte` (35). Retune them if your term lists
  produce a different score distribution.
- `ALM_TERMS` is also imported by `llm_score.py` (see section 3).

## 3. The LLM scoring prompts and rubric

**`src/litcrawler/llm_score.py`** (needs a local Ollama model; see
`llm_scoring` in config)
- `TOPIC_FIT_PROMPT`: the tier-1 rubric. Mentions "bachelor thesis", the four
  dimensions (`direct_topic_match` 0-30, `structured_extraction` 0-20,
  `alm_relevance` 0-15, `evaluation_value` 0-15), score bands and the JSON
  schema the model must return.
- `RESEARCH_VALUE_PROMPT`: the tier-2 rubric (`methodology_value`,
  `reuse_value`, `source_quality`). Optional; run only via `score --tier2`.
- When you change a rubric, keep these in sync with the prompt text:
  - `TopicFitSubscores` (field names and `ge/le` bounds) and `TopicFitOutput`
  - `TOPIC_FIT_MAX` (sum of the maxima) and `LEGACY_TOPIC_FIT_MAX`
  - `_TOPIC_FIT_BANDS` (score thresholds per label; also stated in the prompt)
  - `ResearchValueOutput` and `RESEARCH_VALUE_MAX` for tier 2
- `score_topic_fit()`: the block `if result.subscores.alm_relevance >= 15 and
  not _mentions_named_alm_tool(...)` plus `_mentions_named_alm_tool()` is an
  ALM-specific sanity check. Delete both or rewrite for your own dimension.
- The description of your research is **not** in this file: it is
  `project.thesis_description`, see section 4.

## 4. The description of the research (sent to the LLM with every paper)

**`src/litcrawler/config.py`**, `ProjectConfig.thesis_description` (about
line 86) holds the default text. It can be overridden in `config.yaml`
without touching code:

```yaml
project:
  name: "My project"
  thesis_description: "One paragraph describing what you are researching."
```

`config.example.yaml` does not set it, so the requirements/LLM default applies
unless you override it.

## 5. Housekeeping that still mentions the old topic

- `pyproject.toml` line 4 (`description`)
- `README.md` intro and the "Two-tier LLM scoring" sections (documentation only)
- `tests/`: `test_llm_score.py`, `test_relevance_and_queries.py` and a few
  others use the old terms/rubric as fixtures and will fail after you change
  the lists, prompts or score maxima. Update or delete the affected tests.
  `tests/fixtures/*` are provider response samples and are topic-neutral.

## 6. Keep as-is

- The axis names `topic_fit` and `research_value` (stored in the database and
  used by the viewer/exports). Change what they measure, not their names.
- The web viewer and Excel export show subscores generically from the stored
  JSON, so renaming/adding rubric dimensions needs no UI change.
- If you change the rubric after already scoring papers, bump
  `llm_scoring.system_prompt_version` (e.g. `"v3"`) so old and new scores are
  stored as separate records.
