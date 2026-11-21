# litcrawler

Source discovery and ranking for the 72hApp Knowledge Base. It searches
DuckDuckGo for Czech official (then European official) crisis-preparedness
material, pre-scores the hits, downloads and reduces the documents to text, and
scores them with a local Ollama model. Authors read the ranked list (web viewer
or exports) and write Knowledge Cards by hand; nothing is imported automatically.
Full spec and run order: [IZS-PLAN.md](IZS-PLAN.md). The rest of this README
describes the crawler as copied from its original project; where it mentions
the bachelor-thesis topic or other providers, IZS-PLAN.md wins.

## Quickstart

Paste this whole block into PowerShell from the repo root
(`BakalarskaPrace>`). Safe to paste again later — it won't recreate the
venv or overwrite an existing `config.yaml`.

```powershell
cd tools\literature_crawler
if (Test-Path .venv) {
  & .venv\Scripts\python.exe -c "import pydantic_core" 2>$null
  if ($LASTEXITCODE -ne 0) { Remove-Item -Recurse -Force .venv }  # broken/interpreter-mismatched venv
}
if (!(Test-Path .venv)) { py -3.10 -m venv .venv }
.venv\Scripts\python.exe -m pip install -e ".[dev]"
if (!(Test-Path config.yaml)) { Copy-Item config.example.yaml config.yaml }
.venv\Scripts\litcrawl.exe init
.venv\Scripts\litcrawl.exe auto
```

Uses the `py -3.10` launcher rather than bare `python` — deliberately, after
hitting a real failure where something outside this project (a conda
install, an IDE's "select interpreter" action, anything that can rewrite
`.venv\pyvenv.cfg`) had silently rebuilt `.venv` against a different Python,
leaving compiled wheels (`pydantic_core`'s `.pyd`) mismatched against the
now-current interpreter — `ModuleNotFoundError: No module named
'pydantic_core._pydantic_core'` despite the file being right there. `pip
install` alone does *not* self-heal this (it trusts already-satisfied
dependency metadata without re-checking ABI compatibility), so the block
above checks for exactly that failure and rebuilds the venv from scratch
when it happens, pinned to 3.10 via the launcher so PATH order (conda or
otherwise) can't pick a different interpreter silently again.

That last line is [unattended mode](#unattended-mode) — leave it running,
come back later. Ctrl+C any time; rerunning the same block resumes where it
left off. `auto`'s scoring half needs [Ollama](https://ollama.com) running
locally with a model pulled (`llm_scoring.model` in `config.yaml`, default
`qwen3:14b`) — if Ollama isn't up, discovery still runs fine, scoring just
stays idle until it is.

Everything below explains each piece individually and covers the optional
extras (browser discovery, the web viewer).

## Install

All commands below assume PowerShell, run from inside `tools\literature_crawler`,
and call the venv's `litcrawl.exe` **by its full path** — plain `litcrawl` only
works if you've activated the venv (`.venv\Scripts\Activate.ps1`) in that shell
first, and a different Python on your PATH (conda, another install) can shadow
it silently even then. Full-path is the version that always works, so it's
what's used throughout.

```powershell
py -3.10 -m venv .venv
.venv\Scripts\python.exe -m pip install -e ".[dev]"
```

Requires Python 3.10+.

Browser discovery (DuckDuckGo, currently) is an optional extra:

```powershell
.venv\Scripts\python.exe -m pip install -e ".[browser]"
.venv\Scripts\playwright.exe install chromium
```

## Configure

```powershell
Copy-Item config.example.yaml config.yaml
```

Edit `config.yaml`: enable/disable providers, set rate limits, budgets,
snowball depth. Providers that want a courtesy contact email or API key read
it from an environment variable (see `mailto_env` / `api_key_env` in the
config), not from the file — set these in your shell or a `.env` you keep out
of git:

```powershell
$env:OPENALEX_MAILTO = "you@example.com"
$env:CROSSREF_MAILTO = "you@example.com"
$env:SEMANTIC_SCHOLAR_API_KEY = "..."   # optional, raises the S2 rate limit
```

## First run

```powershell
.venv\Scripts\litcrawl.exe init    # loads the generated query bank + queues search jobs
.venv\Scripts\litcrawl.exe run     # start discovering; safe to leave running for hours
```

Or, to actually walk away and come back later:

```powershell
.venv\Scripts\litcrawl.exe init
.venv\Scripts\litcrawl.exe auto    # alternates discovery + LLM scoring, unattended, until both are exhausted
```

`auto` is the "start it and leave" command — see [Unattended mode](#unattended-mode) below for why it isn't simply part of `run`.

`init` generates queries from the concept groups in the plan (software
requirements x LLM x extraction/ALM/evaluation terms, bounded — not a full
Cartesian product) plus the fixed EN/CS seed list, and queues one
`search_job` per (query, enabled provider) pair.

`run` works a DB-backed job queue: metadata enrichment of new candidates
first, then search queries, then citation-graph expansion of promising
candidates — see plan section 12. Every claimed job is a single atomic SQLite
`UPDATE ... RETURNING`, so nothing can be claimed twice even across restarts.

## Stop / resume

Press **Ctrl+C** (or kill the process, or shut the machine down) at any
time — progress is committed to `data/research.db` after every job, not just
at exit. Restarting is just:

```powershell
.venv\Scripts\litcrawl.exe run
```

Any job still marked `running` from a previous process (i.e. the process died
mid-job) is reset to `pending` on connect and re-claimed; completed
search-result pages and crawl jobs are never re-fetched. See
`tests/test_resume.py` for the automated version of this, and note it was
also verified live: a `SIGKILL` mid-job during a real OpenAlex crawl left one
`crawl_job` stuck `running`, and reconnecting reset it to `pending` with zero
data loss or duplication.

Useful variants:

```powershell
.venv\Scripts\litcrawl.exe run --max-minutes 120        # bounded session
.venv\Scripts\litcrawl.exe run --provider openalex      # restrict to one provider (debugging)
.venv\Scripts\litcrawl.exe run --provider duckduckgo --headed   # watch the browser adapter live
.venv\Scripts\litcrawl.exe snowball                     # only expand citations of known-good works
.venv\Scripts\litcrawl.exe enrich --refresh              # re-fetch metadata for all works
```

## Inspect

```powershell
.venv\Scripts\litcrawl.exe status      # works/jobs/edges counts, by state, by provider
.venv\Scripts\litcrawl.exe failures    # list failed_retryable / failed_permanent jobs
.venv\Scripts\litcrawl.exe retry       # requeue eligible failed_retryable jobs now
```

## Export

```powershell
.venv\Scripts\litcrawl.exe export --format jsonl   # data/exports/sources.jsonl (one JSON object per line)
.venv\Scripts\litcrawl.exe export --format json    # data/exports/sources.json  (pretty array)
.venv\Scripts\litcrawl.exe export --format csv     # data/exports/sources.csv   (manual inspection)
.venv\Scripts\litcrawl.exe export --format all     # all three (default)
```

Each exported record carries full provenance: which providers/queries/parent
papers discovered it, at what snowball depth, plus the cheap crawl-priority
heuristic score (not the future 0-100 thesis-usefulness score — see plan
section 17, still unimplemented).

## Document fetch + text extraction

For works scoring at or above `documents.fetch_only_if_priority_score_gte`
(default 60), `litcrawl run` also downloads the best known accessible PDF and
extracts its text into `data/documents/<work_id>.pdf` + `.txt`, tracked in
the `documents` table.

This only ever fetches a URL the metadata itself already marked as a
PDF/OA location — it never scrapes a generic landing page looking for a
download link, per the plan's "no paywall circumvention" rule. In practice
this means some "open access" records still fail to fetch: publisher
DOI-resolver redirects (IEEE Xplore, in particular) sometimes return a 200
with an empty body to non-browser clients instead of the actual paper. The
fetcher treats that as a failure (`documents.text_extraction_status` starts
with `fetch_failed:`) rather than saving a useless empty file — check
`litcrawl failures` or the `documents` table to see which works this
affected. Text extraction isn't required to be perfect (no OCR, no layout
reconstruction) — it's meant to be good enough evidence for the local-LLM
scoring stage below, not a faithful copy.

## Two-tier LLM scoring

```powershell
.venv\Scripts\litcrawl.exe score                       # tier 1 (topic_fit): process queued jobs
.venv\Scripts\litcrawl.exe score --rescan              # also queue any eligible works missing a tier-1 job
.venv\Scripts\litcrawl.exe score --max-minutes 60      # bounded batch

.venv\Scripts\litcrawl.exe score --tier2               # tier 2 (research_value): score the current top-N by topic_fit
.venv\Scripts\litcrawl.exe score --tier2 --top-n 20    # override llm_scoring.tier2_top_n for one run
```

Runs entirely against [Ollama](https://ollama.com) (`llm_scoring.base_url`,
default `http://localhost:11434`) with whatever chat model you already have
pulled (`llm_scoring.model`, default `qwen3:14b`). **Deliberately a separate
command from `litcrawl run`**: a 14B-class local model can take tens of
seconds per call, which would stall the fast API-driven discovery loop if it
shared the same job queue.

**Why two tiers, not one score.** An earlier single 0-100 rubric mixed
topical relevance, methodology value, and source quality into one number,
and that lost information — a near-exact topic match with weak methodology
and a middling-topic paper with an excellent reusable evaluation design
collapsed to the same kind of score. Splitting them keeps that information,
but running a wide multi-axis rubric over the whole ~4.6k-work corpus is
also just too slow — so the split is two tiers with very different scope,
not four axes run everywhere:

- **Tier 1 — `topic_fit`** (mandatory): `direct_topic_match`,
  `structured_extraction`, `alm_relevance`, `evaluation_value` — max 80.
  Runs on every work meeting the priority pre-filter (created automatically
  during enrich, same as before), and is the **only** axis that sets
  `works.llm_relevance_score`, the primary sort key everywhere (exports, the
  web viewer, `--rescan`'s eligibility check). This is what all ~4.6k
  sources get ranked by.
- **Tier 2 — `research_value`** (optional): `methodology_value` +
  `reuse_value` (→ `research_value`, max 100) plus an independent
  `source_quality` (max 100). Only ever scored for the **current top-N by
  topic_fit** (`llm_scoring.tier2_top_n`, default 40) that don't already
  have one — never the whole corpus, and never automatically. Re-running
  `--tier2` later picks up newly-risen candidates as more tier-1 scores
  land; already-scored works are never re-scored. This axis never touches
  `works.llm_relevance_score` — it's for understanding *why* a top candidate
  is useful, not for re-ranking it.

Both axes use the same evidence: title + abstract + an excerpt of the
extracted document text (when available) — never the whole paper, since
small local models don't handle that well.

**Two inconsistencies were caught live while building this and are now
corrected in code, not just in the prompt wording:**

1. A real paper got `alm_relevance = 15/15` (full marks — "outputs/imports
   into a named ALM/RM tool") while its own model-generated `limitations`
   field said it had *no* concrete ALM/RM tool integration. Fixed by
   cross-checking a claimed 15 against the same ALM/RM term list already
   used for the non-LLM crawl-priority heuristic (`relevance.ALM_TERMS`) —
   if none of those terms appear in the evidence text, the score is capped
   to 8 regardless of what the model claimed.
2. A real paper's subscores summed to 54 (the `relevant` band, 48-59) but
   the model self-labeled it `highly_relevant` (60-71) — it doesn't
   reliably check its own stated bands. `classification` is now always
   derived in code from the corrected score, never trusted from the model.

Neither the top-line `score`/`research_value` totals are trusted either —
both are always recomputed from their (individually bounded) subscores, the
same principle applied twice. Output is strict JSON (`format: "json"` +
`think: false` — Ollama's JSON-grammar mode otherwise collides with
hybrid-reasoning models that want to emit a `<think>` block first, which
came back as an empty `{}` in testing until thinking was explicitly
disabled), validated against a Pydantic schema, with one repair-prompt retry
on malformed output before giving up.

Scores are versioned by `(model_name, system_prompt_version, axis)` and
never overwritten — rerunning with a different model or bumping
`llm_scoring.system_prompt_version` adds new `llm_scores` rows alongside old
ones rather than replacing them, and a work already scored at the current
version+axis is skipped. **If you change the rubric wording again, bump
`system_prompt_version` in `config.yaml` too** — the prompt text lives in
code, not the version string, so nothing enforces they move together (this
bit me once already: a rubric rewrite went out still labeled with the old
version string, silently mixing old- and new-rubric scores under one label
until caught by checking `llm_scores.created_at` against the code change).
The raw model output is kept for every score (`llm_scores.raw_output_json`)
for auditability. Backend is switchable via `llm_scoring.backend`, though
only `ollama` is implemented.

**Raw vs. normalized scores.** Different rubric versions have different
point totals — topic_fit's original 6-dimension v1 rubric summed to 100,
the current 4-dimension one sums to 80 — and comparing those raw totals
directly is wrong (a v1 73 is 73% relevant, a v2 73 is 91% relevant; they
are not the same rank). Caught live after ChatGPT reviewed a top-20 export
and flagged the mismatch, confirmed real, and fixed properly rather than
patched around: every `llm_scores` row has both `score` (the rubric's own
raw point total, unchanged meaning, for audit) and `normalized_score` (that
result rescaled to a common 0-100 using a per-version max lookup —
`llm_score.topic_fit_max_for_version`). `works.llm_relevance_score` — the
one primary sort key read everywhere (web viewer sort, `--tier2` selection,
exports, CSV/JSON output) — is always the **normalized** value, never raw.
If you change a rubric's point total, add the *old* version's max to the
`LEGACY_*_MAX` dict next to the schema before bumping the version string, or
scores under the new label will compare wrong again. Already-stored rows
can always be corrected with:

```powershell
.venv\Scripts\litcrawl.exe score --renormalize
```

Safe to rerun any time (fully idempotent) — it was run once against this
project's own real database to fix 250 already-scored works whose cached
rank had been comparing v1's 100-point scale against v2's 80-point scale
directly; several genuinely stronger v2-scored papers moved up several
ranks once corrected.

Also caught in the same investigation: `--max-minutes 0` was silently
treated as *unlimited* rather than *stop immediately* (`0` is falsy in
Python, and the deadline check used `if max_minutes else None`) — fixed to
an explicit `is not None` check across `run`/`score`/`auto`.

This design was shaped by an unsolicited proposal from ChatGPT (the user
fed it crawler output and had it write up a critique) — its core complaint
(one score conflating orthogonal concerns) was correct and its ALM example
checked out against the real DB, but its specific 4-axis, ~17-field schema
was heavier than a 14B local model can reliably fill out, and its
`snowballing_value` axis asked the LLM to judge things (citation count,
survey/review status) already sitting as plain columns in `works`. What
shipped is a trimmed version: 2 axes instead of 4, and tier 2 scoped to a
small top-N rather than the whole corpus per the user's own explicit
"don't blindly follow this" framing.

## Unattended mode

```powershell
.venv\Scripts\litcrawl.exe auto                                          # run until both discovery and scoring are exhausted
.venv\Scripts\litcrawl.exe auto --discovery-minutes 20 --scoring-minutes 20
.venv\Scripts\litcrawl.exe auto --max-hours 8                             # cap total wall-clock time
```

Alternates a discovery pass (`run`) and a scoring pass (`score`), cycle
after cycle, until one full cycle reports both genuinely out of work — no
pending search jobs, no pending crawl jobs, no pending score jobs — or you
hit Ctrl+C, or `--max-hours` elapses. Each pass is still time-boxed
(`--discovery-minutes` / `--scoring-minutes` per cycle); if a pass is still
busy when its slice runs out, the next cycle just resumes the job queue
where it left off.

This is deliberately two alternating passes sharing one Ctrl+C handler, not
one merged loop: a slow local-LLM call must never be in flight while the
fast API discovery loop is also trying to claim jobs (see [Two-tier LLM
scoring](#two-tier-llm-scoring) above). `run` and `score` remain available
separately for manual control — `auto` is just the "start it and walk away"
wrapper around both. Note this only covers tier-1 (`topic_fit`) scoring —
tier 2 (`--tier2`) stays a deliberate manual step even under `auto`, per its
own "small top-N, run on demand" design.

If Ollama is unreachable partway through, a scoring pass will exhaust
quickly (nothing currently claimable) rather than hang waiting for retries,
so `auto` can still stop early even though there's technically more to
score once Ollama comes back — check `litcrawl failures` and rerun
`litcrawl auto` (or `litcrawl score`) once it's back up; failed jobs past
their backoff window pick up automatically.

Progress is committed continuously exactly as in `run`/`score`
individually, so an interrupted `auto` session is always safe to resume
with `litcrawl auto` again.

## Web viewer

```powershell
.venv\Scripts\python.exe -m pip install -e ".[web]"
.venv\Scripts\litcrawl.exe web              # http://127.0.0.1:8765
.venv\Scripts\litcrawl.exe web --port 9000
```

Not part of the original plan scope (which explicitly excludes a GUI from
v1) — a local FastAPI app for actually browsing what got found: search,
sort, filter by priority/LLM score/source type/decision, inspect a source's
abstract, links, discovery provenance and full LLM score breakdown, and mark
each one `include` / `maybe` / `exclude` with a reason (`works.manual_decision`
/ `manual_decision_reason`, reserved in the schema since Phase 1 but unused
until now — see plan section 27's suggested feature list). Safe to run
alongside `litcrawl run`: it reads the live database and only ever writes
`manual_decision`, nothing the crawler itself touches. No auth — keep it
bound to `127.0.0.1` (the default) unless you know what you're doing.

The "Export top N" field at the top downloads a JSON file of however many
you ask for, in whatever the *current* sort/filter state is — same
full-detail shape as `litcrawl export` (discovery provenance, both score
tiers, everything), just scoped to what's on screen rather than the whole
DB. Sort by LLM score and it downloads the top-N by LLM score; filter to
`include`-decided sources first and it downloads only those. Backed by
`GET /api/export`, capped at 2000 rows per download.

"Download included (JSON)" next to it is a shortcut for the common case:
every work currently marked `include`, regardless of the top-N field or any
search/type/min-score filter set in the UI — those are search aids, not
part of your actual curated set, so this button ignores them on purpose and
only respects the current sort order. Same endpoint
(`GET /api/export?decision=include`), just a one-click path to "give me
everything I decided on" instead of having to set the decision filter and
bump the limit up yourself.

"Download handpicked (Excel)" is a different shape entirely: every
hand-evaluated work (`include`, `maybe`, **and** `exclude` — not just
`include`), as a real `.xlsx` workbook rather than JSON, one block per work
instead of one row. `.xlsx` regardless of Excel or Google Sheets — Sheets
opens/imports it natively, there's no separate "Google" format to target.
Each block: title, URL (as a live hyperlink), your decision reason if you
gave one, the normalized score, and — merged under a header reading
"Evaluated by `<model>`" — the LLM's why-useful and limitations bullets
together, with a real border box around the whole block (a blank row alone
wasn't enough visual separation). INCLUDE / MAYBE / EXCLUDE run as column
bands side by side, separated by a gap column, each with its own
vertically-stacked blocks — not one long list — so the three groups are
visually distinct without endless scrolling. The sheet says outright, at
the top, that this list came from manual review, not automatic ranking —
so it's self-explanatory if you hand it to someone else (a supervisor, a
thesis draft) without further context.
Backed by `GET /api/export/reviewed.xlsx` (`xlsx_export.py`); ignores every
filter in the UI, same as the included-JSON button, since a hand decision is
never something a search filter should silently drop from this one.

## Seed a specific paper

```powershell
.venv\Scripts\litcrawl.exe seed --doi 10.xxxx/xxxx
.venv\Scripts\litcrawl.exe seed --url https://example.org/paper --title "Fallback title"
```

## Tests

```powershell
.venv\Scripts\python.exe -m pytest
```

Covers deduplication/canonicalization (`test_dedupe.py`), the
crash/restart-resume guarantee (`test_resume.py`), export validity
(`test_export.py`), query generation + the relevance heuristic
(`test_relevance_and_queries.py`), each provider's payload parser against
saved fixtures (`test_provider_parsers.py`), the DuckDuckGo browser adapter's
result parsing and CAPTCHA detection against saved HTML snapshots
(`test_browser_provider.py`), document fetch against a mocked HTTP transport
— no real network calls (`test_document_fetch.py`), PDF/HTML text extraction
(`test_text_extract.py`), and that `enrich --refresh` actually requeues
already-completed jobs instead of silently no-op'ing (`test_reset_crawl_jobs.py`), and LLM
scoring — JSON validation, the repair retry, subscore-vs-claimed-score
reconciliation, and dedupe-by-version — against a mocked Ollama transport, no
real model calls (`test_llm_score.py`), the web viewer's filter/sort/pagination,
manual-decision, and top-N/decision-filtered export endpoints via FastAPI's TestClient (`test_webapp.py`),
and `auto`'s cycle/stop logic against faked discovery + scoring passes (`test_run_auto.py`);
plus regression tests for the "idempotent-loop miscounted as progress" family of bugs
(`--rescan`'s misleading count, `test_reset_crawl_jobs.py`), the raw-vs-normalized cross-version
score comparison bug (`test_normalized_scores.py`), and `--max-minutes 0` meaning "unlimited"
instead of "stop now" (`test_max_minutes_zero.py`). The handpicked Excel export's grouping,
merged "Evaluated by" sections, and hyperlinks are checked by actually loading the generated
workbook back with openpyxl (`test_xlsx_export.py`), not just inspecting bytes.

## Known v1 limitations

- Single-process sequential worker loop — the `workers.api`/`workers.browser`
  concurrency knobs in the config are reserved but not yet used for real
  parallelism.
- Only DuckDuckGo has a browser adapter so far; Google/Bing/Scholar can reuse
  the same `BrowserSession`/challenge-detection/cooldown plumbing in
  `providers/browser_base.py` but aren't implemented. In practice DuckDuckGo's
  `html.duckduckgo.com/html/` endpoint serves an image CAPTCHA to fresh
  automated sessions almost immediately from most networks — the adapter
  detects this correctly and cools the provider down for 6h rather than
  crashing or silently returning 0 results, but don't expect it to be a
  reliable discovery channel. This is expected/by-design, not a bug: the plan
  explicitly forbids CAPTCHA bypass, so browser discovery stays best-effort
  and supplementary — the API providers are the reliable backbone.
- Crossref exposes backward references but not a forward citation API, so
  Crossref-only works can only snowball backward; OpenAlex/Semantic Scholar
  support both directions.
- Multi-statement writes for a single candidate (work + identifiers + urls +
  authors) are not wrapped in one transaction; SQLite autocommits each
  statement. A crash between statements can leave a partially-populated
  candidate, which is harmless (dedupe re-derives it) but not atomic. Safe
  under the current single-coroutine scheduler; revisit if real concurrency
  is added.
- `litcrawl score` only implements an Ollama backend, and Ollama itself
  mostly serializes requests against one loaded model, so a scoring pass is
  effectively single-threaded regardless of `workers.*` settings — expect a
  14B model to take tens of seconds per work.
- Evidence given to the scorer is title + abstract + a character-budget
  prefix of the extracted text (`llm_scoring.max_evidence_chars`), not
  retrieval of the most topic-relevant chunks (plan section 16 step 2) —
  for a long paper this may bias evidence toward whatever came first in
  the extracted text (usually the abstract/intro), not necessarily the
  most relevant section.
