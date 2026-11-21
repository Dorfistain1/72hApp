# Plan: point litcrawler at Czech IZS / civil-protection sources (v2, after EGM review)

**Goal.** Find good, citable material for the 72hApp Knowledge Base. The crawler
only *finds and ranks candidates*. Authors read the ranked list in the web viewer
or the Excel export, then write Knowledge Cards by hand (copy the Source, set
"Verified on"). No auto-import, no auto-written cards (CONTEXT.md: cards are written
by Authors).

**Preference order.** Czech official > European official > everything else.
Sources from other parts of the world are often unusable (other law, other emergency
numbers, other hazards), so they are ranked low, not hidden.

IZS = Integrovaný záchranný systém (HZS ČR fire and rescue, ZZS ambulance, Policie ČR).
"Candidate" below means one search hit the crawler found; "Source" keeps the CONTEXT.md meaning.

## 0. What the copied crawler does, and what that means here

Copied from the bachelor-thesis project (`ADAPTING.md` lists its topic-specific places).
It queues every query for every enabled provider, finds candidates through OpenAlex,
Crossref, Semantic Scholar, DBLP, arXiv or a DuckDuckGo browser provider, pre-scores them
with a keyword heuristic, downloads documents, and scores them with a local Ollama model in
two passes (pass 1 `topic_fit`, pass 2 `research_value`, each a rubric). A SQLite database
holds everything; a web viewer and CSV/JSON/XLSX exports show it.

Facts from reading the code that shape this plan:

1. Every query goes to every enabled provider. A `site:` query sent to OpenAlex is garbage.
   → Use **DuckDuckGo only**; disable all scholarly providers (no routing code needed).
   Peer-reviewed papers are not what a card Source needs; the ERC guidelines are reachable
   through `cprguidelines.eu`. Cost: no scholarly path.
2. `max_browser_pages_per_query` is read nowhere. Paging is set by
   `budget.max_search_results_per_query_provider` (page size 25). `generate_query_variants`
   is also unused. → Use the budget key.
3. DuckDuckGo hits are stored as `url_type='search_result'`, and `document_fetch.py` only
   downloads `pdf_url` / `url_type='pdf'`. Without a change, pages are scored from the title
   and 2-line snippet. → Section 9, change C4.
4. `gather_evidence` sends no URL, host or date, and DuckDuckGo works have no year or venue,
   so Qwen cannot judge authority, currency or Czech applicability. → Section 9, change C6.
5. Ollama gets no `num_ctx` (its default is small; Czech is about 3 chars/token). → C9.
6. Snowballing follows scholarly citations. Web pages have none → off.
7. DuckDuckGo hits have no DOI, year or author, so dedupe falls back to the title alone and
   generic titles ("Úvod") would merge distinct pages. → C5.
8. Pre-filter and pass-2 scores read nothing about the host. Without a host rule the
   preference order above would not happen. → Section 6.

## 1. Host classes (one table, the only home of host lists)

A **host** is the netloc of the candidate's URL, lowercased, `www.` stripped. A host
matches an entry if it equals it or ends with `.` + entry. Implemented in one small module
(`hosts.py`, a constant list plus `host_class(url)`), not in config. Hosts outside the
two classes are class `other`.

| Class | Hosts | Verified? |
|---|---|---|
| `cz_official` | rule: any `*.gov.cz`; plus hzscr.gov.cz, mv.gov.cz, 72h.gov.cz, mzd.gov.cz, krizport.cz, cervenykriz.eu (Český červený kříž), sukl.gov.cz, szpi.gov.cz, mzp.gov.cz | hzscr, mv, 72h, mzd, krizport: yes (web search 2026-11-20). cervenykriz.eu: named as the Red Cross site in search results, homepage not opened |
| | policie.cz, sujb.gov.cz, szu.cz, chmi.cz, ceps.cz, zachranka.cz, svscr.cz, uzis.cz | no, from general knowledge; a host that yields nothing on the first run is removed |
| `eu_official` | rule: any `*.europa.eu`; plus cprguidelines.eu and erc.edu (European Resuscitation Council), who.int, 72tuntia.fi (Finnish original of the handbook), minv.sk, bbk.bund.de, dinsakerhet.se | cprguidelines.eu, commission.europa.eu: yes. The rest: no |
| `other` | everything else (regional pages, municipalities, hospitals, companies, news) | n/a |

Tier = class. A `.cz` host in class `other` (a municipality, a hospital) is not penalised for
Czech applicability (section 6) but is for authority. The first run prints the 30 most
frequent `other` hosts so authors can promote the good ones into the table.

## 2. Topic slugs (the 13 card topics Qwen tags; also query seeds)

| Slug | Czech head term (query) |
|---|---|
| `water` | pitná voda zásoby |
| `food` | zásoby potravin |
| `heat-cooking` | vaření a vytápění bez elektřiny |
| `power-light` | výpadek proudu blackout |
| `hygiene` | hygiena nouzová toaleta |
| `first-aid` | první pomoc resuscitace |
| `medication` | léky chronicky nemocní lékárnička |
| `comms-warning` | varování obyvatelstva tísňové volání 112 |
| `docs-evac-bag` | evakuační zavazadlo doklady |
| `evacuation-shelter` | evakuace ukrytí obyvatelstva |
| `vulnerable` | děti senioři zdravotní postižení krize |
| `pets` | domácí zvířata evakuace |
| `hazards` | radiační chemická havárie jód |

`vulnerable` is a topic for finding sources; in the app, a Need is a per-card overlay, so a
source found under it is attached to the card that carries the Need text.

## 3. Pre-filter (`relevance.py`, no LLM, 0-100) — decides fetch and score order

Match on **accent-stripped, lowercased stems** (a `_norm()` helper), not literal words, so
inflections match (`zasob`, `vypadk`, `evakuac`, `ukryt`, `nouzov`, `priruck`, `postup`,
`doporuc`, `metodik`, `navod`) with English/German/Slovak equivalents added
(`guideline`, `checklist`, `emergency`, `preparedness`, `notfall`, `krisen`, `kriz`).

| Rule | Points |
|---|---|
| title has a crisis/topic stem (`72 hodin`, `blackout`, `vypadk`, `kriz`, `ochrana obyvatel`, `prvni pomoc`, `evakuac`, `ukryt`, `zasob`, `nouzov`, topic words, EN/DE/SK equivalents) | +30 |
| title has a guidance stem | +20 |
| snippet/abstract has a crisis/topic stem | +15 |
| snippet/abstract has a guidance stem | +10 |
| host class `cz_official` / `eu_official` (new `url` argument, passed at `scheduler.py:154`) | +25 / +15 |
| year ≥ 2018 | +3 |
| news/opinion stem in title (`komentar`, `nazor`, `reportaz`, `tiskova zprava`) and no guidance stem | −15 |
| thesis stem in title (`diplomov`, `bakalarsk`, `thesis`) | −10 |

Clamped to 0-100. No Czech-number anchors (substring matching on `150` hits "150 g").

## 4. Queries (`queries.py`, about 95 in total)

`generate_queries()` keeps its no-argument signature and `GeneratedQuery` shape; hosts in
`site:` queries are literals in `queries.py`. All run on DuckDuckGo only.

| Family (`family`) | Content | Count | priority |
|---|---|---|---|
| `seed_cs` | 14 hand-written Czech queries: `72 hodin příručka`, `jak se připravit na dlouhodobý výpadek elektřiny`, `site:hzscr.gov.cz ochrana obyvatelstva příprava domácnosti`, `site:cervenykriz.eu první pomoc`, `site:sukl.gov.cz léky zásoba krize`, `site:szpi.gov.cz zásoby potravin`, `site:sujb.gov.cz jód radiační havárie`, `site:ceps.cz blackout`, `site:krizport.cz příprava obyvatel`, … | 14 | 100 |
| `web_cs` | per topic: `<head term>`, `<head term> příručka postup`, `site:hzscr.gov.cz <head>`, `site:72h.gov.cz <head>`, `site:mv.gov.cz <head>` | 13 × 5 = 65 | 80 |
| `web_eu` | 16 hand-written seeds that name a source: `Preparedness Union Strategy 72 hours household kit`, `ERC Guidelines 2025 first aid lay rescuers`, `site:cprguidelines.eu first aid`, `site:72tuntia.fi emergency preparedness`, `site:bbk.bund.de Notfallvorsorge Checkliste`, `site:dinsakerhet.se krisberedskap`, `site:minv.sk čo robiť v prípade krízy`, … | 16 | 70 |

`search.languages: ["cs", "en"]`. The ERC seed is the **2025** edition (published
27 Oct 2025); the 2021 edition is superseded and, if found, should score `currency` 0.
DuckDuckGo region: `kl=cz-cs` instead of the hard-coded `us-en` (C7).

Budget: `budget.max_search_results_per_query_provider: 50` (2 pages). About 190 page
requests at 8-15 s ≈ 35-50 minutes. Raise to 100 if the second pages keep giving relevant hits.

## 5. Scoring design (rubric wording lives only in section 7)

### Pass 1, `topic_fit` (0-100): "is this good raw material for a Knowledge Card?"

| Dimension | Max |
|---|---|
| `topic_match` | 30 |
| `actionability` | 25 |
| `offline_layperson_fit` | 15 |
| `czech_applicability` | 15 |
| `card_readiness` | 15 |

Order of operations in `score_topic_fit` (all deterministic, after the LLM call, before insert):

1. **Cap `czech_applicability` by host:** `cz_official` or any `.cz` host: no cap (15);
   `eu_official`: 8; anything else: 4.
2. Recompute the sum, then **host adjustment**: `cz_official` 0, `eu_official` −10,
   `other` −20 (floor 0). This is what makes the preference order real.
3. Recompute `classification` from the final score. Bands: 85+ `exceptional`, 70+
   `highly_relevant`, 55+ `relevant`, 35+ `adjacent_background`, 15+ `weak_relation`,
   else `discard` (names unchanged, so the viewer needs no change).
4. Insert. The stored `subscores_json` holds the five subscores after the cap in step 1,
   plus `host_class` and `host_adjustment`; `raw_output_json` keeps the model's uncapped
   output (so the viewer's raw view can differ from the capped numbers).
   `TOPIC_FIT_MAX = 100`; `LEGACY_TOPIC_FIT_MAX = {"v1": 100, "v2": 80}`.

### Pass 2, `research_value` (0-100): "how far can authors trust and cite it?"

Run only for the top `tier2_top_n` (100) by `topic_fit`, via `litcrawl score --tier2`.
Fields: `authority` 0-50, `currency` 0-30, `verifiability` 0-20.
Order: validate → **cap `authority` by host** (`cz_official` 50, `eu_official` 30, `other` 20)
→ recompute `research_value` = sum → insert. Snippet-only candidates are scored too but the
prompt tells Qwen to lower `confidence`; authors treat them as weak.

### How authors read it

Sort by `topic_fit` (already host-adjusted). A high `topic_fit` with low `research_value`
means "good content, find an official source for the same facts". Nothing is dropped.

## 6. Qwen evidence block (what the model sees)

`gather_evidence` adds, before title: `URL: <url>`, `Host class: cz_official|eu_official|other`,
`Today: <date>`, and (from the extractor) `Date hint: <found date>` when the page shows
"aktualizováno …", `dateModified`, `article:modified_time` or similar. Then title, snippet,
and the document excerpt (up to `max_evidence_chars`, now 9000; the title/snippet lines
count against it). This changes `scoring_input_hash`; fresh DB, so no migration.

## 7. Prompts (single home of the rubric wording; `llm_score.py`)

English instructions, Czech source text expected. JSON keys fixed; bullets written in Czech.

**`project.thesis_description`** (config.yaml; label in the prompt changed to "Project description"):

> 72hApp is an offline phone assistant for Czech citizens during a crisis such as a long
> blackout, the first 72 hours when the state cannot help each person. It answers only from
> short Knowledge Cards written by non-technical authors from official sources. We are
> collecting sources to write those cards from. A good source is official, current,
> applicable in Czechia, and gives steps an ordinary person can follow without electricity,
> internet or special equipment. Topics: water; food; heat and cooking without power; light
> and power; hygiene; first aid and CPR; medication and chronic illness; communication and
> warnings; documents, cash and evacuation bag; evacuation and shelter; children, elderly and
> disabled people; pets; CBRN and other hazards.

**`TOPIC_FIT_PROMPT`**

> You are scoring a source for one purpose: is it good raw material for writing a short crisis
> Knowledge Card for ordinary Czech citizens? Score strictly by the rubric and output ONLY one
> JSON object matching the schema. No other text, no markdown fences. The source text is usually
> Czech, sometimes English, German, Slovak or Finnish. Write the bullet strings in Czech.
> The evidence starts with a URL, a "Host class" and today's date. Use them.
>
> This is a CONTENT score only. Do not judge how official the publisher is; that is scored
> separately.
>
> A. topic_match (0-30): 0 unrelated, or only military/state-level policy; 10 crisis related
> but no household guidance; 20 covers one of the topics in the project description but diluted
> among unrelated ones; 30 dedicated guidance on one or more of those topics.
> B. actionability (0-25): 0 no steps (statistics, policy, news); 10 general advice only ("have
> supplies"); 18 steps but missing quantities or conditions; 25 ordered steps with quantities,
> conditions and warnings. Give 25 only if the text itself contains them.
> C. offline_layperson_fit (0-15): 0 needs infrastructure, equipment or professional training;
> 8 partly; 15 works without power or internet, in plain language.
> D. czech_applicability (0-15): 0 other country's law, numbers or hazards, or contradicts Czech
> practice; 8 general and transferable (EU); 15 Czech law, Czech emergency numbers and Czech
> institutions. If Host class is not cz_official and the host is not a .cz host, give at most
> 8 (4 if the source is from outside Europe).
> E. card_readiness (0-15): 0 scan, paywalled or no readable text; 8 long document, the relevant
> part must be dug out; 15 compact, self-contained, well-structured section.
>
> Recency is context only, not quality.
>
> Schema: `{"score": int 0-100, "subscores": {"topic_match": int 0-30, "actionability": int 0-25, "offline_layperson_fit": int 0-15, "czech_applicability": int 0-15, "card_readiness": int 0-15}, "classification": "<exceptional|highly_relevant|relevant|adjacent_background|weak_relation|discard>", "why_useful": ["<Czech, short>"], "limitations": ["<Czech, short>"], "recommended_use": ["<topic slugs from the list: water, food, heat-cooking, power-light, hygiene, first-aid, medication, comms-warning, docs-evac-bag, evacuation-shelter, vulnerable, pets, hazards>"], "confidence": float 0-1}`

(Band thresholds are in code; the prompt does not state them, so the model cannot argue with
them. `recommended_use` carries the topic slugs; the field name stays.)

**`RESEARCH_VALUE_PROMPT`**

> You are doing a second pass on a source that already scored well on content. Judge how far the
> authors can TRUST and CITE it as the Source of a Knowledge Card. Do not rescore content. Output
> ONLY one JSON object. Bullet strings in Czech. The evidence starts with a URL, a "Host class"
> and today's date. If the evidence is only a title and a short snippet, lower `confidence`.
>
> A. authority (0-50): 50 Czech state body responsible for the topic (e.g. HZS ČR, Ministerstvo
> vnitra, Ministerstvo zdravotnictví); 40 other Czech official or professional body (e.g. Český
> červený kříž, SÚJB, SZÚ, a medical society); 30 European official body or international guideline
> body (EU Commission, ERC, a neighbouring state's civil protection); 15 official body outside
> Europe; 0-10 company, blog, news site, forum, wiki or unknown publisher. A page that only quotes
> an official source is not itself official. Host class other: at most 20. Host class eu_official:
> at most 30.
> B. currency (0-30): 30 published or revised within 2 years of today; 20 within 5; 10 older but
> still current by nature; 0 undated, or superseded by a newer edition (e.g. ERC 2021 first aid
> after ERC 2025).
> C. verifiability (0-20): named issuing body, named author, cites the law or guideline it rests
> on, stable downloadable document.
>
> Schema: `{"authority": int 0-50, "currency": int 0-30, "verifiability": int 0-20, "research_value": int 0-100, "quality_flags": ["<e.g. undated, unofficial_publisher, secondary_source, superseded>"], "reusable_elements": ["<e.g. checklist, table of quantities, phone numbers>"], "limitations": ["<Czech, short>"], "confidence": float 0-1}`

## 8. Config (`config.yaml` and `config.example.yaml`; patch the existing keys)

| Key | Value | Gates |
|---|---|---|
| `project.name` / `thesis_description` | "72hApp source discovery" / text in section 7 | Qwen's task description |
| `search.languages` | `["cs","en"]` | |
| `snowball.enabled` | `false` | |
| `providers.duckduckgo.enabled` | `true`; `openalex`, `crossref`, `semantic_scholar`, `dblp`, `arxiv` all `false` | |
| `budget.max_search_results_per_query_provider` | 50 | pages per query |
| `documents.fetch_only_if_priority_score_gte` | 40 | download + extract |
| `documents.max_documents` | 500 | |
| `llm_scoring.model` | `qwen3:14b` (local Ollama) | |
| `llm_scoring.system_prompt_version` | `izs1` | |
| `llm_scoring.max_evidence_chars` | 9000 | excerpt sent to Qwen, and stored text cap |
| `llm_scoring.always_score_priority_gte` / `maybe_score_priority_gte` | 40 / 25 | pass 1 |
| `llm_scoring.max_scored_works` | 400 | pass 1; about 5-7 h at 30-60 s per call on a 14B model, so run overnight |
| `llm_scoring.tier2_top_n` | 100 | pass 2, about 1 h |

## 9. Code changes (everything that is not config, prompts or term lists)

**Status: all of C1-C13 are implemented** (plus a stop/resume test and a forced-stop
handler; the 158 tests pass). Deviations: C5 also needed `dedupe.py` (a hit with a `url`
identifier skips the title fingerprint and uses the URL as `canonical_key`); short HTML lines
are kept when they end in `. ! ? : ;`; the `prune` ranking uses the normalized `topic_fit`.
Not run: a real crawl, a real Ollama call, Playwright. Cosmetic leftovers: "thesis" wording in
one `db.py` comment, the `xlsx_export.py` docstring and the Excel sheet title.

"No code change, just the target" holds for the lists, prompts and rubric. These are the
remaining places, each small and each with a test.

| # | File | Change | Test |
|---|---|---|---|
| C1 | new `hosts.py` | host lists (section 1), `host_class(url)`, `.cz` check | classes, `www.`, subdomains, dot boundary |
| C2 | `queries.py`, `relevance.py` | section 3 and 4 content; `_norm()`; `score_candidate(..., url=None)`; remove `ALM_TERMS` | update `test_relevance_and_queries.py` |
| C3 | `llm_score.py`, `scheduler.py:468`, `cli.py:254,271,287` | rename fields `methodology_value/reuse_value/source_quality` → `authority/currency/verifiability`; `RESEARCH_VALUE_MAX=100`; remove `ALM_TERMS` import and the ALM cap; add the host steps of section 5; "Thesis description" label (lines 369, 421); help text; log line that read `source_quality` | update `test_llm_score.py`, `test_normalized_scores.py`, `test_xlsx_export.py` for max 100 and legacy `v2: 80`; add host-cap and host-adjustment tests |
| C4 | `providers/duckduckgo.py` | type every hit's URL `pdf` (`# shortcut: "document candidate"; the existing priority gate, content-type allow-list and size limit bound what is fetched`) | `test_browser_provider.py:25` |
| C5 | `providers/duckduckgo.py` | add `CandidateIdentifier("url", canonical_url)` (host lowercased, no `www.`, no query/fragment) so dedupe keys on the URL | duplicate title, different URL stay two works |
| C6 | `llm_score.py` (`gather_evidence`) | add `URL`, `Host class`, `Today` lines; take `Date hint` from the extractor | evidence contains the lines |
| C7 | `providers/duckduckgo.py:22` | `kl=us-en` → `kl=cz-cs` | |
| C8 | `providers/browser_base.py:89`, `scheduler.py:493,549,593` | User-Agent "(BP research tool)" → "(72hApp source discovery)" | |
| C9 | `llm_score.py` (`OllamaBackend`) | add `"num_ctx": 8192` to `options`; record it in `inference_params_json` | |
| C10 | `text_extract.py`, `document_fetch.py`, `cli.py` | storage rules of section 10 (`prune`) | extraction and prune tests |
| C11 | `document_fetch.py` | SSRF hardening of section 11 | scheme, private IP, redirect to private IP |
| C12 | `xlsx_export.py`, `exporters.py` | formula-injection hardening of section 11 | cell starting with `=` is text; `javascript:` URL not linked |
| C13 | `web_static/index.html` | show `recommended_use` (topic slugs) and the host in the detail pane if not already shown | manual look |

Housekeeping: `pyproject.toml` description; README intro (short IZS intro pointing to this
plan; leave the rest); `index.html` page title; `config.example.yaml` `project.name`;
`.gitignore` add `data/`; delete `llm_requirements_literature_crawler_agent_plan.md` (old topic;
it lives on in the bachelor-thesis repo). Other tests stay and must pass.

## 10. Storage: text only, nothing kept longer than needed

- **After extraction the raw PDF/HTML is deleted at once**; only the extracted text stays.
  No refetch loop: a work with an extracted or failed document is not fetched again.
- **HTML is reduced to text** (`extract_text_from_html`): drop `script, style, noscript, svg,
  iframe, nav, header, footer, aside, form`, `[role=navigation|banner|dialog]` and elements
  whose class/id contains `cookie|consent|menu|breadcrumb`; prefer `main`, `article` or
  `[role=main]` when it holds ≥ 500 characters; drop menu-like lines under 20 characters
  except headings `h1-h4`; collapse whitespace.
- **Date hint**: before stripping, find a modification date (`aktualizov…` + date,
  `dateModified`, `article:modified_time`, `datePublished`) and prepend `Date hint: …`.
- **Stored text is capped at `max_evidence_chars`** (9000). Qwen never sees more, so one
  document is at most about 9 KB; 500 documents ≈ 5 MB.
- **`litcrawl prune`** (manual, never automatic): deletes the text file and clears
  `extracted_text_path` for every work that has its current-version pass-1 score and is
  either outside the top `tier2_top_n` or already has its pass-2 score. URL, title, snippet
  and scores stay in the database.
- **Run `prune` only when the rubric is final.** After pruning, re-scoring would see only
  the title and snippet. To re-score with a new prompt, re-run the crawl.

## 11. Security hardening (from the automated review; the code is the copied original)

- `document_fetch.py`: allow only `http`/`https`; resolve the host and refuse any
  loopback, private, link-local, multicast or unspecified address; `follow_redirects=False`
  and follow up to 5 redirects by hand, re-checking each target. The crawler now fetches URLs
  that came from search results, so this matters more than before. Residual: DNS rebinding
  between check and request, accepted for a single-user local tool.
- `xlsx_export.py` and the CSV export: any cell text starting with `=`, `+`, `-`, `@`, tab or
  CR is stored as text (leading `'` / `data_type='s'`); a hyperlink is set only for
  `http`/`https` URLs. Crawled titles and URLs are untrusted.

## 12. Who runs it, and in what order

One person on one machine runs the crawl (Windows, Python per `pyproject.toml`, Ollama with
`qwen3:14b`, about 10 GB free RAM/VRAM, Chromium via Playwright). Authors never install
anything: they get the XLSX export, or open the viewer on the host machine.

```
cd tools/literature_crawler
python -m venv .venv ; .venv\Scripts\activate ; pip install -e ".[dev,browser,web]"
playwright install chromium ; ollama pull qwen3:14b
litcrawl init
litcrawl run              # drain search + fetch + extract first; do not use `auto`
litcrawl score            # pass 1; only after `run` finished, or works are scored from snippets
litcrawl score --tier2    # pass 2, top 100
litcrawl web              # viewer (localhost:8765); the reviewed-sources Excel is its /api/export/reviewed.xlsx download
litcrawl export           # JSONL/JSON/CSV of everything
litcrawl prune            # only when the rubric is final
```

### Stopping and resuming (built in, covered by `tests/test_stop_resume.py`)

- **Ctrl+C once**: finishes the job in progress (one search page, or one Qwen call, up to
  about 2 minutes), saves, and exits. **Ctrl+C twice**: stops at once; the interrupted job
  is put back in the queue on the next start. Both print "Progress is saved".
- Every finished job is committed to SQLite immediately: search pages (with their page cursor),
  fetches, extractions, scores. Nothing is held in memory.
- **Start again with the same command** (`litcrawl run`, `litcrawl score`, `litcrawl score --tier2`):
  completed queries are not repeated, a half-done query continues at its next page, scored
  works are not re-scored (they are skipped per model + `system_prompt_version`), failed jobs retry
  on the schedule in `retry.schedule_seconds`.
- A DuckDuckGo CAPTCHA pauses that provider for a cooldown stored in the database, so it survives
  a restart too.
- `--max-minutes N` on `run` and `score` stops by itself after N minutes, same safe stop.
- Killing the process hard (closing the window, power loss) is also safe: at most one job is repeated.

## 13. Acceptance (after the first real run; not done by this change)

1. Smoke test: temporarily comment out all but the first topic's queries (or point
   `db_path` at a scratch file). DuckDuckGo is not blocked, the parser returns results, one
   `.pdf` and one HTML official page are downloaded, reduced to text, and the raw file is gone.
2. Qwen returns valid JSON for 20 candidates, with at most 2 repair failures.
3. Two authors each pick their top 10 of the same 20 candidates by hand. Qwen's top 10 by
   `topic_fit` shares at least 6 with each author's list. If not: reword the prompts in section 7,
   bump `system_prompt_version`, re-run.
4. The top 30 by final `topic_fit` contain at least 10 `cz_official` candidates and none from
   outside Europe; the 30 most frequent `other` hosts were reviewed and the good ones promoted.

## 14. Known limits (accepted)

- Qwen sees the first 9000 characters of a document. For a large handbook that is mostly the
  table of contents: enough for `topic_match`, thin for `actionability`. Authors read the
  Source anyway. Windowing around topic hits is a later change.
- Pass 2 on a snippet-only candidate is a weak guess; it is flagged through `confidence`.
- DuckDuckGo may show a CAPTCHA. The crawler snapshots the page and pauses that provider;
  whether the run then resumes cleanly is checked in acceptance 1, not assumed.
- Host lists are incomplete by design; authors extend them from the "frequent `other` hosts" report.
- Qwen bullets in Czech from a 14B model may be rough. Tuning item for acceptance 3.
