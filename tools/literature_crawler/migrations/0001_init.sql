-- Initial schema. Applied once; tracked via PRAGMA user_version.

CREATE TABLE works (
    id                      TEXT PRIMARY KEY,
    canonical_key           TEXT UNIQUE NOT NULL,
    source_type             TEXT,
    canonical_title         TEXT,
    original_title          TEXT,
    abstract                TEXT,
    year                    INTEGER,
    published_date          TEXT,
    language                TEXT,
    venue                   TEXT,
    doi                     TEXT,
    arxiv_id                TEXT,
    openalex_id             TEXT,
    semantic_scholar_id     TEXT,
    dblp_id                 TEXT,
    landing_url             TEXT,
    pdf_url                 TEXT,
    is_open_access          INTEGER,
    citation_count          INTEGER,
    reference_count         INTEGER,
    crawl_priority_score    REAL,
    llm_relevance_score     REAL,
    llm_score_version       TEXT,
    status                  TEXT NOT NULL DEFAULT 'new',
    manual_decision         TEXT,
    manual_decision_reason  TEXT,
    first_discovered_at     TEXT NOT NULL,
    last_enriched_at        TEXT,
    created_at              TEXT NOT NULL,
    updated_at              TEXT NOT NULL
);
CREATE INDEX idx_works_doi ON works(doi);
CREATE INDEX idx_works_arxiv_id ON works(arxiv_id);
CREATE INDEX idx_works_status ON works(status);
CREATE INDEX idx_works_priority ON works(crawl_priority_score);

CREATE TABLE authors (
    id           TEXT PRIMARY KEY,
    full_name    TEXT NOT NULL,
    normalized_name TEXT NOT NULL,
    openalex_id  TEXT,
    created_at   TEXT NOT NULL
);
CREATE INDEX idx_authors_normalized ON authors(normalized_name);

CREATE TABLE work_authors (
    work_id      TEXT NOT NULL REFERENCES works(id) ON DELETE CASCADE,
    author_id    TEXT NOT NULL REFERENCES authors(id) ON DELETE CASCADE,
    author_order INTEGER NOT NULL,
    PRIMARY KEY (work_id, author_id)
);

CREATE TABLE identifiers (
    id         TEXT PRIMARY KEY,
    work_id    TEXT NOT NULL REFERENCES works(id) ON DELETE CASCADE,
    scheme     TEXT NOT NULL,
    value      TEXT NOT NULL,
    created_at TEXT NOT NULL,
    UNIQUE (scheme, value)
);
CREATE INDEX idx_identifiers_work ON identifiers(work_id);

CREATE TABLE urls (
    id              TEXT PRIMARY KEY,
    work_id         TEXT NOT NULL REFERENCES works(id) ON DELETE CASCADE,
    url             TEXT NOT NULL,
    canonical_url   TEXT,
    url_type        TEXT NOT NULL,
    provider        TEXT,
    first_seen_at   TEXT NOT NULL,
    last_checked_at TEXT,
    http_status     INTEGER,
    UNIQUE (work_id, canonical_url, url_type)
);
CREATE INDEX idx_urls_work ON urls(work_id);

CREATE TABLE discoveries (
    id               TEXT PRIMARY KEY,
    work_id          TEXT NOT NULL REFERENCES works(id) ON DELETE CASCADE,
    discovery_method TEXT NOT NULL,
    provider         TEXT NOT NULL,
    query_id         TEXT REFERENCES search_queries(id),
    parent_work_id   TEXT REFERENCES works(id),
    depth            INTEGER NOT NULL DEFAULT 0,
    result_rank      INTEGER,
    discovered_at    TEXT NOT NULL,
    raw_ref          TEXT
);
CREATE INDEX idx_discoveries_work ON discoveries(work_id);
CREATE INDEX idx_discoveries_parent ON discoveries(parent_work_id);

CREATE TABLE citation_edges (
    citing_work_id TEXT NOT NULL REFERENCES works(id) ON DELETE CASCADE,
    cited_work_id  TEXT NOT NULL REFERENCES works(id) ON DELETE CASCADE,
    provider       TEXT NOT NULL,
    first_seen_at  TEXT NOT NULL,
    PRIMARY KEY (citing_work_id, cited_work_id, provider)
);
CREATE INDEX idx_citation_edges_citing ON citation_edges(citing_work_id);
CREATE INDEX idx_citation_edges_cited ON citation_edges(cited_work_id);

CREATE TABLE search_queries (
    id            TEXT PRIMARY KEY,
    query_text    TEXT NOT NULL,
    query_family  TEXT NOT NULL,
    language      TEXT NOT NULL DEFAULT 'en',
    priority      INTEGER NOT NULL DEFAULT 0,
    created_at    TEXT NOT NULL,
    UNIQUE (query_text, language)
);

CREATE TABLE search_jobs (
    id             TEXT PRIMARY KEY,
    query_id       TEXT NOT NULL REFERENCES search_queries(id) ON DELETE CASCADE,
    provider       TEXT NOT NULL,
    state          TEXT NOT NULL DEFAULT 'pending',
    page_or_cursor TEXT,
    results_seen   INTEGER NOT NULL DEFAULT 0,
    results_added  INTEGER NOT NULL DEFAULT 0,
    retry_count    INTEGER NOT NULL DEFAULT 0,
    last_error     TEXT,
    available_after TEXT,
    started_at     TEXT,
    updated_at     TEXT NOT NULL,
    completed_at   TEXT,
    UNIQUE (query_id, provider)
);
CREATE INDEX idx_search_jobs_state ON search_jobs(state);

CREATE TABLE crawl_jobs (
    id              TEXT PRIMARY KEY,
    work_id         TEXT NOT NULL REFERENCES works(id) ON DELETE CASCADE,
    job_type        TEXT NOT NULL,
    provider        TEXT,
    state           TEXT NOT NULL DEFAULT 'pending',
    priority        INTEGER NOT NULL DEFAULT 0,
    cursor          TEXT,
    retry_count     INTEGER NOT NULL DEFAULT 0,
    last_error      TEXT,
    available_after TEXT,
    created_at      TEXT NOT NULL,
    updated_at      TEXT NOT NULL,
    UNIQUE (work_id, job_type, provider)
);
CREATE INDEX idx_crawl_jobs_state ON crawl_jobs(state);
CREATE INDEX idx_crawl_jobs_priority ON crawl_jobs(priority);

CREATE TABLE provider_raw (
    id           TEXT PRIMARY KEY,
    provider     TEXT NOT NULL,
    entity_type  TEXT NOT NULL,
    entity_key   TEXT NOT NULL,
    retrieved_at TEXT NOT NULL,
    payload_json TEXT NOT NULL
);
CREATE INDEX idx_provider_raw_lookup ON provider_raw(provider, entity_type, entity_key);

CREATE TABLE events (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    timestamp    TEXT NOT NULL,
    level        TEXT NOT NULL,
    component    TEXT NOT NULL,
    event_type   TEXT NOT NULL,
    message      TEXT NOT NULL,
    context_json TEXT
);
CREATE INDEX idx_events_timestamp ON events(timestamp);

-- Future full-text / LLM-scoring stage: schema reserved now, unused by v1.
CREATE TABLE documents (
    id                    TEXT PRIMARY KEY,
    work_id               TEXT NOT NULL REFERENCES works(id) ON DELETE CASCADE,
    file_path             TEXT,
    sha256                TEXT,
    mime_type             TEXT,
    text_extraction_status TEXT NOT NULL DEFAULT 'pending',
    extracted_text_path   TEXT,
    summary               TEXT,
    created_at            TEXT NOT NULL,
    updated_at            TEXT NOT NULL
);
CREATE INDEX idx_documents_work ON documents(work_id);

CREATE TABLE llm_scores (
    id                  TEXT PRIMARY KEY,
    work_id             TEXT NOT NULL REFERENCES works(id) ON DELETE CASCADE,
    model_name          TEXT NOT NULL,
    system_prompt_version TEXT NOT NULL,
    inference_params_json TEXT,
    scoring_input_hash  TEXT,
    score               REAL,
    subscores_json      TEXT,
    classification      TEXT,
    raw_output_json     TEXT,
    created_at          TEXT NOT NULL
);
CREATE INDEX idx_llm_scores_work ON llm_scores(work_id);
